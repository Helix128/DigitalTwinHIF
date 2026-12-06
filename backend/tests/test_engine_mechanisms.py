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


# --- M6: tiempo perdido al partir ------------------------------------------------------------------

def _plan(lost: int, green: int = 20) -> SignalPlan:
    ph = SignalPhase("f1", "f1", green_s=green, yellow_s=3, all_red_s=2, served_link_ids=("l1",), lost_time_s=lost)
    return SignalPlan(id="p1", name="p1", intersection_id="n1", offset_s=0, phases=(ph,))


def test_tiempo_perdido_cero_es_identico_y_no_suma_al_ciclo() -> None:
    net = _net(_link("l1", sat=1800, storage=60, entry=True))
    d = _demand(150, horizon=300)
    sin_campo = SignalPlan(id="p1", name="p1", intersection_id="n1", offset_s=0, phases=(
        SignalPhase("f1", "f1", green_s=20, yellow_s=3, all_red_s=2, served_link_ids=("l1",)),))  # sin lost_time_s
    assert _run(net, d, (_plan(0),)) == _run(net, d, (sin_campo,))
    assert _plan(4).cycle_s == _plan(0).cycle_s == 25


def test_tiempo_perdido_reduce_la_descarga_con_cola() -> None:
    net = _net(_link("l1", sat=1800, storage=60, entry=True))
    d = _demand(150, horizon=300)
    sin, con = _run(net, d, (_plan(0),)), _run(net, d, (_plan(3),))
    assert con.completed_trips < sin.completed_trips
    assert con.total_delay_veh_min > sin.total_delay_veh_min
    assert _run(net, d, (_plan(6),)).completed_trips <= con.completed_trips  # monótono


def test_tiempo_perdido_no_se_arrastra_a_los_verdes_siguientes() -> None:
    """La deuda del tiempo perdido se perdona al cerrar el verde: los ciclos posteriores descargan igual."""
    net = _net(_link("l1", sat=1800, storage=200, entry=True))
    d = _demand(400, horizon=600, step=1)
    res = _run(net, d, (_plan(6, green=10),))
    assert res.completed_trips > 0
    # Con 10 s de verde y 6 perdidos quedan ~4-5 s útiles por ciclo de 15 s: ~20 ciclos -> unas decenas de autos, no cero ni todo.
    assert res.completed_trips < _run(net, d, (_plan(0, green=10),)).completed_trips


def test_si_el_verde_no_supera_el_tiempo_perdido_no_sale_nadie() -> None:
    """Físicamente correcto: un verde de 5 s con 6 s perdidos se gasta entero en arrancar."""
    net = _net(_link("l1", sat=1800, storage=200, entry=True))
    assert _run(net, _demand(100, horizon=300), (_plan(6, green=5),)).completed_trips == 0


# --- M5: pérdida de capacidad por ventana ----------------------------------------------------------

def _loss(pct: float, start: int = 0, end: int = 0) -> Network:
    return _net(_link("l1", sat=1800, storage=80, entry=True, window_loss_pct=pct, window_start_s=start, window_end_s=end))


def test_ventana_sin_perdida_es_identica_y_devuelve_la_capacidad_exacta() -> None:
    d = _demand(200, horizon=300)
    assert _run(_loss(0.0), d) == _run(_net(_link("l1", sat=1800, storage=80, entry=True)), d)
    lk = _loss(0.0).links[0]
    assert lk.effective_saturation_flow(10) == lk.saturation_flow_vph


def test_perdida_en_ventana_reduce_viajes_y_aumenta_demora() -> None:
    d = _demand(200, horizon=300)
    sin, con = _run(_loss(0.0), d), _run(_loss(60.0), d)
    assert con.completed_trips < sin.completed_trips and con.total_delay_veh_min > sin.total_delay_veh_min


def test_la_perdida_solo_rige_dentro_de_la_ventana() -> None:
    lk = _loss(50.0, 100, 200).links[0]
    assert lk.effective_saturation_flow(50) == 1800 and lk.effective_saturation_flow(150) == 900
    assert lk.effective_saturation_flow(200) == 1800
    assert _loss(50.0).links[0].effective_saturation_flow(0) == 900  # fin <= inicio: todo el horizonte
    d = _demand(200, horizon=300)
    fuera = _run(_loss(80.0, 250, 300), d)
    todo = _run(_loss(80.0), d)
    assert todo.completed_trips <= fuera.completed_trips <= _run(_loss(0.0), d).completed_trips


@pytest.mark.parametrize("pct", [-1.0, 100.0])
def test_perdida_fuera_de_rango_se_rechaza(pct: float) -> None:
    with pytest.raises(Exception):  # noqa: B017,PT011
        _loss(pct)


# --- M7: escalonar salidas (supuesto de entrada) ----------------------------------------------------

def test_escalonar_conserva_viajes_y_solo_cambia_la_hora() -> None:
    from digital_twin.application.assumptions import _stagger_trips

    d = _demand(50, horizon=600, step=1)  # 50 salidas en 49 s
    out = _stagger_trips(d, "l1", 5.0)
    assert len(out.trips) == 50 and {t.id for t in out.trips} == {t.id for t in d.trips}
    assert all(a.origin_link_id == b.origin_link_id and a.path_link_ids == b.path_link_ids and a.mode == b.mode
               for a, b in zip(sorted(out.trips, key=lambda t: t.id), sorted(d.trips, key=lambda t: t.id)))
    assert max(t.depart_s for t in out.trips) - min(t.depart_s for t in out.trips) == 300
    assert out.horizon_s == d.horizon_s


def test_escalonar_nunca_comprime_ni_cambia_con_cero() -> None:
    from digital_twin.application.assumptions import _stagger_trips

    d = _demand(50, horizon=600, step=10)  # ya abarca 490 s
    assert _stagger_trips(d, "l1", 0.0) is d
    assert _stagger_trips(d, "l1", 2.0) is d  # 120 s < 490 s: no comprime
    assert _stagger_trips(_demand(1), "l1", 5.0).trips == _demand(1).trips


def test_escalonar_aplana_la_punta_y_baja_la_demora() -> None:
    net = _net(_link("l1", sat=600, storage=300, entry=True))
    punta = _demand(150, horizon=900, step=0)  # todos a la vez
    from digital_twin.application.assumptions import _stagger_trips

    flat = _stagger_trips(punta, "l1", 12.0)
    a, b = _run(net, punta), _run(net, flat)
    assert b.total_delay_veh_min < a.total_delay_veh_min and b.requested_trips == a.requested_trips


def test_comparacion_con_supuestos_nuevos_conserva_la_misma_demanda() -> None:
    """Los supuestos de entrada nuevos pasan por OverriddenCaseRepository: base y propuesta usan la misma demanda."""
    from pathlib import Path

    from digital_twin.application.assumptions import OverriddenCaseRepository, catalog
    from digital_twin.application.use_cases import CompareScenariosUseCase
    from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository

    cases = JsonCaseRepository(Path(__file__).resolve().parents[2] / "cases")
    case = cases.get_case("costanera_nueva_tajamar")
    specs = catalog(case)
    overrides = [
        (next(s.parametro for s in specs if s.parametro.startswith("pce.")), 2.0),
        (next(s.parametro for s in specs if ".stagger_min[" in s.parametro), 20.0),
    ]
    repo = OverriddenCaseRepository(cases, overrides)
    for comp in CompareScenariosUseCase(case_repo=repo, simulator=DiscreteQueueTrafficSimulator()).execute(case_id=case.id):
        comp.validate_invariants()
        assert comp.base.requested_trips == comp.proposal.requested_trips
