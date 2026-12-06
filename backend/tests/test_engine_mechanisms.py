"""Mecanismos del motor agregados por docs/decisiones/variables-por-tipo.md (paso 4): neutro idéntico y efecto medible."""

from __future__ import annotations

from dataclasses import replace

import pytest

from digital_twin.domain.models import (
    DemandSet, GeoPoint, Intersection, Link, Network, SignalPhase, SignalPlan, SimulationRunResult, Trip,
)
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator


def _link(lid: str, *, sat: float, storage: int, entry: bool = False, **kw: object) -> Link:
    return Link(id=lid, name=lid, from_node="a" if entry else "n1", to_node="n1" if entry else "n2", length_m=40.0, lanes=1,
                storage_capacity_veh=storage, saturation_flow_vph=sat, free_flow_speed_kmh=36.0, allowed_turns=("straight",),
                coordinates=(GeoPoint(0, 0), GeoPoint(0, 0.001)), is_external_entry=entry, **kw)  # type: ignore[arg-type]


def _net(*links: Link) -> Network:
    return Network(id="n", name="n", city="t", center=GeoPoint(0, 0), links=links,
                   intersections=(Intersection("n1", "N1", GeoPoint(0, 0), (links[0].id,), ()),))


def _demand(n: int, *, horizon: int = 600, step: int = 1, **trip_kw: object) -> DemandSet:
    trips = tuple(Trip(id=f"t{i}", depart_s=i * step, origin_link_id="l1", path_link_ids=("l1",), **trip_kw)  # type: ignore[arg-type]
                  for i in range(n))
    return DemandSet(id="d", label="d", horizon_s=horizon, seed=1, scale_factor=1.0, trips=trips)


def _run(net: Network, demand: DemandSet, plans: tuple[SignalPlan, ...] = ()) -> SimulationRunResult:
    res = DiscreteQueueTrafficSimulator().run(scenario_label="t", network=net, signal_plans=plans, demand=demand,
                                              record_timeline=False)
    res.validate_invariants()
    return res


# --- M4: peso por vehículo -------------------------------------------------------------------------

def test_pce_uno_es_identico_al_default() -> None:
    net = _net(_link("l1", sat=900, storage=6, entry=True))
    a = _run(net, _demand(80))
    b = _run(net, _demand(80, pce=1.0))
    assert a == b
    assert a.pending_trips == 0 or a.completed_trips > 0


def test_pce_mayor_reduce_la_descarga_y_alarga_la_demora() -> None:
    net = _net(_link("l1", sat=900, storage=40, entry=True))
    ligero, pesado = _run(net, _demand(100, horizon=300)), _run(net, _demand(100, horizon=300, pce=3.0))
    assert pesado.completed_trips < ligero.completed_trips
    assert pesado.total_delay_veh_min > ligero.total_delay_veh_min


def test_pce_ocupa_espacio_de_cola() -> None:
    net = _net(_link("l1", sat=0.0001, storage=4, entry=True))  # nada sale: solo mide cuántos caben
    caben_autos = _run(net, _demand(10, horizon=60, step=0)).link_metrics[0].max_queue_veh
    caben_buses = _run(net, _demand(10, horizon=60, step=0, pce=2.0)).link_metrics[0].max_queue_veh
    assert (caben_autos, caben_buses) == (4, 2)


def test_vehiculo_mas_pesado_que_un_paso_no_bloquea_para_siempre() -> None:
    """Un vehículo con pce 4 en un tramo lento sale igual: gasta presupuesto a deuda y se recupera."""
    net = _net(_link("l1", sat=600, storage=10, entry=True))
    res = _run(net, _demand(6, horizon=600, step=20, pce=4.0))
    assert res.completed_trips == 6


@pytest.mark.parametrize("pce", [0.0, -1.0])
def test_pce_invalido_se_rechaza(pce: float) -> None:
    with pytest.raises(Exception):  # noqa: B017,PT011 - DomainValidationError
        Trip(id="x", depart_s=0, origin_link_id="l1", path_link_ids=("l1",), pce=pce)


def test_la_huella_de_demanda_solo_cambia_si_cambia_el_peso() -> None:
    d1, d2 = _demand(5), _demand(5, pce=1.0)
    assert d1.fingerprint() == d2.fingerprint()
    assert _demand(5, pce=2.0).fingerprint() != d1.fingerprint()
    assert replace(d1, trips=d1.trips).fingerprint() == d1.fingerprint()
