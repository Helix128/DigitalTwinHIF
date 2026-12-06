"""`pce` opcional en la demanda de los casos JSON: lectura, validación y huella intacta sin el campo."""

from __future__ import annotations

import copy
from pathlib import Path

import pytest

from digital_twin.domain.errors import DomainValidationError
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository, _build_demand_set
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator

CASES = Path(__file__).resolve().parents[2] / "cases"
CASE_IDS = ("costanera_nueva_tajamar", "costanera_holanda_hospital")


def _raw(case_id: str = "costanera_nueva_tajamar") -> dict:
    import json

    raw = json.loads((CASES / f"{case_id}.json").read_text(encoding="utf-8"))
    d = next(d for d in raw["demand_profiles"] if "route_flows" in d)
    return copy.deepcopy(d)


def _with_pce(raw: dict, pce: object) -> dict:
    out = copy.deepcopy(raw)
    for f in out["route_flows"]:
        f["pce"] = pce
    return out


def test_route_flows_con_pce_pesa_todos_los_viajes_y_cambia_la_huella() -> None:
    raw = _raw()
    base = _build_demand_set(raw)
    pesado = _build_demand_set(_with_pce(raw, 2.5))
    assert len(pesado.trips) == len(base.trips) > 0
    assert all(t.pce == 2.5 for t in pesado.trips)
    assert pesado.fingerprint() != base.fingerprint()


@pytest.mark.parametrize("case_id", CASE_IDS)
def test_sin_pce_o_con_pce_uno_la_huella_no_cambia(case_id: str) -> None:
    case = JsonCaseRepository(CASES).get_case(case_id)
    import json

    raw = json.loads((CASES / f"{case_id}.json").read_text(encoding="utf-8"))
    for demand, raw_d in zip(case.demand_profiles, raw["demand_profiles"]):
        assert all(t.pce == 1.0 for t in demand.trips)
        explicit = _build_demand_set(
            _with_pce(raw_d, 1.0) if "route_flows" in raw_d else
            {**raw_d, "trips": [{**t, "pce": 1} for t in raw_d["trips"]]}
        )
        assert explicit.fingerprint() == demand.fingerprint()
        assert explicit.trips == demand.trips


def test_pce_en_lista_de_trips() -> None:
    raw = {"id": "d", "label": "d", "horizon_s": 60, "seed": 1,
           "trips": [{"id": "a", "depart_s": 0, "origin_link_id": "l", "path_link_ids": ["l"], "pce": 2.0},
                     {"id": "b", "depart_s": 1, "origin_link_id": "l", "path_link_ids": ["l"]}]}
    a, b = _build_demand_set(raw).trips
    assert (a.pce, b.pce) == (2.0, 1.0)


@pytest.mark.parametrize("bad", [0, 0.0, -1, "2", None, True, float("nan"), float("inf")])
def test_pce_invalido_se_rechaza_en_ambas_ramas(bad: object) -> None:
    with pytest.raises(DomainValidationError, match="pce"):
        _build_demand_set(_with_pce(_raw(), bad))
    trips = {"id": "d", "label": "d", "horizon_s": 60, "seed": 1,
             "trips": [{"id": "a", "depart_s": 0, "origin_link_id": "l", "path_link_ids": ["l"], "pce": bad}]}
    with pytest.raises(DomainValidationError, match="pce"):
        _build_demand_set(trips)


def test_bus_pesado_no_reduce_la_demora_y_conserva_viajes() -> None:
    case = JsonCaseRepository(CASES).get_case("costanera_nueva_tajamar")
    raw = _raw()
    sim = DiscreteQueueTrafficSimulator()

    def run(demand):
        res = sim.run(scenario_label="t", network=case.network, signal_plans=case.base_plans,
                      demand=demand, record_timeline=False)
        res.validate_invariants()
        assert res.completed_trips + res.pending_trips == res.requested_trips
        return res

    ligero, pesado = run(_build_demand_set(raw)), run(_build_demand_set(_with_pce(raw, 2.0)))
    assert pesado.requested_trips == ligero.requested_trips
    assert pesado.total_delay_veh_min >= ligero.total_delay_veh_min
