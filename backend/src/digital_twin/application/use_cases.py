"""Casos de uso de la aplicación: orquestan dominio y puertos sin acoplarse a frameworks."""

from __future__ import annotations

from dataclasses import dataclass, replace

from digital_twin.application.ports import (
    CaseRepositoryPort,
    EvidenceProviderPort,
    FinanceCalculatorPort,
    ProposalDrafterPort,
    SignalOptimizerPort,
    TrafficSimulatorPort,
)
from digital_twin.domain.demand_ops import stagger_demand, verify_only_departures_moved
from digital_twin.domain.errors import InvariantViolationError
from digital_twin.domain.models import (
    ComparisonResult,
    DemandSet,
    EvidenceRecord,
    FinancialAssumptions,
    Network,
    OptimizationConstraints,
    OptimizationResult,
    ProposalPatch,
    QueueSpilloverAlert,
    SignalPlan,
    SimulationRunResult,
    VpnRangeComparison,
)


def apply_proposal_patch(
    network: Network,
    base_plans: tuple[SignalPlan, ...],
    patch: ProposalPatch,
) -> tuple[Network, tuple[SignalPlan, ...]]:
    """Aplica un ProposalPatch ya validado devolviendo nuevas instancias inmutables."""
    network.validate_proposal_patch(patch, base_plans)

    lane_ov_map = {ov.link_id: ov for ov in patch.lane_overrides}
    updated_links = []
    for link in network.links:
        ov = lane_ov_map.get(link.id)
        if ov is None:
            updated_links.append(link)
        else:
            sat_flow = ov.saturation_flow_vph
            if sat_flow is None:
                ratio = (ov.lanes / link.lanes) if link.lanes > 0 else 0.0
                sat_flow = round(link.saturation_flow_vph * ratio, 1)
            new_storage = max(1, round(link.storage_capacity_veh * (ov.lanes / max(1, link.lanes))))
            updated_links.append(
                replace(
                    link,
                    lanes=ov.lanes,
                    saturation_flow_vph=sat_flow,
                    storage_capacity_veh=new_storage,
                )
            )
    updated_network = replace(network, links=tuple(updated_links))

    sig_ov_map = {(ov.intersection_id, ov.phase_id): ov.green_s for ov in patch.signal_overrides}
    updated_plans = []
    for plan in base_plans:
        new_offset = patch.offset_overrides.get(plan.intersection_id, plan.offset_s)
        new_phases = []
        for phase in plan.phases:
            key = (plan.intersection_id, phase.id)
            if key in sig_ov_map:
                new_phases.append(replace(phase, green_s=sig_ov_map[key]))
            else:
                new_phases.append(phase)
        updated_plans.append(
            replace(
                plan,
                id=f"{plan.id}__{patch.id}",
                offset_s=new_offset,
                phases=tuple(new_phases),
            )
        )
    return updated_network, tuple(updated_plans)


def detect_spillover_alerts(
    base: SimulationRunResult,
    proposal: SimulationRunResult,
) -> tuple[QueueSpilloverAlert, ...]:
    base_by_link = {m.link_id: m for m in base.link_metrics}
    alerts: list[QueueSpilloverAlert] = []
    for prop_m in proposal.link_metrics:
        base_m = base_by_link[prop_m.link_id]
        delta_q = prop_m.max_queue_veh - base_m.max_queue_veh
        spill_worse = prop_m.spillback_steps > base_m.spillback_steps
        if delta_q >= 2 or spill_worse:
            if prop_m.is_transversal:
                reason = "Traslado de fila hacia acceso transversal"
            elif spill_worse:
                reason = "Aumenta bloqueo aguas arriba (spillback)"
            else:
                reason = "Aumenta cola máxima en tramo receptor"
            alerts.append(
                QueueSpilloverAlert(
                    link_id=prop_m.link_id,
                    link_name=prop_m.link_name,
                    base_max_queue=base_m.max_queue_veh,
                    proposal_max_queue=prop_m.max_queue_veh,
                    delta_queue=delta_q,
                    is_transversal=prop_m.is_transversal,
                    spillback_worsened=spill_worse,
                    reason=reason,
                )
            )
    return tuple(alerts)


@dataclass(frozen=True)
class StaggeredDemand:
    """Demanda de la propuesta con salidas escalonadas y el costo de haber movido a las personas."""

    demand: DemandSet
    origins: tuple[str, ...]
    veh_min: float
    person_hours: float


def proposal_demand(demand: DemandSet, patch: ProposalPatch) -> StaggeredDemand | None:
    """None si la propuesta no escalona (o no mueve nada): ahí rige la misma huella estricta de siempre."""
    if not patch.stagger_overrides:
        return None
    moved, veh_min, person_h = stagger_demand(demand, patch.stagger_overrides)
    if moved is demand:
        return None
    origins = tuple(sorted(o for o in patch.stagger_overrides if any(t.origin_link_id == o for t in demand.trips)))
    verify_only_departures_moved(demand, moved, frozenset(origins))
    return StaggeredDemand(moved, origins, veh_min, person_h)


def build_comparison_result(
    case_id: str,
    demand: DemandSet,
    base_res: SimulationRunResult,
    prop_res: SimulationRunResult,
    *,
    staggered: StaggeredDemand | None = None,
) -> ComparisonResult:
    """Regla única de comparación Base vs Propuesta (compartida con el optimizador).

    Si la propuesta escalona salidas (`staggered`), el desplazamiento de las personas se suma a su demora:
    mover gente de hora no sale gratis.
    """
    alerts = detect_spillover_alerts(base_res, prop_res)
    move_veh_min = staggered.veh_min if staggered else 0.0
    move_person_h = staggered.person_hours if staggered else 0.0
    delta_delay = round(prop_res.total_delay_veh_min + move_veh_min - base_res.total_delay_veh_min, 2)
    delta_person_delay_hours = round(
        prop_res.total_person_delay_hours + move_person_h - base_res.total_person_delay_hours,
        2,
    )
    delta_pct = (
        round((delta_delay / base_res.total_delay_veh_min) * 100.0, 2)
        if base_res.total_delay_veh_min > 0
        else 0.0
    )
    delta_completed = prop_res.completed_trips - base_res.completed_trips
    severe_spill = any(a.spillback_worsened or a.is_transversal for a in alerts)
    rejected = delta_delay > 0 or severe_spill

    if delta_delay < 0 and not severe_spill:
        rec = (
            f"Mejora neta ({delta_pct:+.1f}% demora) sin traslado crítico de colas "
            f"bajo demanda '{demand.label}' (supuesto)."
        )
    elif delta_delay < 0 and severe_spill:
        rec = (
            f"Descartar o ajustar: reduce demora total ({delta_pct:+.1f}%), pero traslada "
            f"cola o empeora derrame en {len(alerts)} acceso(s)."
        )
    elif delta_delay == 0 and not severe_spill:
        rec = (
            f"Sin cambio neto en demora total (0.0%) ni traslado crítico de colas "
            f"bajo demanda '{demand.label}'."
        )
    elif delta_delay == 0 and severe_spill:
        rec = (
            f"Descartar o ajustar: sin cambio en demora total (0.0%), pero traslada "
            f"cola o empeora derrame en {len(alerts)} acceso(s)."
        )
    else:
        rec = (
            f"Conservar plan base: propuesta aumenta demora ({delta_pct:+.1f}%) "
            f"bajo demanda '{demand.label}'."
        )

    if staggered:
        rec += (
            f" Mueve personas de hora en {len(staggered.origins)} acceso(s): "
            f"{staggered.veh_min:g} veh·min de desplazamiento ya suman a su demora (supuesto: 1 min movido = 1 min de demora)."
        )

    if staggered and prop_res.demand_fingerprint != staggered.demand.fingerprint():
        raise InvariantViolationError("La simulación de la propuesta no usó la demanda escalonada declarada")
    comp = ComparisonResult(
        case_id=case_id,
        demand_label=demand.label,
        base=base_res,
        proposal=prop_res,
        delta_delay_veh_min=delta_delay,
        delta_delay_pct=delta_pct,
        delta_completed_trips=delta_completed,
        spillover_alerts=alerts,
        recommendation=rec,
        proposal_rejected_for_spillover=rejected,
        delta_person_delay_hours=delta_person_delay_hours,
        staggered_origins=staggered.origins if staggered else (),
        displacement_veh_min=move_veh_min,
        base_trip_set=demand.trip_set_fingerprint() if staggered else "",
        proposal_trip_set=staggered.demand.trip_set_fingerprint() if staggered else "",
    )
    comp.validate_invariants()
    return comp


class CompareScenariosUseCase:
    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        simulator: TrafficSimulatorPort,
    ) -> None:
        self._case_repo = case_repo
        self._simulator = simulator

    def execute(
        self,
        *,
        case_id: str,
        proposal: ProposalPatch | None = None,
        demand_id: str | None = None,
        dt_s: int = 5,
        record_timeline: bool = True,
    ) -> list[ComparisonResult]:
        case = self._case_repo.get_case(case_id)
        patch = proposal or case.default_proposal
        prop_network, prop_plans = apply_proposal_patch(case.network, case.base_plans, patch)

        demands: tuple[DemandSet, ...]
        if demand_id is not None:
            matched = tuple(d for d in case.demand_profiles if d.id == demand_id)
            if not matched:
                raise ValueError(f"DemandSet '{demand_id}' no existe en caso '{case_id}'")
            demands = matched
        else:
            demands = case.demand_profiles

        results: list[ComparisonResult] = []
        for idx, demand in enumerate(demands):
            capture_tl = record_timeline and (demand_id is not None or idx == len(demands) // 2)
            base_res = self._simulator.run(
                scenario_label=f"{case.id}:base:{demand.id}",
                network=case.network,
                signal_plans=case.base_plans,
                demand=demand,
                dt_s=dt_s,
                record_timeline=capture_tl,
            )
            stag = proposal_demand(demand, patch)
            prop_res = self._simulator.run(
                scenario_label=f"{case.id}:{patch.id}:{demand.id}",
                network=prop_network,
                signal_plans=prop_plans,
                demand=stag.demand if stag else demand,
                dt_s=dt_s,
                record_timeline=capture_tl,
            )
            results.append(build_comparison_result(case.id, demand, base_res, prop_res, staggered=stag))
        return results


class OptimizeSignalPlanUseCase:
    """Busca un plan semafórico acotado por restricciones de cola transversal y spillback."""

    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        optimizer: SignalOptimizerPort,
    ) -> None:
        self._case_repo = case_repo
        self._optimizer = optimizer

    def execute(
        self,
        *,
        case_id: str,
        demand_id: str | None = None,
        constraints: OptimizationConstraints | None = None,
        dt_s: int = 5,
    ) -> OptimizationResult:
        case = self._case_repo.get_case(case_id)
        if not case.demand_profiles:
            raise ValueError(f"Caso '{case_id}' no tiene perfiles de demanda")
        if demand_id is None:
            demand_id = case.demand_profiles[len(case.demand_profiles) // 2].id
        if not any(d.id == demand_id for d in case.demand_profiles):
            raise ValueError(f"DemandSet '{demand_id}' no existe en caso '{case_id}'")

        result = self._optimizer.optimize(
            case=case,
            demand_id=demand_id,
            constraints=constraints or OptimizationConstraints(),
            dt_s=dt_s,
        )
        # Guardrail de dominio: la propuesta óptima no puede inventar cruces ni fases
        case.network.validate_proposal_patch(result.best_proposal, case.base_plans)
        return result


class CalculateDelayVpnUseCase:
    def __init__(self, calculator: FinanceCalculatorPort) -> None:
        self._calculator = calculator

    def execute(self, assumptions: FinancialAssumptions) -> VpnRangeComparison:
        return self._calculator.evaluate_delay_vpn(assumptions)


class EnrichCaseEvidenceUseCase:
    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        evidence_provider: EvidenceProviderPort,
    ) -> None:
        self._case_repo = case_repo
        self._provider = evidence_provider

    async def execute(
        self,
        *,
        case_id: str,
        normative_query: str | None = None,
    ) -> list[EvidenceRecord]:
        case = self._case_repo.get_case(case_id)
        return await self._provider.fetch_case_evidence(
            case_id=case.id,
            routes=case.croma_routes,
            center_lat=case.network.center.lat,
            center_lon=case.network.center.lon,
            normative_query=normative_query,
        )


class DraftProposalUseCase:
    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        drafter: ProposalDrafterPort,
    ) -> None:
        self._case_repo = case_repo
        self._drafter = drafter

    async def execute(
        self,
        *,
        case_id: str,
        user_prompt: str,
        pdf_bytes: bytes | None = None,
        pdf_filename: str | None = None,
    ) -> ProposalPatch:
        case = self._case_repo.get_case(case_id)
        draft = await self._drafter.draft_from_prompt(
            case=case,
            user_prompt=user_prompt,
            pdf_bytes=pdf_bytes,
            pdf_filename=pdf_filename,
        )
        # Validación estricta de dominio: impide alucinación de calles/fases
        case.network.validate_proposal_patch(draft, case.base_plans)
        return replace(draft, confirmed_by_human=False)
