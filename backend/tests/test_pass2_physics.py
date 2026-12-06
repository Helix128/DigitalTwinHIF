"""Tests de Pase 2: métricas horas-persona, capas geoespaciales y caso El Cortijo."""

from __future__ import annotations

from fastapi.testclient import TestClient

from digital_twin.application.use_cases import CompareScenariosUseCase
from digital_twin.domain.models import (
    DemandSet,
    GeoPoint,
    Intersection,
    Link,
    Network,
    SignalPhase,
    SignalPlan,
    Trip,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)
from digital_twin.interfaces.http.app import create_app
from digital_twin.interfaces.http.dependencies import get_settings


def _build_single_link_network() -> tuple[Network, tuple[SignalPlan, ...]]:
    network = Network(
        id="net_person_delay_test",
        name="Red prueba horas-persona",
        city="Santiago",
        center=GeoPoint(lat=-33.418, lon=-70.606),
        links=(
            Link(
                id="L1",
                name="Acceso prueba",
                from_node="N0",
                to_node="N1",
                length_m=100.0,
                lanes=1,
                storage_capacity_veh=10,
                saturation_flow_vph=1800.0,
                free_flow_speed_kmh=36.0,
                allowed_turns=("through",),
                coordinates=(GeoPoint(-33.418, -70.607), GeoPoint(-33.418, -70.606)),
            ),
        ),
        intersections=(
            Intersection(
                id="N1",
                name="Cruce prueba",
                location=GeoPoint(-33.418, -70.606),
                incoming_link_ids=("L1",),
                outgoing_link_ids=(),
            ),
        ),
    )
    plans = (
        SignalPlan(
            id="plan_n1",
            name="Plan prueba",
            intersection_id="N1",
            offset_s=0,
            phases=(
                SignalPhase(
                    id="P1",
                    name="Verde corto",
                    green_s=10,
                    yellow_s=3,
                    all_red_s=2,
                    served_link_ids=("L1",),
                ),
                SignalPhase(
                    id="P2",
                    name="Rojo para L1",
                    green_s=45,
                    yellow_s=0,
                    all_red_s=0,
                    served_link_ids=(),
                ),
            ),
        ),
    )
    return network, plans


def test_person_delay_hours_positive_and_bus_weights_higher_than_auto() -> None:
    network, plans = _build_single_link_network()
    sim = DiscreteQueueTrafficSimulator()

    auto_trips = tuple(
        Trip(
            id=f"auto_{i}",
            depart_s=0,
            origin_link_id="L1",
            path_link_ids=("L1",),
            mode="auto",
            occupancy=1.3,
        )
        for i in range(12)
    )
    bus_trips = tuple(
        Trip(
            id=f"bus_{i}",
            depart_s=0,
            origin_link_id="L1",
            path_link_ids=("L1",),
            mode="bus_red",
            occupancy=32.0,
        )
        for i in range(12)
    )

    auto_res = sim.run(
        scenario_label="auto_only",
        network=network,
        signal_plans=plans,
        demand=DemandSet(
            id="d_auto",
            label="Solo auto",
            horizon_s=180,
            seed=42,
            scale_factor=1.0,
            trips=auto_trips,
        ),
        dt_s=5,
        record_timeline=False,
    )
    bus_res = sim.run(
        scenario_label="bus_only",
        network=network,
        signal_plans=plans,
        demand=DemandSet(
            id="d_bus",
            label="Solo bus",
            horizon_s=180,
            seed=42,
            scale_factor=1.0,
            trips=bus_trips,
        ),
        dt_s=5,
        record_timeline=False,
    )

    assert auto_res.total_person_delay_hours > 0
    assert bus_res.total_person_delay_hours > 0
    assert auto_res.total_delay_veh_min == bus_res.total_delay_veh_min
    ratio = bus_res.total_person_delay_hours / auto_res.total_person_delay_hours
    expected_ratio = 32.0 / 1.3
    assert abs(ratio - expected_ratio) < 0.25


def test_compare_scenarios_computes_delta_person_delay_hours() -> None:
    repo = JsonCaseRepository(get_settings().resolved_cases_dir())
    use_case = CompareScenariosUseCase(
        case_repo=repo,
        simulator=DiscreteQueueTrafficSimulator(),
    )
    results = use_case.execute(case_id="costanera_nueva_tajamar", record_timeline=False)
    assert len(results) >= 1
    for comp in results:
        assert comp.base.total_person_delay_hours > 0
        assert comp.proposal.total_person_delay_hours > 0
        expected_delta = round(
            comp.proposal.total_person_delay_hours - comp.base.total_person_delay_hours,
            2,
        )
        assert comp.delta_person_delay_hours == expected_delta


def test_el_cortijo_case_and_compare_endpoints() -> None:
    client = TestClient(create_app())

    case_resp = client.get("/api/cases/el_cortijo_patagonica")
    assert case_resp.status_code == 200
    assert case_resp.json()["id"] == "el_cortijo_patagonica"

    comp_resp = client.post(
        "/api/simulate/compare",
        json={"case_id": "el_cortijo_patagonica", "record_timeline": False},
    )
    assert comp_resp.status_code == 200
    comparisons = comp_resp.json()["comparisons"]
    assert len(comparisons) >= 1
    first = comparisons[0]
    assert first["base"]["total_person_delay_hours"] > 0
    assert "delta_person_delay_hours" in first
    assert "occupancy_assumption_note" in first["base"]


def test_geospatial_layers_endpoints_and_traversal_protection() -> None:
    client = TestClient(create_app())

    layers_resp = client.get("/api/cases/costanera_nueva_tajamar/layers")
    assert layers_resp.status_code == 200
    body = layers_resp.json()
    names = {item["name"] for item in body["layers"]}
    assert {
        "osm_costanera_ways",
        "osm_costanera_buildings",
        "censo_2024_costanera",
        "croma_red_geometries",
        "croma_stop_pc207",
    }.issubset(names)

    censo_resp = client.get("/api/cases/costanera_nueva_tajamar/layers/censo_2024_costanera")
    assert censo_resp.status_code == 200
    censo_json = censo_resp.json()
    assert censo_json["type"] == "FeatureCollection"

    holanda_layers = client.get("/api/cases/costanera_holanda_hospital/layers")
    assert holanda_layers.status_code == 200
    assert any(
        item["name"] == "rem20_hospital_metropolitano_2021"
        for item in holanda_layers.json()["layers"]
    )

    cortijo_layers = client.get("/api/cases/el_cortijo_patagonica/layers")
    assert cortijo_layers.status_code == 200
    assert [item["name"] for item in cortijo_layers.json()["layers"]] == ["osm_el_cortijo_ways"]

    traversal_resp = client.get("/api/cases/costanera_nueva_tajamar/layers/..%2F..%2Fetc%2Fpasswd")
    assert traversal_resp.status_code in (404, 422)

    unknown_layer_resp = client.get("/api/cases/costanera_nueva_tajamar/layers/../../secret")
    assert unknown_layer_resp.status_code in (404, 422)

    missing_case_resp = client.get("/api/cases/no_existe_caso/layers")
    assert missing_case_resp.status_code == 404
