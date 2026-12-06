"""Supuestos de entrada editables de un caso: catálogo de parámetros, límites físicos y overrides.

Puro: no calcula métricas de resultado (eso es del simulador); solo describe y reemplaza ENTRADAS.
Rutas de parámetro:
- ``signal_plans.<plan_id>.phases.<phase_id>.green_s|yellow_s|all_red_s``
- ``signal_plans.<plan_id>.phases.<phase_id>.lost_time_s`` (tiempo perdido al partir; no suma al ciclo)
- ``signal_plans.<plan_id>.offset_s``
- ``demand.<demand_id>.flows[<link_id>]`` (un solo modo en el origen) o ``flows[<link_id>:<modo>]``
- ``demand.<demand_id>.stagger_min[<link_id>]`` (dispersión mínima de las salidas por un acceso; 0 = sin cambio)
- ``occupancy.<modo>``
- ``pce.<modo>`` (peso de un vehículo del modo en equivalentes de auto: espacio de cola y capacidad de descarga)
- ``links.<link_id>.lanes|saturation_flow_vph|free_flow_speed_kmh``
- ``links.<link_id>.window_loss_pct|window_start_s|window_end_s`` (pérdida de capacidad en una ventana horaria)
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable
from dataclasses import dataclass, replace
from typing import Any

from digital_twin.application.ports import CaseRepositoryPort
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import CaseStudy, DemandSet, Link, SignalPhase, SignalPlan, Trip

GREEN_MIN_S, GREEN_MAX_S = 5, 180
CYCLE_MIN_S, CYCLE_MAX_S = 40, 180
YELLOW_MIN_S, YELLOW_MAX_S = 3, 6
ALL_RED_MIN_S, ALL_RED_MAX_S = 0, 8
LOST_TIME_MIN_S, LOST_TIME_MAX_S = 0, 6
FLOW_CAPACITY_FACTOR = 1.2
LANES_MIN, LANES_MAX = 1, 6
SAT_FLOW_PER_LANE = (900.0, 2200.0)
SPEED_KMH = (10.0, 80.0)
OCCUPANCY_LIMITS = {"auto": (1.0, 4.0), "bus": (10.0, 90.0)}
OCCUPANCY_OTHER = (1.0, 90.0)
PCE_LIMITS = (1.0, 6.0)
WINDOW_LOSS_PCT = (0.0, 90.0)

_FLOWS = re.compile(r"^demand\.([^.\[\]]+)\.flows\[(.+)\]$")
_STAGGER = re.compile(r"^demand\.([^.\[\]]+)\.stagger_min\[(.+)\]$")


@dataclass(frozen=True)
class ParamSpec:
    parametro: str
    valor_actual: float
    unidad: str
    minimo: float
    maximo: float
    descripcion: str = ""
    entero: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "parametro": self.parametro,
            "valor_actual": self.valor_actual,
            "unidad": self.unidad,
            "limites": [self.minimo, self.maximo],
            "descripcion": self.descripcion,
        }


def _occ_limits(mode: str) -> tuple[float, float]:
    if mode == "auto":
        return OCCUPANCY_LIMITS["auto"]
    if mode.startswith("bus"):
        return OCCUPANCY_LIMITS["bus"]
    return OCCUPANCY_OTHER


def _origin_trips(d: DemandSet) -> dict[tuple[str, str], int]:
    out: dict[tuple[str, str], int] = {}
    for t in d.trips:
        out[(t.origin_link_id, t.mode)] = out.get((t.origin_link_id, t.mode), 0) + 1
    return out


def _vph(count: int, horizon_s: int) -> float:
    return round(count * 3600.0 / horizon_s, 1)


def catalog(case: CaseStudy) -> list[ParamSpec]:
    """Todos los supuestos editables con su valor actual y límites físicos."""
    out: list[ParamSpec] = []
    for plan in case.base_plans:
        cyc = plan.cycle_s
        out.append(ParamSpec(
            f"signal_plans.{plan.id}.offset_s", plan.offset_s, "s", 0, max(cyc - 1, 0),
            f"Desfase del plan en {plan.intersection_id}", True,
        ))
        for ph in plan.phases:
            base = f"signal_plans.{plan.id}.phases.{ph.id}"
            out.append(ParamSpec(f"{base}.green_s", ph.green_s, "s", GREEN_MIN_S, GREEN_MAX_S,
                                 f"Verde de '{ph.name}'", True))
            out.append(ParamSpec(f"{base}.yellow_s", ph.yellow_s, "s", YELLOW_MIN_S, YELLOW_MAX_S,
                                 f"Amarillo de '{ph.name}'", True))
            out.append(ParamSpec(f"{base}.all_red_s", ph.all_red_s, "s", ALL_RED_MIN_S,
                                 ALL_RED_MAX_S, f"Todo rojo de '{ph.name}'", True))
            out.append(ParamSpec(f"{base}.lost_time_s", ph.lost_time_s, "s", LOST_TIME_MIN_S,
                                 LOST_TIME_MAX_S, f"Tiempo perdido al partir en '{ph.name}'", True))
    links = {lk.id: lk for lk in case.network.links}
    horizon_s = float(max((d.horizon_s for d in case.demand_profiles), default=3600))
    for d in case.demand_profiles:
        counts = _origin_trips(d)
        modes_by_origin: dict[str, list[str]] = {}
        for (origin, mode) in sorted(counts):
            modes_by_origin.setdefault(origin, []).append(mode)
        for origin, modes in modes_by_origin.items():
            lk = links.get(origin)
            cap = lk.saturation_flow_vph if lk else 0.0
            out.append(ParamSpec(
                f"demand.{d.id}.stagger_min[{origin}]", 0.0, "min", 0.0, round(d.horizon_s / 60.0, 1),
                f"Dispersión mínima de las salidas por '{lk.name if lk else origin}' (0 = sin cambio; perfil '{d.label}')",
            ))
            for mode in modes:
                key = origin if len(modes) == 1 else f"{origin}:{mode}"
                name = lk.name if lk else origin
                out.append(ParamSpec(
                    f"demand.{d.id}.flows[{key}]", _vph(counts[(origin, mode)], d.horizon_s),
                    "veh/h", 0.0, round(cap * FLOW_CAPACITY_FACTOR, 1),
                    f"Flujo de {mode} que entra por '{name}' (perfil '{d.label}')",
                ))
    occ: dict[str, list[float]] = {}
    for d in case.demand_profiles:
        for t in d.trips:
            occ.setdefault(t.mode, []).append(t.occupancy)
    for mode, vals in sorted(occ.items()):
        lo, hi = _occ_limits(mode)
        out.append(ParamSpec(f"occupancy.{mode}", round(sum(vals) / len(vals), 2),
                             "personas/veh", lo, hi, f"Ocupación media de '{mode}'"))
    pce: dict[str, list[float]] = {}
    for d in case.demand_profiles:
        for t in d.trips:
            pce.setdefault(t.mode, []).append(t.pce)
    for mode, vals in sorted(pce.items()):
        out.append(ParamSpec(f"pce.{mode}", round(sum(vals) / len(vals), 2), "veh equiv.", PCE_LIMITS[0], PCE_LIMITS[1],
                             f"Peso de un vehículo '{mode}' (equivalente en autos)"))
    for lk in case.network.links:
        if lk.lanes >= 1:
            out.append(ParamSpec(
                f"links.{lk.id}.lanes", float(lk.lanes), "pistas",
                float(LANES_MIN), float(LANES_MAX),
                f"Pistas de '{lk.name}'", True,
            ))
            out.append(ParamSpec(
                f"links.{lk.id}.saturation_flow_vph", lk.saturation_flow_vph, "veh/h",
                SAT_FLOW_PER_LANE[0] * lk.lanes, SAT_FLOW_PER_LANE[1] * lk.lanes,
                f"Flujo de saturación de '{lk.name}' ({lk.lanes} pistas)",
            ))
        out.append(ParamSpec(f"links.{lk.id}.free_flow_speed_kmh", lk.free_flow_speed_kmh,
                             "km/h", SPEED_KMH[0], SPEED_KMH[1], f"Velocidad libre de '{lk.name}'"))
        if lk.saturation_flow_vph > 0:
            out.append(ParamSpec(f"links.{lk.id}.window_loss_pct", lk.window_loss_pct, "%", WINDOW_LOSS_PCT[0],
                                 WINDOW_LOSS_PCT[1], f"Pérdida de capacidad de '{lk.name}' en una ventana horaria"))
            out.append(ParamSpec(f"links.{lk.id}.window_start_s", float(lk.window_start_s), "s", 0.0, horizon_s,
                                 f"Inicio de la ventana de pérdida en '{lk.name}'", True))
            out.append(ParamSpec(f"links.{lk.id}.window_end_s", float(lk.window_end_s), "s", 0.0, horizon_s,
                                 f"Fin de la ventana de pérdida en '{lk.name}' (0 = todo el horizonte)", True))
    return out


def canonicalize(case: CaseStudy, raw: str, known: dict[str, ParamSpec] | None = None) -> str | None:
    """Normaliza alias (id de intersección por id de plan, nombre de tramo por id). None si no existe."""
    raw = (raw or "").strip()
    known = known if known is not None else {s.parametro: s for s in catalog(case)}
    if raw in known:
        return raw
    plan_by_inter = {p.intersection_id: p.id for p in case.base_plans}
    parts = raw.split(".")
    if len(parts) >= 2 and parts[0] == "signal_plans" and parts[1] in plan_by_inter:
        alt = ".".join([parts[0], plan_by_inter[parts[1]], *parts[2:]])
        if alt in known:
            return alt
    if m := _FLOWS.match(raw):
        dem, inner = m.group(1), m.group(2)
        link_part, _, mode = inner.partition(":")
        by_name = {lk.name.lower(): lk.id for lk in case.network.links}
        link_id = link_part if link_part in {lk.id for lk in case.network.links} else by_name.get(
            link_part.strip().lower(), link_part
        )
        for cand in (f"{link_id}:{mode}" if mode else link_id,):
            alt = f"demand.{dem}.flows[{cand}]"
            if alt in known:
                return alt
    return None


def validate_value(spec: ParamSpec, value: Any) -> float:
    """Devuelve el valor (redondeado si es entero) o lanza DomainValidationError."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise DomainValidationError(f"{spec.parametro}: valor no numérico")
    v = float(round(value)) if spec.entero else float(value)
    if v < spec.minimo or v > spec.maximo:
        raise DomainValidationError(
            f"{spec.parametro}: {v:g} fuera de límites [{spec.minimo:g}, {spec.maximo:g}] {spec.unidad}"
        )
    return v


# --- aplicación ---------------------------------------------------------------------------------

def _rescale_trips(
    d: DemandSet, origin: str, mode: str | None, target_vph: float
) -> DemandSet:
    sel = sorted(
        (t for t in d.trips if t.origin_link_id == origin and (mode is None or t.mode == mode)),
        key=lambda t: (t.depart_s, t.id),
    )
    n = len(sel)
    n2 = int(round(target_vph * d.horizon_s / 3600.0))
    if n == 0 or n2 == n:
        return d
    sel_ids = {t.id for t in sel}
    rest = [t for t in d.trips if t.id not in sel_ids]
    if n2 < n:
        keep = {int((i + 0.5) * n / n2) for i in range(n2)} if n2 else set()
        new = [t for i, t in enumerate(sel) if i in keep]
    else:
        extra = n2 - n
        shift = max(1, int(d.horizon_s / (2 * n)))
        clones = [
            Trip(
                id=f"{sel[j].id}_x{i}",
                depart_s=min(d.horizon_s - 1, sel[j].depart_s + shift),
                origin_link_id=sel[j].origin_link_id,
                path_link_ids=sel[j].path_link_ids,
                mode=sel[j].mode,
                occupancy=sel[j].occupancy,
            )
            for i in range(extra)
            for j in [int((i + 0.5) * n / extra)]
        ]
        new = [*sel, *clones]
    trips = tuple(sorted([*rest, *new], key=lambda t: (t.depart_s, t.id)))
    return replace(d, trips=trips)


def _stagger_trips(d: DemandSet, origin: str, spread_min: float) -> DemandSet:
    """Reparte las salidas de un acceso en al menos `spread_min` minutos. Mismos viajes, solo cambia `depart_s`.

    Nunca comprime: si las salidas ya cubren esa ventana, no cambia nada. Primera y última salida conservan su
    posición relativa y el resto se reparte uniformemente entre ellas.
    """
    sel = sorted((t for t in d.trips if t.origin_link_id == origin), key=lambda t: (t.depart_s, t.id))
    n = len(sel)
    spread_s = int(round(spread_min * 60.0))
    if n < 2 or spread_s <= sel[-1].depart_s - sel[0].depart_s:
        return d
    t0 = sel[0].depart_s
    moved = {
        t.id: replace(t, depart_s=min(d.horizon_s - 1, t0 + int(round(k * spread_s / (n - 1))))) for k, t in enumerate(sel)
    }
    trips = tuple(sorted((moved.get(t.id, t) for t in d.trips), key=lambda t: (t.depart_s, t.id)))
    return replace(d, trips=trips)


def _map_plan(case: CaseStudy, plan_id: str, fn: Any) -> CaseStudy:
    return replace(case, base_plans=tuple(fn(p) if p.id == plan_id else p for p in case.base_plans))


def _apply_one(case: CaseStudy, parametro: str, v: float, touched: set[str]) -> CaseStudy:
    parts = parametro.split(".")
    if parts[0] == "signal_plans":
        plan_id = parts[1]
        touched.add(plan_id)
        if len(parts) == 3 and parts[2] == "offset_s":
            return _map_plan(case, plan_id, lambda p: replace(p, offset_s=int(v)))
        phase_id, fld = parts[3], parts[4]

        def edit(p: SignalPlan) -> SignalPlan:
            return replace(p, phases=tuple(
                replace(ph, **{fld: int(v)}) if ph.id == phase_id else ph for ph in p.phases
            ))

        return _map_plan(case, plan_id, edit)
    if parts[0] == "demand" and (ms := _STAGGER.match(parametro)):
        dem_id, origin = ms.group(1), ms.group(2)
        return replace(case, demand_profiles=tuple(
            _stagger_trips(d, origin, v) if d.id == dem_id else d for d in case.demand_profiles
        ))
    if parts[0] == "demand":
        m = _FLOWS.match(parametro)
        assert m is not None
        dem_id, inner = m.group(1), m.group(2)
        origin, _, mode = inner.partition(":")
        return replace(case, demand_profiles=tuple(
            _rescale_trips(d, origin, mode or None, v) if d.id == dem_id else d
            for d in case.demand_profiles
        ))
    if parts[0] == "occupancy":
        mode = parts[1]
        return replace(case, demand_profiles=tuple(
            replace(d, trips=tuple(
                replace(t, occupancy=v) if t.mode == mode else t for t in d.trips
            )) for d in case.demand_profiles
        ))
    if parts[0] == "pce":
        mode = parts[1]
        return replace(case, demand_profiles=tuple(
            replace(d, trips=tuple(replace(t, pce=v) if t.mode == mode else t for t in d.trips))
            for d in case.demand_profiles
        ))
    lk_id, fld = parts[1], parts[2]

    def edit_link(lk: Link) -> Link:
        if lk.id != lk_id:
            return lk
        if fld == "lanes":
            new_lanes = int(v)
            ratio = (new_lanes / lk.lanes) if lk.lanes > 0 else 1.0
            return replace(
                lk,
                lanes=new_lanes,
                saturation_flow_vph=round(lk.saturation_flow_vph * ratio, 1),
                storage_capacity_veh=max(1, round(lk.storage_capacity_veh * ratio)),
            )
        if fld in ("window_start_s", "window_end_s"):
            return replace(lk, **{fld: int(v)})
        return replace(lk, **{fld: v})

    net = replace(case.network, links=tuple(edit_link(lk) for lk in case.network.links))
    return replace(case, network=net)


def apply_overrides(case: CaseStudy, overrides: Iterable[tuple[str, float]]) -> CaseStudy:
    """Caso derivado con los valores reemplazados. Valida existencia, límites y ciclos (40-180 s)."""
    cur, touched = case, set[str]()
    for parametro, value in overrides:
        known = {s.parametro: s for s in catalog(cur)}
        canon = canonicalize(cur, parametro, known)
        if canon is None:
            raise DomainValidationError(f"Parámetro '{parametro}' no existe en el caso '{case.id}'")
        v = validate_value(known[canon], value)
        cur = _apply_one(cur, canon, v, touched)
    for plan in cur.base_plans:
        if plan.id in touched and not CYCLE_MIN_S <= plan.cycle_s <= CYCLE_MAX_S:
            raise DomainValidationError(
                f"Plan '{plan.id}': ciclo {plan.cycle_s} s fuera de [{CYCLE_MIN_S}, {CYCLE_MAX_S}] s"
            )
        if plan.id in touched and any(not GREEN_MIN_S <= ph.green_s <= GREEN_MAX_S for ph in plan.phases):
            raise DomainValidationError(f"Plan '{plan.id}': verde fuera de rango")
    return cur


class OverriddenCaseRepository:
    """Decora un repositorio de casos aplicando overrides de un proyecto (no toca cases/**)."""

    def __init__(self, inner: CaseRepositoryPort, overrides: Iterable[tuple[str, float]]) -> None:
        self._inner = inner
        self._overrides = tuple(overrides)

    def list_case_ids(self) -> list[str]:
        return self._inner.list_case_ids()

    def get_case(self, case_id: str) -> CaseStudy:
        case = self._inner.get_case(case_id)
        return apply_overrides(case, self._overrides) if self._overrides else case
