"""Optimizador semafórico acotado (Opción A: búsqueda directa sobre el simulador de colas).

Implementa `SignalOptimizerPort` sin dependencias externas:

1. Semillas: plan base y `case.default_proposal` (verdes acotados a las restricciones).
2. Barrido grueso coordenado: repartos de verde por cruce (preservando ciclo si se pide) y
   desfases de los cruces no iniciales.
3. Refinamiento local (descenso coordenado) alrededor del mejor candidato.

Cada candidato se compara contra la misma corrida base con `build_comparison_result`, de modo que
el optimizador aplica exactamente las mismas reglas de traslado de fila/spillback que
`CompareScenariosUseCase`. Solo optimiza tiempos semafóricos (verdes y desfases); no modifica pistas.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import ceil
from time import perf_counter

from digital_twin.application.ports import TrafficSimulatorPort
from digital_twin.application.use_cases import apply_proposal_patch, build_comparison_result
from digital_twin.domain.models import (
    CaseStudy,
    ComparisonResult,
    DemandSet,
    OptimizationConstraints,
    OptimizationResult,
    ProposalPatch,
    SignalPhaseOverride,
    SignalPlan,
    SimulationRunResult,
)
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)

# Candidato: por cada plan base (mismo orden) -> (verdes por fase, desfase)
_PlanGene = tuple[tuple[int, ...], int]
_Candidate = tuple[_PlanGene, ...]


@dataclass(frozen=True)
class _Evaluation:
    candidate: _Candidate
    patch: ProposalPatch
    comparison: ComparisonResult
    feasible: bool
    objective_value: float
    max_transversal_saturation: float
    excess_transversal_saturation: float
    severe_alerts: int

    def rank_key(self) -> tuple[int, int, float, float, float, int]:
        completed = self.comparison.proposal.completed_trips
        if self.feasible:
            return (0, 0, 0.0, self.objective_value, self.max_transversal_saturation, -completed)
        return (
            1,
            self.severe_alerts,
            round(self.excess_transversal_saturation, 4),
            self.objective_value,
            self.max_transversal_saturation,
            -completed,
        )


def _objective_value(res: SimulationRunResult, objective: str) -> float:
    if objective == "person_delay":
        return res.total_person_delay_hours
    return res.total_delay_veh_min


def _objective_label(objective: str) -> tuple[str, str]:
    if objective == "person_delay":
        return "demora de personas", "pers·h"
    return "demora vehicular", "veh·min"


def _transversal_saturations(res: SimulationRunResult) -> list[tuple[str, str, int, int, float]]:
    out = []
    for m in res.link_metrics:
        if m.is_transversal and m.storage_capacity_veh > 0:
            out.append(
                (
                    m.link_id,
                    m.link_name,
                    m.max_queue_veh,
                    m.storage_capacity_veh,
                    m.max_queue_veh / m.storage_capacity_veh,
                )
            )
    return out


class ConstrainedSignalOptimizer:
    """Implementación de `SignalOptimizerPort` mediante búsqueda acotada determinista."""

    def __init__(self, simulator: TrafficSimulatorPort | None = None) -> None:
        self._simulator: TrafficSimulatorPort = simulator or DiscreteQueueTrafficSimulator()

    # ------------------------------------------------------------------ API pública
    def optimize(
        self,
        *,
        case: CaseStudy,
        demand_id: str,
        constraints: OptimizationConstraints,
        dt_s: int = 5,
    ) -> OptimizationResult:
        started = perf_counter()
        demand = next((d for d in case.demand_profiles if d.id == demand_id), None)
        if demand is None:
            raise ValueError(f"DemandSet '{demand_id}' no existe en caso '{case.id}'")

        plans = case.base_plans
        base_candidate: _Candidate = tuple(
            (tuple(ph.green_s for ph in p.phases), p.offset_s) for p in plans
        )
        base_res = self._simulator.run(
            scenario_label=f"{case.id}:base:{demand.id}",
            network=case.network,
            signal_plans=plans,
            demand=demand,
            dt_s=dt_s,
            record_timeline=False,
        )

        seen: set[_Candidate] = set()
        evaluations = 0
        best: _Evaluation | None = None

        def budget_left() -> bool:
            return evaluations < constraints.max_evaluations

        def evaluate(candidate: _Candidate, *, force: bool = False) -> _Evaluation | None:
            nonlocal evaluations, best
            if candidate in seen or (not force and not budget_left()):
                return None
            seen.add(candidate)
            evaluations += 1
            ev = self._evaluate(
                case=case,
                demand=demand,
                base_res=base_res,
                base_candidate=base_candidate,
                candidate=candidate,
                constraints=constraints,
                dt_s=dt_s,
            )
            if best is None or ev.rank_key() < best.rank_key():
                best = ev
            return ev

        # 1) Semilla: plan base sin cambios (siempre se evalúa)
        evaluate(base_candidate, force=True)

        # 2) Semilla: propuesta por defecto del caso (verdes acotados)
        evaluate(self._candidate_from_patch(case.default_proposal, plans, constraints))

        # 3) Barrido grueso coordenado sobre el incumbente
        for idx in range(len(plans)):
            assert best is not None
            incumbent = best.candidate
            offset_keep = incumbent[idx][1]
            for greens in self._coarse_splits(incumbent[idx][0], constraints):
                evaluate(
                    self._with_plan(incumbent, idx, plans, greens, offset_keep, constraints)
                )
        for idx, plan in enumerate(plans):
            if idx == 0:
                continue  # El primer cruce fija la referencia temporal del corredor
            assert best is not None
            incumbent = best.candidate
            greens_keep = incumbent[idx][0]
            cycle = self._cycle(plan, greens_keep)
            stride = constraints.offset_step_s * max(
                1, ceil(cycle / (6 * constraints.offset_step_s))
            )
            for offset in range(0, cycle, stride):
                evaluate(
                    self._with_plan(incumbent, idx, plans, greens_keep, offset, constraints)
                )

        # 4) Refinamiento local (descenso coordenado, mejor mejora por ronda)
        while budget_left():
            assert best is not None
            incumbent_eval = best
            for neighbor in self._neighbors(incumbent_eval.candidate, plans, constraints):
                if not budget_left():
                    break
                evaluate(neighbor)
            if best is incumbent_eval:
                break  # óptimo local o vecindario agotado

        assert best is not None
        winner: _Evaluation = best

        # Pasada final con timeline completo para el mapa 2D
        final_comp = self._final_comparison(case, demand, winner.patch, dt_s)
        final_eval = self._classify(
            candidate=winner.candidate,
            patch=winner.patch,
            comparison=final_comp,
            constraints=constraints,
        )
        case.network.validate_proposal_patch(final_eval.patch, plans)

        reason = self._build_reason(
            ev=final_eval,
            is_base=winner.candidate == base_candidate,
            demand=demand,
            constraints=constraints,
            evaluations=evaluations,
        )
        return OptimizationResult(
            case_id=case.id,
            demand_id=demand.id,
            feasible=final_eval.feasible,
            best_proposal=final_eval.patch,
            comparison=final_comp,
            iterations_evaluated=evaluations,
            reason=reason,
            objective_used=constraints.objective,
            elapsed_ms=round((perf_counter() - started) * 1000.0, 1),
        )

    # ------------------------------------------------------------------ evaluación
    def _evaluate(
        self,
        *,
        case: CaseStudy,
        demand: DemandSet,
        base_res: SimulationRunResult,
        base_candidate: _Candidate,
        candidate: _Candidate,
        constraints: OptimizationConstraints,
        dt_s: int,
    ) -> _Evaluation:
        patch = self._patch_from_candidate(case.base_plans, candidate, constraints)
        if candidate == base_candidate:
            prop_res = base_res  # Sin cambios: misma corrida determinista
        else:
            prop_network, prop_plans = apply_proposal_patch(case.network, case.base_plans, patch)
            prop_res = self._simulator.run(
                scenario_label=f"{case.id}:{patch.id}:{demand.id}",
                network=prop_network,
                signal_plans=prop_plans,
                demand=demand,
                dt_s=dt_s,
                record_timeline=False,
            )
        comp = build_comparison_result(case.id, demand, base_res, prop_res)
        return self._classify(
            candidate=candidate, patch=patch, comparison=comp, constraints=constraints
        )

    @staticmethod
    def _classify(
        *,
        candidate: _Candidate,
        patch: ProposalPatch,
        comparison: ComparisonResult,
        constraints: OptimizationConstraints,
    ) -> _Evaluation:
        sats = _transversal_saturations(comparison.proposal)
        base_by_link = {m.link_id: m for m in comparison.base.link_metrics}
        max_sat = max((s[4] for s in sats), default=0.0)
        # Un tramo transversal cumple si está bajo el límite configurado, o si ya venía
        # sobre el límite en el plan base pero NO alcanza saturación total (< 100%) ni empeora.
        effective_limits: list[float] = []
        link_ok: list[bool] = []
        for link_id, _name, q, cap, sat in sats:
            base_q = base_by_link[link_id].max_queue_veh if link_id in base_by_link else 0
            base_sat = (base_q / cap) if cap > 0 else 0.0
            if sat <= constraints.max_transversal_saturation:
                effective_limits.append(constraints.max_transversal_saturation)
                link_ok.append(True)
            elif base_sat > constraints.max_transversal_saturation and sat < 1.0 and q <= base_q:
                effective_limits.append(base_sat)
                link_ok.append(True)
            else:
                effective_limits.append(constraints.max_transversal_saturation)
                link_ok.append(False)

        greens_ok = all(
            constraints.min_green_s <= g <= constraints.max_green_s
            for greens, _offset in candidate
            for g in greens
        )
        excess = sum(max(0.0, s[4] - eff) for s, eff in zip(sats, effective_limits))
        severe = sum(
            1 for a in comparison.spillover_alerts if a.spillback_worsened or a.is_transversal
        )
        feasible = greens_ok and (not comparison.proposal_rejected_for_spillover) and all(link_ok)
        return _Evaluation(
            candidate=candidate,
            patch=patch,
            comparison=comparison,
            feasible=feasible,
            objective_value=_objective_value(comparison.proposal, constraints.objective),
            max_transversal_saturation=max_sat,
            excess_transversal_saturation=excess,
            severe_alerts=severe,
        )

    def _final_comparison(
        self,
        case: CaseStudy,
        demand: DemandSet,
        patch: ProposalPatch,
        dt_s: int,
    ) -> ComparisonResult:
        base_res = self._simulator.run(
            scenario_label=f"{case.id}:base:{demand.id}",
            network=case.network,
            signal_plans=case.base_plans,
            demand=demand,
            dt_s=dt_s,
            record_timeline=True,
        )
        prop_network, prop_plans = apply_proposal_patch(case.network, case.base_plans, patch)
        prop_res = self._simulator.run(
            scenario_label=f"{case.id}:{patch.id}:{demand.id}",
            network=prop_network,
            signal_plans=prop_plans,
            demand=demand,
            dt_s=dt_s,
            record_timeline=True,
        )
        return build_comparison_result(case.id, demand, base_res, prop_res)

    # ------------------------------------------------------------------ candidatos
    @staticmethod
    def _cycle(plan: SignalPlan, greens: tuple[int, ...]) -> int:
        return sum(g + ph.yellow_s + ph.all_red_s for g, ph in zip(greens, plan.phases))

    @staticmethod
    def _clamp_green(green: int, constraints: OptimizationConstraints) -> int:
        return max(constraints.min_green_s, min(constraints.max_green_s, green))

    def _with_plan(
        self,
        candidate: _Candidate,
        idx: int,
        plans: tuple[SignalPlan, ...],
        greens: tuple[int, ...],
        offset: int,
        constraints: OptimizationConstraints,
    ) -> _Candidate:
        genes = list(candidate)
        genes[idx] = (greens, offset)
        return self._normalize(tuple(genes), plans, constraints)

    def _normalize(
        self,
        candidate: _Candidate,
        plans: tuple[SignalPlan, ...],
        constraints: OptimizationConstraints,
    ) -> _Candidate:
        """Acota verdes a [min, max] (rebalanceando para preservar ciclo si aplica) y desfase a [0, ciclo)."""
        out = []
        for (greens, offset), plan in zip(candidate, plans):
            target_sum = sum(ph.green_s for ph in plan.phases)
            clamped = [self._clamp_green(g, constraints) for g in greens]
            if constraints.preserve_cycle:
                diff = target_sum - sum(clamped)
                if diff != 0:
                    for i in range(len(clamped)):
                        if diff == 0:
                            break
                        if diff > 0:
                            room = constraints.max_green_s - clamped[i]
                            add = min(diff, room)
                            clamped[i] += add
                            diff -= add
                        else:
                            room = clamped[i] - constraints.min_green_s
                            sub = min(-diff, room)
                            clamped[i] -= sub
                            diff += sub
            clamped_t = tuple(clamped)
            cycle = self._cycle(plan, clamped_t)
            out.append((clamped_t, offset % cycle if cycle > 0 else 0))
        return tuple(out)

    def _candidate_from_patch(
        self,
        patch: ProposalPatch,
        plans: tuple[SignalPlan, ...],
        constraints: OptimizationConstraints,
    ) -> _Candidate:
        ov = {(o.intersection_id, o.phase_id): o.green_s for o in patch.signal_overrides}
        genes = tuple(
            (
                tuple(ov.get((p.intersection_id, ph.id), ph.green_s) for ph in p.phases),
                patch.offset_overrides.get(p.intersection_id, p.offset_s),
            )
            for p in plans
        )
        return self._normalize(genes, plans, constraints)

    @staticmethod
    def _coarse_splits(
        greens: tuple[int, ...],
        constraints: OptimizationConstraints,
    ) -> list[tuple[int, ...]]:
        """Repartos gruesos entre la fase 0 y cada otra fase manteniendo su suma de verde."""
        out: list[tuple[int, ...]] = []
        step = constraints.green_step_s
        for j in range(1, len(greens)):
            total = greens[0] + greens[j]
            lo = max(constraints.min_green_s, total - constraints.max_green_s)
            hi = min(constraints.max_green_s, total - constraints.min_green_s)
            if lo > hi:
                continue
            stride = step * max(1, ceil((hi - lo) / (6 * step)))
            levels = list(range(lo, hi + 1, stride))
            if levels[-1] != hi:
                levels.append(hi)
            for g0 in levels:
                new = list(greens)
                new[0] = g0
                new[j] = total - g0
                out.append(tuple(new))
        return out

    def _neighbors(
        self,
        candidate: _Candidate,
        plans: tuple[SignalPlan, ...],
        constraints: OptimizationConstraints,
    ) -> list[_Candidate]:
        step = constraints.green_step_s
        out: list[_Candidate] = []
        for idx, (greens, offset) in enumerate(candidate):
            n = len(greens)
            if constraints.preserve_cycle:
                for a in range(n):
                    for b in range(n):
                        if a == b:
                            continue
                        ga, gb = greens[a] + step, greens[b] - step
                        if ga > constraints.max_green_s or gb < constraints.min_green_s:
                            continue
                        new = list(greens)
                        new[a], new[b] = ga, gb
                        out.append(
                            self._with_plan(candidate, idx, plans, tuple(new), offset, constraints)
                        )
            else:
                for a in range(n):
                    for delta in (step, -step):
                        g = greens[a] + delta
                        if not (constraints.min_green_s <= g <= constraints.max_green_s):
                            continue
                        new = list(greens)
                        new[a] = g
                        out.append(
                            self._with_plan(candidate, idx, plans, tuple(new), offset, constraints)
                        )
            if idx > 0:
                o_step = constraints.offset_step_s
                for delta in (o_step, -o_step, 2 * o_step, -2 * o_step):
                    out.append(
                        self._with_plan(candidate, idx, plans, greens, offset + delta, constraints)
                    )
        return out

    @staticmethod
    def _patch_from_candidate(
        plans: tuple[SignalPlan, ...],
        candidate: _Candidate,
        constraints: OptimizationConstraints,
    ) -> ProposalPatch:
        overrides: list[SignalPhaseOverride] = []
        offsets: dict[str, int] = {}
        changes: list[str] = []
        for plan, (greens, offset) in zip(plans, candidate):
            for phase, g in zip(plan.phases, greens):
                if g != phase.green_s:
                    overrides.append(
                        SignalPhaseOverride(
                            intersection_id=plan.intersection_id,
                            phase_id=phase.id,
                            green_s=g,
                        )
                    )
                    changes.append(f"{phase.name}: {phase.green_s}→{g} s")
            if offset != plan.offset_s:
                offsets[plan.intersection_id] = offset
                changes.append(f"desfase {plan.intersection_id}: {plan.offset_s}→{offset} s")
        key = "_".join(
            "-".join(str(g) for g in greens) + f"o{offset}" for greens, offset in candidate
        )
        summary = (
            "Plan semafórico optimizado (borrador estimado, no aprobado): " + "; ".join(changes)
            if changes
            else "Sin cambios respecto al plan base (ningún candidato lo supera bajo restricciones)."
        )
        return ProposalPatch(
            id=f"prop_opt_{constraints.objective}_{key}",
            name="Plan semafórico optimizado con restricciones",
            summary=summary,
            signal_overrides=tuple(overrides),
            offset_overrides=offsets,
            assumptions=(
                (
                    "Resultado estimado por simulación determinista sobre demanda supuesta; "
                    "no es una medida aprobada."
                ),
                (
                    f"Restricciones: verde ∈ [{constraints.min_green_s}, {constraints.max_green_s}] s, "
                    f"saturación transversal ≤ {constraints.max_transversal_saturation:.0%}, "
                    f"ciclo preservado={'sí' if constraints.preserve_cycle else 'no'}."
                ),
                "Solo se ajustan verdes y desfases; amarillos, todo-rojo y pistas se mantienen.",
            ),
            confirmed_by_human=False,
        )

    # ------------------------------------------------------------------ explicación
    @staticmethod
    def _build_reason(
        *,
        ev: _Evaluation,
        is_base: bool,
        demand: DemandSet,
        constraints: OptimizationConstraints,
        evaluations: int,
    ) -> str:
        comp = ev.comparison
        label, unit = _objective_label(constraints.objective)
        base_obj = _objective_value(comp.base, constraints.objective)
        prop_obj = ev.objective_value
        limit = constraints.max_transversal_saturation
        sats = _transversal_saturations(comp.proposal)

        if ev.feasible:
            top = max(sats, key=lambda s: s[4], default=None)
            if top is None:
                sat_txt = "sin tramos transversales en la red"
            elif top[4] <= limit:
                sat_txt = (
                    f"saturación transversal máxima {top[4]:.0%} en {top[1]} ({top[2]}/{top[3]} veh) "
                    f"≤ límite {limit:.0%}"
                )
            else:
                sat_txt = (
                    f"saturación transversal máxima {top[4]:.0%} en {top[1]} ({top[2]}/{top[3]} veh), "
                    f"sin empeorar la cola del plan base"
                )
            if is_base:
                return (
                    f"Ningún candidato factible mejora el plan base tras {evaluations} evaluaciones "
                    f"bajo demanda '{demand.label}'; se conserva el plan base. "
                    f"Sin traslado de fila ni spillback agravado; {sat_txt} (estimado)."
                )
            if prop_obj >= base_obj:
                return (
                    f"Plan factible tras {evaluations} evaluaciones bajo demanda '{demand.label}': "
                    f"mantiene {label} en {prop_obj:.2f} {unit} con mejor balance operativo, "
                    f"sin traslado de fila ni spillback agravado; {sat_txt} (estimado)."
                )
            pct = ((prop_obj - base_obj) / base_obj * 100.0) if base_obj > 0 else 0.0
            return (
                f"Plan factible tras {evaluations} evaluaciones: {label} baja de "
                f"{base_obj:.2f} a {prop_obj:.2f} {unit} ({pct:+.1f}%) bajo demanda "
                f"'{demand.label}' (estimado sobre demanda supuesta). Cero alertas de traslado "
                f"de fila o spillback agravado; {sat_txt}."
            )

        problems: list[str] = []
        base_by_link = {m.link_id: m for m in comp.base.link_metrics}
        for link_id, name, q, cap, sat in sats:
            base_q = base_by_link[link_id].max_queue_veh if link_id in base_by_link else 0
            base_sat = (base_q / cap) if cap > 0 else 0.0
            violates_sat = sat > limit and not (base_sat > limit and sat < 1.0 and q <= base_q)
            if violates_sat:
                problems.append(
                    f"{name} ({link_id}) cola máx {q}/{cap} veh = {sat:.0%} (límite {limit:.0%})"
                )
        cap_by_link = {m.link_id: m.storage_capacity_veh for m in comp.proposal.link_metrics}
        for a in comp.spillover_alerts:
            if a.spillback_worsened or a.is_transversal:
                cap = cap_by_link.get(a.link_id, 0)
                problems.append(
                    f"{a.link_name} ({a.link_id}): {a.reason.lower()}, cola máx "
                    f"{a.base_max_queue}→{a.proposal_max_queue}/{cap} veh"
                )
        if comp.delta_delay_veh_min > 0:
            problems.append(f"la demora vehicular total aumenta {comp.delta_delay_pct:+.1f}%")
        detail = "; ".join(problems) if problems else "restricciones no satisfechas"
        return (
            f"Sin plan factible tras {evaluations} evaluaciones bajo demanda '{demand.label}'. "
            f"Se entrega el compromiso de menor violación ({label} {prop_obj:.2f} vs base "
            f"{base_obj:.2f} {unit}, estimado). Cuello(s) de botella: {detail}."
        )
