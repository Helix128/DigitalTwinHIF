"""Regresiones de saturación, sensibilidad y contratos HTTP."""

from dataclasses import replace
from math import isfinite
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from digital_twin.application.use_cases import apply_proposal_patch
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)
from digital_twin.interfaces.http.app import create_app
from digital_twin.interfaces.http.dependencies import get_settings

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"
TAJAMAR = "costanera_nueva_tajamar"
HOLANDA = "costanera_holanda_hospital"
CORTIJO = "el_cortijo_patagonica"


@pytest.fixture
def client():
    with TestClient(create_app()) as test_client:
        yield test_client


@pytest.mark.parametrize("case_id", [TAJAMAR, HOLANDA])
def test_triple_demand_preserves_every_trip(case_id):
    case = JsonCaseRepository(CASES_DIR).get_case(case_id)
    nominal = next(d for d in case.demand_profiles if d.id == "dem_mid")
    stressed = replace(
        nominal,
        scale_factor=3 * nominal.scale_factor,
        trips=tuple(
            replace(trip, id=f"{copy}-{trip.id}")
            for copy in range(3)
            for trip in nominal.trips
        ),
    )
    proposal_network, proposal_plans = apply_proposal_patch(
        case.network, case.base_plans, case.default_proposal
    )
    engine = DiscreteQueueTrafficSimulator()
    for label, network, plans in (
        ("base", case.network, case.base_plans),
        ("propuesta", proposal_network, proposal_plans),
    ):
        run = engine.run(
            scenario_label=label, network=network, signal_plans=plans, demand=stressed
        )
        assert run.demand_fingerprint == stressed.fingerprint()
        assert run.requested_trips == 3 * len(nominal.trips)
        assert (
            run.completed_trips + run.pending_in_network + run.pending_external
            == run.requested_trips
        )
        assert run.pending_external > 0
        assert run.external_wait_veh_min > 0
        assert all(m.max_queue_veh <= m.storage_capacity_veh for m in run.link_metrics)


def test_zero_second_green_never_releases_its_link():
    case = JsonCaseRepository(CASES_DIR).get_case(TAJAMAR)
    nominal = next(d for d in case.demand_profiles if d.id == "dem_mid")
    plan = next(p for p in case.base_plans if p.intersection_id == "int_tajamar")
    phase = next(p for p in plan.phases if p.id == "ph_ab_main")
    (entry,) = phase.served_link_ids
    demand = replace(nominal, trips=tuple(t for t in nominal.trips if t.origin_link_id == entry))
    red_plan = replace(
        plan,
        phases=tuple(replace(p, green_s=0) if p.id == phase.id else p for p in plan.phases),
    )
    run = DiscreteQueueTrafficSimulator().run(
        scenario_label="verde cero", network=case.network, signal_plans=(red_plan,), demand=demand
    )
    entry_metrics = next(m for m in run.link_metrics if m.link_id == entry)
    assert run.completed_trips == entry_metrics.throughput_veh == 0
    assert run.pending_in_network == entry_metrics.storage_capacity_veh
    assert run.pending_external > 0
    assert run.pending_in_network + run.pending_external == len(demand.trips)


@pytest.mark.parametrize(
    ("case_id", "expected_rejections", "expected_improvement"),
    [(TAJAMAR, [False, True, True], True), (HOLANDA, [True, True, True], False)],
)
def test_sensitivity_breakpoints(client, case_id, expected_rejections, expected_improvement):
    response = client.post("/api/simulate/compare", json={"case_id": case_id})
    assert response.status_code == 200, response.text
    comparisons = response.json()["comparisons"]
    assert [r["base"]["scenario_label"].split(":")[-1] for r in comparisons] == [
        "dem_low", "dem_mid", "dem_high"
    ]
    assert [r["proposal_rejected_for_spillover"] for r in comparisons] == expected_rejections
    loads = []
    fingerprints = set()
    for result in comparisons:
        base, proposal = result["base"], result["proposal"]
        assert base["demand_fingerprint"] == proposal["demand_fingerprint"]
        assert base["requested_trips"] == proposal["requested_trips"]
        loads.append(base["requested_trips"])
        fingerprints.add(base["demand_fingerprint"])
        for run in (base, proposal):
            assert (
                run["completed_trips"] + run["pending_in_network"] + run["pending_external"]
                == run["requested_trips"]
            )
        delay_delta = result["delta_delay_veh_min"]
        assert delay_delta != 0
        assert (delay_delta < 0) is expected_improvement
        if expected_improvement and result["proposal_rejected_for_spillover"]:
            assert any(
                alert["is_transversal"] or alert["spillback_worsened"]
                for alert in result["spillover_alerts"]
            )
    assert loads[0] < loads[1] < loads[2]
    assert len(fingerprints) == 3


def test_api_el_cortijo_optional_preset(client):
    response = client.get(f"/api/cases/{CORTIJO}")
    assert response.status_code == 200, response.text
    case = response.json()
    assert case["id"] == CORTIJO
    assert case["scenario_role"] == "optional"
    assert case["network"]["links"]


@pytest.mark.parametrize("case_id", [TAJAMAR, HOLANDA, CORTIJO])
def test_api_compare_preserves_trips_and_reports_person_delay(client, case_id):
    response = client.post(
        "/api/simulate/compare", json={"case_id": case_id, "record_timeline": False}
    )
    assert response.status_code == 200, response.text
    comparisons = response.json()["comparisons"]
    assert len(comparisons) == 3
    for comparison in comparisons:
        assert comparison["case_id"] == case_id
        base, proposal = comparison["base"], comparison["proposal"]
        assert base["demand_fingerprint"] == proposal["demand_fingerprint"]
        assert base["requested_trips"] == proposal["requested_trips"]
        for run in (base, proposal):
            assert (
                run["completed_trips"] + run["pending_in_network"] + run["pending_external"]
                == run["requested_trips"]
            )
            hours = run["total_person_delay_hours"]
            assert isfinite(hours) and hours > 0
            assert "supuesta" in run["occupancy_assumption_note"].lower()
        assert comparison["delta_person_delay_hours"] == round(
            proposal["total_person_delay_hours"] - base["total_person_delay_hours"], 2
        )


def test_api_tajamar_layers_include_census_feature_collection(client):
    path = f"/api/cases/{TAJAMAR}/layers"
    response = client.get(path)
    assert response.status_code == 200, response.text
    index = response.json()
    assert index["case_id"] == TAJAMAR
    layers = {layer["name"]: layer["format"] for layer in index["layers"] if layer["available"]}
    assert layers["censo_2024_costanera"] == layers["osm_costanera_buildings"] == "geojson"
    assert layers["croma_red_geometries"] == layers["croma_stop_pc207"] == "json"

    response = client.get(f"{path}/censo_2024_costanera")
    assert response.status_code == 200, response.text
    census = response.json()
    assert census["type"] == "FeatureCollection"
    features = census["features"]
    assert len(features) == 115
    assert all(feature["geometry"]["type"] in {"Polygon", "MultiPolygon"} for feature in features)
    assert sum(feature["properties"]["n_per"] for feature in features) == 12_098
    assert sum(feature["properties"]["n_vp"] for feature in features) == 7_784
    assert census["metadata"]["status"] == "publicado"


@pytest.mark.parametrize(
    ("overrides", "invalid_field"),
    [
        ({"lane_overrides": [{"link_id": "calle_inexistente", "lanes": 1}]}, "calle_inexistente"),
        ({"offset_overrides": {"cruce_inexistente": 5}}, "cruce_inexistente"),
        (
            {"signal_overrides": [
                {"intersection_id": "int_tajamar", "phase_id": "fase_inexistente", "green_s": 5}
            ]},
            "fase_inexistente",
        ),
        (
            {"signal_overrides": [
                {"intersection_id": "int_tajamar", "phase_id": "ph_ab_main", "green_s": 4}
            ]},
            "green_s",
        ),
        (
            {"signal_overrides": [
                {"intersection_id": "int_tajamar", "phase_id": "ph_ab_main", "green_s": 181}
            ]},
            "green_s",
        ),
    ],
)
def test_api_rejects_patch_with_invalid_graph_or_green_time(client, overrides, invalid_field):
    response = client.post(
        "/api/simulate/compare",
        json={
            "case_id": TAJAMAR,
            "proposal": {"id": "stress", "name": "Stress", "confirmed_by_human": True, **overrides},
        },
    )
    assert response.status_code == 422, response.text
    assert invalid_field in str(response.json()["detail"])


@pytest.mark.parametrize("case_id", [TAJAMAR, HOLANDA, CORTIJO])
def test_api_croma_without_key_merges_versioned_cache(client, monkeypatch, case_id):
    monkeypatch.setenv("CROMA_API_KEY", "")
    monkeypatch.setenv("CROMA_FALLBACK_TO_CACHE", "true")
    monkeypatch.setenv("CROMA_CACHE_DIR", str(CASES_DIR / "cache"))
    get_settings.cache_clear()
    try:
        response = client.post("/api/croma/enrich", json={"case_id": case_id})
    finally:
        get_settings.cache_clear()
    assert response.status_code == 200, response.text
    records = response.json()["records"]
    ids = {entry["id"] for entry in records}
    assert {
        "croma_contraloria_022426N12",
        "croma_contraloria_021269N09",
        "croma_cmf_regulations_inmobiliaria",
    }.issubset(ids)
    if case_id in (TAJAMAR, HOLANDA):
        assert {f"croma_red_stops_{case_id}", "croma_leychile_1095541"}.issubset(ids)
    assert len(ids) == len(records)
    for entry in records:
        assert entry["cached"] is True
        assert entry["status"] == "publicado"
        assert entry["via"] == "croma"
        assert entry["period"] and entry["unit"] and entry["source_url"].startswith("https://")


VPN_ASSUMPTIONS = {
    "capex_musd": 100,
    "annual_net_cashflow_musd": 150,
    "operating_years": 1,
    "discount_rate_annual": 0.12,
    "monthly_holding_cost_musd": 1,
    "redesign_cost_musd": 10,
    "salvage_value_musd": 30,
}


def test_api_vpn_decreases_with_delay_and_returns_ordered_ranges(client):
    ranges = []
    for delay in (0, 12, 24):
        response = client.post(
            "/api/finance/vpn", json={**VPN_ASSUMPTIONS, "delay_months": delay}
        )
        assert response.status_code == 200, response.text
        result = response.json()
        low, mid, high = (result[f"delayed_npv_{k}_musd"] for k in ("low", "mid", "high"))
        assert low <= mid <= high
        assert result["data_status"] == "supuesto"
        for label, value in zip(("low", "mid", "high"), (low, mid, high), strict=True):
            assert result[f"delta_npv_{label}_musd"] == pytest.approx(
                value - result["base_npv_musd"], abs=0.011
            )
        ranges.append((low, mid, high))

    for immediate, year_one, year_two in zip(*ranges, strict=True):
        assert immediate > year_one > year_two


@pytest.mark.parametrize("cancelled", [False, True])
def test_api_vpn_discounts_each_cash_flow_once(client, cancelled):
    response = client.post(
        "/api/finance/vpn",
        json={**VPN_ASSUMPTIONS, "delay_months": 12, "is_cancelled": cancelled},
    )
    assert response.status_code == 200, response.text
    result = response.json()

    # Año 0 CAPEX, meses 1–12 espera, mes 6 rediseño, año 1 rescate o año 2 operación.
    annual_factor = 1.12
    holding_pv = (1 - 1 / annual_factor) / (annual_factor ** (1 / 12) - 1)
    redesign_pv = 10 / annual_factor ** 0.5
    inflow_pv = 30 / annual_factor if cancelled else 150 / annual_factor ** 2
    assert result["base_npv_musd"] == round(150 / annual_factor - 100, 2)
    assert result["delayed_npv_mid_musd"] == round(inflow_pv - 100 - holding_pv - redesign_pv, 2)


def test_api_conserves_trips_when_step_does_not_divide_horizon(client):
    response = client.post("/api/simulate/compare", json={"case_id": TAJAMAR, "dt_s": 11})
    assert response.status_code == 200, response.text
    for result in response.json()["comparisons"]:
        for run in (result["base"], result["proposal"]):
            assert (
                run["completed_trips"] + run["pending_in_network"] + run["pending_external"]
                == run["requested_trips"]
            )
