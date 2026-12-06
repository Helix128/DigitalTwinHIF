"""Operaciones puras sobre la demanda: escalonar salidas conservando los mismos viajes."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace

from digital_twin.domain.errors import InvariantViolationError
from digital_twin.domain.models import DemandSet


def stagger_trips(d: DemandSet, origin: str, spread_min: float) -> DemandSet:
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
    spread_s = min(spread_s, d.horizon_s - 1 - t0)  # la ventana queda dentro del horizonte: sin viajes apilados al final
    if spread_s <= sel[-1].depart_s - t0:
        return d
    moved = {t.id: replace(t, depart_s=t0 + int(round(k * spread_s / (n - 1)))) for k, t in enumerate(sel)}
    trips = tuple(sorted((moved.get(t.id, t) for t in d.trips), key=lambda t: (t.depart_s, t.id)))
    return replace(d, trips=trips)


def stagger_demand(d: DemandSet, overrides: Mapping[str, float]) -> tuple[DemandSet, float, float]:
    """(demanda escalonada, veh·min desplazados, personas·hora desplazadas): cuánto se movió la gente de hora."""
    out = d
    for origin, minutes in sorted(overrides.items()):
        out = stagger_trips(out, origin, minutes)
    if out is d:
        return d, 0.0, 0.0
    before = {t.id: t for t in d.trips}
    veh_s = sum(abs(t.depart_s - before[t.id].depart_s) for t in out.trips)
    pers_s = sum(abs(t.depart_s - before[t.id].depart_s) * t.occupancy for t in out.trips)
    return out, round(veh_s / 60.0, 2), round(pers_s / 3600.0, 2)


def verify_only_departures_moved(base: DemandSet, moved: DemandSet, origins: frozenset[str]) -> None:
    """Segundo invariante: mismos viajes; la hora de salida solo puede diferir en los accesos escalonados."""
    if base.trip_set_fingerprint() != moved.trip_set_fingerprint():
        raise InvariantViolationError("El escalonamiento cambió el conjunto de viajes, no solo sus horas")
    old = {t.id: t for t in base.trips}
    for t in moved.trips:
        if t.depart_s != old[t.id].depart_s and t.origin_link_id not in origins:
            raise InvariantViolationError(f"El escalonamiento movió el viaje {t.id}, que no sale de un acceso escalonado")
