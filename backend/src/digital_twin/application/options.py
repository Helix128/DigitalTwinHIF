"""Evaluación multicriterio de opciones (más allá de semáforos): candidatos, criterios y Pareto.

Mistral/LLM (opcional, `CandidatePrioritizerPort`) solo reordena qué candidatos probar; nunca
puntúa. Todos los números salen del simulador y de datos de referencia con fuente.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from time import perf_counter

from digital_twin.application.option_candidates import (
    Candidate,
    build_pool,
    candidate_from_optimizer,
)
from digital_twin.application.option_criteria import (
    capex_criterion,
    exposed_population_criterion,
    hospital_access_criterion,
    mobility_criterion,
    regulatory_risk_criterion,
    social_time_criterion,
)
from digital_twin.application.option_ports import (
    CandidatePrioritizerPort,
    CensusBlocksSource,
    NearbyCasesSource,
    SocialPricesSource,
    TenderComparablesSource,
    UfSeriesPort,
)
from digital_twin.application.ports import (
    CaseRepositoryPort,
    SignalOptimizerPort,
    TrafficSimulatorPort,
)
from digital_twin.application.use_cases import apply_proposal_patch, build_comparison_result, proposal_demand
from digital_twin.domain.criteria import Criterion, pareto_partition
from digital_twin.domain.errors import DomainValidationError, InvariantViolationError
from digital_twin.domain.interventions import CATALOG, Intervention, InterventionType
from digital_twin.domain.models import (
    CaseStudy,
    ComparisonResult,
    OptimizationConstraints,
    ProposalPatch,
    SimulationRunResult,
)

WEIGHTABLE = ("mobility", "hospital_access", "exposed_population", "capex")
MAX_CANDIDATES_CAP = 40


@dataclass(frozen=True)
class OptionsRequest:
    case_id: str
    demand_id: str | None = None
    weights: Mapping[str, float] | None = None
    buffer_m: float = 100.0  # supuesto, editable
    queue_share: float = 0.25  # supuesto: cola máxima / almacenamiento que cuenta como "con cola"
    max_candidates: int = 12
    timeout_s: float = 20.0
    seed: int = 0
    reference_date: str | None = None
    dt_s: int = 5
    limit_cases: int = 10
    use_optimizer: bool = True


@dataclass(frozen=True)
class CandidateEvaluation:
    id: str
    label: str
    origin: str  # baseline | optimizer | catalog
    interventions: tuple[dict[str, object], ...]
    patch: ProposalPatch
    criteria: Mapping[str, Criterion]
    comparison: ComparisonResult | None
    axes: Mapping[str, float | None]


@dataclass(frozen=True)
class DiscardedCandidate:
    id: str
    label: str
    reason: str


@dataclass(frozen=True)
class ComplementaryOption:
    type: str
    label: str
    kind: str
    reason: str
    capex_per_unit: Criterion
    social_regulatory_risk: Criterion
    road_metrics: None = None  # nunca se asigna métrica vial a no simulables


@dataclass(frozen=True)
class OptionsResult:
    case_id: str
    demand_id: str
    demand_fingerprint: str
    reference_date: str
    seed: int
    buffer_m: float
    queue_share: float
    baseline: CandidateEvaluation
    evaluated: tuple[CandidateEvaluation, ...]
    front: tuple[str, ...]
    dominated: Mapping[str, tuple[str, ...]]
    axes_used: tuple[str, ...]
    axes_dropped: Mapping[str, str]
    discarded: tuple[DiscardedCandidate, ...]
    complements: tuple[ComplementaryOption, ...]
    ranking: tuple[str, ...] | None
    weights: Mapping[str, float] | None
    weights_status: str
    truncated: bool
    sources: tuple[str, ...]
    notes: tuple[str, ...] = field(default_factory=tuple)
    prioritizer_used: bool = False


def _axes(crit: Mapping[str, Criterion]) -> dict[str, float | None]:
    mob = crit["mobility"]
    return {
        "mobility": mob.value,
        "mobility_pending": float(mob.detail["pending_trips"]),
        "hospital_access": crit["hospital_access"].value,
        "exposed_population": crit["exposed_population"].value,
        "capex": (crit["capex"].range.mid if crit["capex"].range else crit["capex"].value),
    }


def _validate_weights(weights: Mapping[str, float] | None) -> None:
    for k, v in (weights or {}).items():
        if k not in WEIGHTABLE:
            raise DomainValidationError(f"Peso para criterio desconocido '{k}'; use {WEIGHTABLE}")
        if v < 0:
            raise DomainValidationError(f"Peso negativo para '{k}'")


class EvaluateOptionsUseCase:
    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        simulator: TrafficSimulatorPort,
        optimizer: SignalOptimizerPort | None,
        comparables: TenderComparablesSource,
        nearby: NearbyCasesSource,
        prices: SocialPricesSource,
        uf: UfSeriesPort,
        census: CensusBlocksSource,
        prioritizer: CandidatePrioritizerPort | None = None,
        today: Callable[[], date] = date.today,
    ) -> None:
        self._repo, self._sim, self._opt = case_repo, simulator, optimizer
        self._comparables, self._nearby, self._prices = comparables, nearby, prices
        self._uf, self._census, self._prioritizer = uf, census, prioritizer
        self._today = today

    def execute(self, req: OptionsRequest) -> OptionsResult:  # noqa: C901
        _validate_weights(req.weights)
        if not 1 <= req.max_candidates <= MAX_CANDIDATES_CAP:
            raise DomainValidationError(f"max_candidates debe estar en [1, {MAX_CANDIDATES_CAP}]")
        if req.buffer_m < 0 or not 0 < req.queue_share <= 1:
            raise DomainValidationError("buffer_m >= 0 y queue_share en (0, 1]")
        case = self._repo.get_case(req.case_id)
        if not case.demand_profiles:
            raise ValueError(f"Caso '{case.id}' no tiene perfiles de demanda")
        demand = (
            next((d for d in case.demand_profiles if d.id == req.demand_id), None)
            if req.demand_id
            else case.demand_profiles[len(case.demand_profiles) // 2]
        )
        if demand is None:
            raise ValueError(f"DemandSet '{req.demand_id}' no existe en caso '{case.id}'")
        ref_date = req.reference_date or self._today().isoformat()
        date.fromisoformat(ref_date)  # ValueError si no es ISO

        comparables = self._comparables.list_comparables()
        nearby = self._nearby.list_cases()
        prices = self._prices.list_prices()
        census = self._census.load()
        notes: list[str] = []
        deadline = perf_counter() + req.timeout_s

        base_res = self._sim.run(
            scenario_label=f"{case.id}:base:{demand.id}", network=case.network,
            signal_plans=case.base_plans, demand=demand, dt_s=req.dt_s, record_timeline=False,
        )
        base_res.validate_invariants()

        def criteria_for(cand: Candidate | None, res: SimulationRunResult,
                         comp: ComparisonResult | None) -> dict[str, Criterion]:
            ivs = cand.interventions if cand else ()
            typologies = sorted({t for i in ivs for t in CATALOG[i.type].risk_typologies})
            return {
                "mobility": mobility_criterion(res, comp),
                "hospital_access": hospital_access_criterion(case, res, base_res),
                "exposed_population": exposed_population_criterion(
                    case, res, census, req.buffer_m, req.queue_share),
                "capex": capex_criterion(ivs, comparables, self._uf, ref_date),
                "social_time_cost": social_time_criterion(res, prices, self._uf, ref_date),
                "social_regulatory_risk": regulatory_risk_criterion(
                    case, typologies, nearby, req.limit_cases),
            }

        base_crit = criteria_for(None, base_res, None)
        baseline = CandidateEvaluation(
            "base", "Plan base sin intervención", "baseline", (), ProposalPatch(
                id="base", name="Base", summary="Sin intervención."),
            base_crit, None, _axes(base_crit))

        # Candidatos
        cands: list[Candidate] = []
        if req.use_optimizer and self._opt is not None:
            try:
                opt = self._opt.optimize(
                    case=case, demand_id=demand.id,
                    constraints=OptimizationConstraints(), dt_s=req.dt_s)
                oc = candidate_from_optimizer(opt.best_proposal)
                if oc is not None:
                    cands.append(oc)
                else:
                    notes.append("El optimizador no propuso cambios respecto de la base.")
            except Exception as exc:  # noqa: BLE001 - un fallo del optimizador no aborta el resto
                notes.append(f"Optimizador semafórico no disponible: {type(exc).__name__}.")
        prioritized: list[str] = []
        if self._prioritizer is not None:
            plain = build_pool(case, seed=req.seed)
            try:
                prioritized = list(self._prioritizer.prioritize([(c.id, c.label) for c in plain]))
            except Exception as exc:  # noqa: BLE001
                notes.append(f"Priorizador opcional falló ({type(exc).__name__}); se usa semilla.")
        cands.extend(build_pool(case, seed=req.seed, prioritized_ids=prioritized))
        total_pool = len(cands)
        cands = cands[: req.max_candidates]

        evaluated: list[CandidateEvaluation] = [baseline]
        discarded: list[DiscardedCandidate] = []
        truncated = False
        for cand in cands:
            if perf_counter() > deadline:
                truncated = True
                break
            try:
                net, plans = apply_proposal_patch(case.network, case.base_plans, cand.patch)
                stag = proposal_demand(demand, cand.patch)
                res = self._sim.run(
                    scenario_label=f"{case.id}:{cand.id}:{demand.id}", network=net,
                    signal_plans=plans, demand=stag.demand if stag else demand, dt_s=req.dt_s, record_timeline=False)
                res.validate_invariants()
                comp = build_comparison_result(case.id, demand, base_res, res, staggered=stag)
            except (DomainValidationError, InvariantViolationError) as exc:
                discarded.append(DiscardedCandidate(cand.id, cand.label, str(exc)))
                continue
            crit = criteria_for(cand, res, comp)
            evaluated.append(CandidateEvaluation(
                cand.id, cand.label, cand.origin,
                tuple({"type": i.type.value, "description": i.description,
                       "quantity": i.quantity, "unit": CATALOG[i.type].cost_unit,
                       "simulable": CATALOG[i.type].simulable} for i in cand.interventions),
                cand.patch, crit, comp, _axes(crit)))
        if truncated:
            notes.append(
                f"Presupuesto de tiempo ({req.timeout_s:g}s) agotado: {len(cands)} candidatos "
                f"planificados, {len(evaluated) - 1 + len(discarded)} procesados."
            )
        if total_pool > len(cands):
            notes.append(f"Tope max_candidates={req.max_candidates}: {total_pool - len(cands)} "
                         "candidatos del pool no se probaron.")

        # Pareto: eje sin dato en TODOS los candidatos se descarta (no se inventa). Si el CAPEX
        # falta solo en algunos (obra sin licitaciones comparables), esos quedan INCOMPARABLES en
        # ese eje: no dominan ni son dominados por los que sí lo tienen; compiten solo entre sí
        # con los demás ejes y se informan en `notes` (nunca se les asigna 0).
        axis_names = ("mobility", "mobility_pending", "hospital_access",
                      "exposed_population", "capex")
        dropped = {a: "valor ausente en al menos un candidato (dato no disponible)"
                   for a in axis_names if a != "capex"
                   and any(e.axes[a] is None for e in evaluated)}
        no_capex = [e for e in evaluated if e.axes["capex"] is None]
        if len(no_capex) == len(evaluated):
            dropped["capex"] = "valor ausente en todos los candidatos (dato no disponible)"
        used = tuple(a for a in axis_names if a not in dropped)
        base_axes = tuple(a for a in used if a != "capex")
        known = [e for e in evaluated if e.axes["capex"] is not None or "capex" not in used]
        unknown = [e for e in evaluated if e not in known]
        front_k, dom_k = pareto_partition(
            {e.id: [float(e.axes[a]) for a in used] for e in known})  # type: ignore[arg-type]
        front_u, dom_u = pareto_partition(
            {e.id: [float(e.axes[a]) for a in base_axes] for e in unknown})  # type: ignore[arg-type]
        front = [e.id for e in evaluated if e.id in front_k or e.id in front_u]
        dominated = {**dom_k, **dom_u}
        if unknown:
            notes.append(
                "CAPEX sin licitaciones comparables y con obra (no se supone 0): "
                f"{', '.join(e.id for e in unknown)}. Quedan fuera de la dominancia por CAPEX "
                "(incomparables con las opciones que sí tienen CAPEX)."
            )

        ranking = None
        if req.weights:
            ranking = self._rank(evaluated, req.weights, dropped)
            if unknown and req.weights.get("capex"):
                notes.append("Peso de CAPEX no aplicado al orden: hay opciones sin CAPEX estimable.")
            order = {cid: k for k, cid in enumerate(ranking)}
            front = sorted(front, key=lambda c: order[c])

        complements = tuple(
            ComplementaryOption(
                type=spec.type.value, label=spec.label, kind=spec.kind,
                reason=spec.not_simulable_reason,
                capex_per_unit=capex_criterion(
                    (_unit_iv(spec.type),), comparables, self._uf, ref_date, per_unit=True),
                social_regulatory_risk=regulatory_risk_criterion(
                    case, spec.risk_typologies, nearby, req.limit_cases),
            )
            for spec in CATALOG.values() if not spec.simulable
        )
        sources = tuple(dict.fromkeys(
            u for e in evaluated for c in e.criteria.values() for u in c.sources))
        return OptionsResult(
            case_id=case.id, demand_id=demand.id, demand_fingerprint=demand.fingerprint(),
            reference_date=ref_date, seed=req.seed, buffer_m=req.buffer_m,
            queue_share=req.queue_share, baseline=baseline, evaluated=tuple(evaluated[1:]),
            front=tuple(front), dominated={k: tuple(v) for k, v in dominated.items()},
            axes_used=used, axes_dropped=dropped, discarded=tuple(discarded),
            complements=complements, ranking=tuple(ranking) if ranking else None,
            weights=dict(req.weights) if req.weights else None,
            weights_status="supuesto" if req.weights else "",
            truncated=truncated, sources=sources, notes=tuple(notes),
            prioritizer_used=bool(prioritized),
        )

    @staticmethod
    def _rank(evals: Sequence[CandidateEvaluation], weights: Mapping[str, float],
              dropped: Mapping[str, str]) -> list[str]:
        """Suma ponderada de ejes min-max normalizados (menor es mejor). Solo reordena."""
        total = sum(weights.values())
        if total <= 0:
            return [e.id for e in evals]

        def norm_axis(axis: str) -> dict[str, float]:
            vals = {e.id: e.axes[axis] for e in evals}
            if any(v is None for v in vals.values()):
                return {k: 0.0 for k in vals}
            lo, hi = min(vals.values()), max(vals.values())  # type: ignore[type-var]
            return {k: 0.0 if hi == lo else (v - lo) / (hi - lo) for k, v in vals.items()}  # type: ignore[operator]

        score = {e.id: 0.0 for e in evals}
        for crit, w in weights.items():
            axes = ("mobility", "mobility_pending") if crit == "mobility" else (crit,)
            for ax in axes:
                n = norm_axis(ax)
                for cid in score:
                    score[cid] += w / total * n[cid] / len(axes)
        return sorted(score, key=lambda c: (round(score[c], 9), c))


def _unit_iv(t: InterventionType) -> Intervention:
    return Intervention(t, CATALOG[t].label)
