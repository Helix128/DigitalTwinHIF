"""Generación determinista de candidatos simulables a partir del catálogo y la red del caso."""

from __future__ import annotations

import random
from collections.abc import Sequence
from dataclasses import dataclass, replace

from digital_twin.application.assumptions import SAT_FLOW_PER_LANE
from digital_twin.application.use_cases import proposal_demand
from digital_twin.domain.interventions import Intervention, InterventionType
from digital_twin.domain.models import (
    CaseStudy,
    LaneOverride,
    ProposalPatch,
    SignalPhaseOverride,
    SignalPlan,
)

GREEN_SHIFT_S = 10
MIN_GREEN_S = 10
MAX_GREEN_S = 120
STAGGER_STEPS_MIN = (15.0, 30.0)  # repartir las salidas del acceso en al menos 15 o 30 min
SERVICE_STEPS = (0.2, 0.4)  # +20 % y +40 % de capacidad de servicio del acceso


@dataclass(frozen=True)
class Candidate:
    id: str
    label: str
    origin: str  # optimizer | catalog
    interventions: tuple[Intervention, ...]
    patch: ProposalPatch


def _signature(p: ProposalPatch) -> tuple:
    return (
        tuple(sorted((o.intersection_id, o.phase_id, o.green_s) for o in p.signal_overrides)),
        tuple(sorted((o.link_id, o.lanes, o.saturation_flow_vph) for o in p.lane_overrides)),
        tuple(sorted(p.offset_overrides.items())),
        tuple(sorted(p.stagger_overrides.items())),
    )


def _patch(pid: str, name: str, summary: str, **kw) -> ProposalPatch:  # type: ignore[no-untyped-def]
    return ProposalPatch(
        id=pid, name=name, summary=summary,
        assumptions=("Candidato generado por el catálogo de intervenciones (supuesto).",), **kw,
    )


def _shift(plan: SignalPlan, src: int, dst: int) -> tuple[SignalPhaseOverride, ...] | None:
    a, b = plan.phases[src], plan.phases[dst]
    if a.green_s - GREEN_SHIFT_S < MIN_GREEN_S or b.green_s + GREEN_SHIFT_S > MAX_GREEN_S:
        return None
    return (
        SignalPhaseOverride(plan.intersection_id, a.id, a.green_s - GREEN_SHIFT_S),
        SignalPhaseOverride(plan.intersection_id, b.id, b.green_s + GREEN_SHIFT_S),
    )


def timing_moves(case: CaseStudy) -> list[Candidate]:
    out: list[Candidate] = []
    for plan in case.base_plans:
        for i in range(len(plan.phases)):
            for j in range(len(plan.phases)):
                if i == j:
                    continue
                ov = _shift(plan, i, j)
                if ov is None:
                    continue
                a, b = plan.phases[i].id, plan.phases[j].id
                cid = f"timing:{plan.intersection_id}:{a}>{b}"
                iv = Intervention(
                    InterventionType.SIGNAL_TIMING,
                    f"{GREEN_SHIFT_S}s de verde de {a} a {b} en {plan.intersection_id}",
                    params={"intersection_id": plan.intersection_id},
                )
                out.append(Candidate(cid, iv.description, "catalog", (iv,), _patch(
                    cid, iv.description, "Reparto de verdes con ciclo preservado.",
                    signal_overrides=ov)))
    return out


def priority_moves(case: CaseStudy) -> list[Candidate]:
    """Verde extra a la fase que sirve un tramo de acceso sensible (toma de la fase más larga)."""
    out: list[Candidate] = []
    plans = {p.intersection_id: p for p in case.base_plans}
    for site in case.sensitive_sites:
        for link_id in site.link_ids:
            for plan in plans.values():
                dst = next((k for k, ph in enumerate(plan.phases) if link_id in ph.served_link_ids), None)
                if dst is None:
                    continue
                donors = sorted(
                    (k for k in range(len(plan.phases)) if k != dst),
                    key=lambda k: (-plan.phases[k].green_s, k),
                )
                for src in donors:
                    ov = _shift(plan, src, dst)
                    if ov is None:
                        continue
                    cid = f"priority:{site.id}:{link_id}"
                    desc = f"Prioridad a {site.name}: +{GREEN_SHIFT_S}s a la fase que sirve {link_id}"
                    iv = Intervention(InterventionType.EMERGENCY_ACCESS_PRIORITY, desc,
                                      params={"site_id": site.id, "link_id": link_id})
                    out.append(Candidate(cid, desc, "catalog", (iv,), _patch(
                        cid, desc, "Prioriza el acceso asistencial vía verde.", signal_overrides=ov)))
                    break
    return out


def coordination_moves(case: CaseStudy) -> list[Candidate]:
    out: list[Candidate] = []
    for plan in case.base_plans[1:]:  # el primer cruce es la referencia de desfase
        for k, frac in (("+25", 0.25), ("-25", -0.25)):
            off = int(round(plan.offset_s + frac * plan.cycle_s)) % plan.cycle_s
            cid = f"coord:{plan.intersection_id}:{k}"
            desc = f"Desfase de {plan.intersection_id} a {off}s ({k}% del ciclo)"
            iv = Intervention(InterventionType.SIGNAL_COORDINATION, desc,
                              params={"intersection_id": plan.intersection_id})
            out.append(Candidate(cid, desc, "catalog", (iv,), _patch(
                cid, desc, "Coordinación por desfase.", offset_overrides={plan.intersection_id: off})))
    return out


def lane_moves(case: CaseStudy) -> list[Candidate]:
    out: list[Candidate] = []
    for link in case.network.links:
        if link.lanes < 1:
            continue
        cid = f"lane:{link.id}:+1"
        desc = f"Pista adicional en {link.name} ({link.lanes}→{link.lanes + 1})"
        iv = Intervention(InterventionType.ADD_LANE, desc, quantity=link.length_m / 1000.0,
                          params={"link_id": link.id})
        out.append(Candidate(cid, desc, "catalog", (iv,), _patch(
            cid, desc, "Una pista adicional (capacidad proporcional).",
            lane_overrides=(LaneOverride(link.id, link.lanes + 1),))))
    return out


def service_moves(case: CaseStudy) -> list[Candidate]:
    """Más capacidad de servicio en accesos SIN semáforo (barrera, pórtico o caja adicional): misma cantidad de pistas.

    Es la palanca de un acceso que no tiene verde que repartir. El costo no tiene comparables en el catálogo, así
    que el CAPEX sale sin valor (supuesto), nunca en cero.
    """
    controlled = {p.intersection_id for p in case.base_plans if p.phases}
    out: list[Candidate] = []
    for link in case.network.links:
        if not link.is_external_entry or link.lanes < 1 or link.saturation_flow_vph <= 0 or link.to_node in controlled:
            continue
        cap = SAT_FLOW_PER_LANE[1] * link.lanes
        for step in SERVICE_STEPS:
            new = round(min(link.saturation_flow_vph * (1.0 + step), cap), 1)
            if new <= link.saturation_flow_vph:
                continue
            cid = f"service:{link.id}:+{round(step * 100)}"
            desc = f"Capacidad de servicio de {link.name} +{round(step * 100)} % ({link.saturation_flow_vph:g}→{new:g} veh/h)"
            iv = Intervention(InterventionType.ACCESS_SERVICE_CAPACITY, desc, params={"link_id": link.id})
            out.append(Candidate(cid, desc, "catalog", (iv,), _patch(
                cid, desc, "Más capacidad de servicio del acceso, sin cambiar pistas (supuesto de modelación).",
                lane_overrides=(LaneOverride(link.id, link.lanes, saturation_flow_vph=new),))))
    return out


def stagger_moves(case: CaseStudy) -> list[Candidate]:
    """Escalonar salidas de un acceso: mueve a las personas de hora, con los mismos viajes.

    Solo para accesos con al menos dos salidas en la demanda del caso. Su costo es el desplazamiento (se suma a la
    demora de la propuesta) y no tiene comparables de costo: el CAPEX sale sin valor (supuesto), nunca en cero.
    """
    origins = sorted({t.origin_link_id for d in case.demand_profiles for t in d.trips})
    by_id = {l.id: l for l in case.network.links}
    out: list[Candidate] = []
    for oid in origins:
        link = by_id.get(oid)
        if link is None or not link.is_external_entry:
            continue
        for minutes in STAGGER_STEPS_MIN:
            probe = ProposalPatch(id="probe", name="", summary="", stagger_overrides={oid: minutes})
            if all(proposal_demand(d, probe) is None for d in case.demand_profiles):
                continue  # no cambia ninguna salida (ya están más repartidas): no se ofrece un candidato vacío
            cid = f"stagger:{oid}:{round(minutes)}"
            desc = f"Escalonar salidas por {link.name} en {round(minutes)} min"
            iv = Intervention(InterventionType.STAGGERED_HOURS, desc, params={"link_id": oid, "minutes": minutes})
            out.append(Candidate(cid, desc, "catalog", (iv,), _patch(
                cid, desc, "Mueve a las personas de hora; no es un supuesto del caso. Su desplazamiento suma a la demora.",
                stagger_overrides={oid: minutes})))
    return out


def merge(a: Candidate, b: Candidate) -> Candidate | None:
    """Combina dos candidatos; None si colisionan en fase, tramo o cruce."""
    sa = {(o.intersection_id, o.phase_id) for o in a.patch.signal_overrides}
    sb = {(o.intersection_id, o.phase_id) for o in b.patch.signal_overrides}
    la = {o.link_id for o in a.patch.lane_overrides}
    lb = {o.link_id for o in b.patch.lane_overrides}
    if sa & sb or la & lb or set(a.patch.offset_overrides) & set(b.patch.offset_overrides) \
            or set(a.patch.stagger_overrides) & set(b.patch.stagger_overrides):
        return None
    cid = f"{a.id}+{b.id}"
    desc = f"{a.label}; {b.label}"
    patch = _patch(
        cid, desc, "Combinación de intervenciones.",
        signal_overrides=a.patch.signal_overrides + b.patch.signal_overrides,
        lane_overrides=a.patch.lane_overrides + b.patch.lane_overrides,
        offset_overrides={**a.patch.offset_overrides, **b.patch.offset_overrides},
        stagger_overrides={**a.patch.stagger_overrides, **b.patch.stagger_overrides},
    )
    return Candidate(cid, desc, "catalog", a.interventions + b.interventions, patch)


def build_pool(
    case: CaseStudy, *, seed: int, prioritized_ids: Sequence[str] = ()
) -> list[Candidate]:
    """Pool ordenado: prioridad asistencial primero; el resto mezclado con `seed`.

    `prioritized_ids` (p. ej. de un LLM) solo adelanta candidatos; ids desconocidos se ignoran.
    """
    prio = priority_moves(case)
    timing, coord, lanes = timing_moves(case), coordination_moves(case), lane_moves(case)
    service, stagger = service_moves(case), stagger_moves(case)
    pairs = [
        m for x in (*timing, *coord, *prio) for y in lanes if (m := merge(x, y)) is not None
    ]
    rest = [*timing, *coord, *lanes, *service, *pairs]
    random.Random(seed).shuffle(rest)
    rest.extend(stagger)  # al final y sin mezclar: no altera el orden ni los candidatos que ya se probaban
    if prioritized_ids:
        rank = {cid: k for k, cid in enumerate(prioritized_ids)}
        rest.sort(key=lambda c: rank.get(c.id, len(rank)))  # estable: omitidos conservan orden
    pool: list[Candidate] = []
    seen: set = set()
    for c in [*prio, *rest]:
        sig = _signature(c.patch)
        if sig in seen:
            continue
        seen.add(sig)
        pool.append(c)
    return pool


def candidate_from_optimizer(patch: ProposalPatch) -> Candidate | None:
    ivs: list[Intervention] = []
    inters = {o.intersection_id for o in patch.signal_overrides}
    if inters:
        ivs.append(Intervention(InterventionType.SIGNAL_TIMING,
                                "Plan semafórico del optimizador", quantity=float(len(inters))))
    if patch.offset_overrides:
        ivs.append(Intervention(InterventionType.SIGNAL_COORDINATION,
                                "Desfases del optimizador",
                                quantity=float(len(patch.offset_overrides))))
    if patch.lane_overrides:
        return None  # el optimizador actual no modifica pistas; no se infiere costo
    if not ivs:
        return None
    return Candidate("optimizer", "Plan semafórico del optimizador", "optimizer", tuple(ivs),
                     replace(patch, id="optimizer"))
