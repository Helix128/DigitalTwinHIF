"""E2E HTTP completo para proyecto nuevo desde cero (sin red).

Verifica el flujo completo:
1. Construir zona OSM (con y sin nodos ``highway=traffic_signals``).
2. Crear proyecto con documentos adjuntos y verificar persistencia.
3. Consultar ``GET /api/projects/{project_id}/assumptions`` (catálogo editable).
4. Aplicar overrides manuales (demanda, pistas, verde) vía ``POST /api/ai/calibrate/apply``.
5. Verificar ``GET /api/projects/{project_id}/effective-case``.
6. Comparar escenarios (``POST /api/simulate/compare``): conservación exacta,
   huella de demanda idéntica y ``delta_delay_veh_min != 0``.
7. Optimizar plan semafórico (``POST /api/simulate/optimize``).
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from digital_twin.infrastructure.areas.osm_network_builder import generate
from digital_twin.infrastructure.areas.overpass_client import OverpassClient
from digital_twin.infrastructure.config.settings import Settings
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http.app import create_app

FIXTURE_PATH = Path(__file__).parent / "fixtures" / "overpass_small.json"
FIXTURE_WITH_SIGNALS = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
FIXTURE_NO_SIGNALS = {
    "elements": [
        e
        for e in FIXTURE_WITH_SIGNALS["elements"]
        if not (e.get("type") == "node" and (e.get("tags") or {}).get("highway") == "traffic_signals")
    ]
}
LAT, LON = -20.2133, -70.1522  # Iquique centro (dentro de Chile)


def _mock_overpass(payload: dict[str, Any]) -> OverpassClient:
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    return OverpassClient(client=httpx.Client(transport=httpx.MockTransport(handler)))


def _make_client(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    payload: dict[str, Any],
) -> TestClient:
    settings = Settings(
        areas_dir=str(tmp_path / "areas"),
        projects_dir=str(tmp_path / "projects"),
        osm_index_path="",
    )
    monkeypatch.setattr(deps, "get_settings", lambda: settings)
    monkeypatch.setattr(deps, "OverpassClient", lambda url="": _mock_overpass(payload))
    deps.get_build_area_use_case.cache_clear()
    return TestClient(create_app())


def _assert_trip_conservation(run_dict: dict[str, Any]) -> None:
    pending = run_dict["pending_in_network"] + run_dict["pending_external"]
    assert run_dict["completed_trips"] + pending == run_dict["requested_trips"]
    assert run_dict["requested_trips"] > 0


@pytest.mark.parametrize(
    ("fixture_payload", "expect_fallback_gap"),
    [
        (FIXTURE_NO_SIGNALS, True),
        (FIXTURE_WITH_SIGNALS, False),
    ],
    ids=["osm_sin_semaforos", "osm_con_semaforos"],
)
def test_new_project_from_scratch_e2e(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    fixture_payload: dict[str, Any],
    expect_fallback_gap: bool,
) -> None:
    client = _make_client(tmp_path, monkeypatch, fixture_payload)
    try:
        # 1. Construir área OSM (sin red)
        r_area = client.post(
            "/api/areas/build",
            json={"lat": LAT, "lon": LON, "tipo": "cruce", "tamano": "inmediato"},
        )
        assert r_area.status_code == 200, r_area.text
        area = r_area.json()["area"]
        area_id = area["id"]
        case_id = area["case_id"]
        assert case_id == f"area:{area_id}"

        # Verificar semáforo plantilla y default_proposal no vacía
        r_case = client.get(f"/api/cases/{case_id}")
        assert r_case.status_code == 200, r_case.text
        raw_case = r_case.json()
        assert len(raw_case["base_plans"]) >= 1
        assert all(p["data_status"] == "supuesto" for p in raw_case["base_plans"])
        assert len(raw_case["default_proposal"]["signal_overrides"]) >= 2
        if expect_fallback_gap:
            assert any(
                "supuesto" in g.lower() and "semáforo" in g.lower()
                for g in raw_case["data_gaps"]
            )

        # 2. Crear proyecto nuevo con documentos adjuntos
        docs_payload = [
            {
                "title": "EISTU Acceso Norte (borrador)",
                "url": "https://seia.sea.gob.cl/documentos/eistu-demo.pdf",
                "source": "seia",
                "fetched_at": "2026-12-06T00:00:00+00:00",
                "status": "publicado",
            }
        ]
        r_proj = client.post(
            "/api/projects",
            json={
                "area_id": area_id,
                "name": "Proyecto E2E Iquique",
                "mode": "planificar",
                "location": {
                    "lat": LAT,
                    "lon": LON,
                    "address": "Avenida Test con Calle Norte",
                    "comuna": "Iquique",
                },
                "documents": docs_payload,
            },
        )
        assert r_proj.status_code == 201, r_proj.text
        proj = r_proj.json()
        project_id = proj["id"]
        assert proj["base_case_id"] == case_id
        assert len(proj["documents"]) == 1
        assert proj["documents"][0]["title"] == docs_payload[0]["title"]

        # Confirmar persistencia en disco vía GET /api/projects/{project_id}
        r_proj_get = client.get(f"/api/projects/{project_id}")
        assert r_proj_get.status_code == 200, r_proj_get.text
        assert r_proj_get.json()["documents"] == proj["documents"]

        # 3. Obtener catálogo editable de parámetros (sin IA)
        r_assump = client.get(f"/api/projects/{project_id}/assumptions")
        assert r_assump.status_code == 200, r_assump.text
        assump_body = r_assump.json()
        assert assump_body["project_id"] == project_id
        assert assump_body["case_id"] == case_id
        specs = {item["parametro"]: item for item in assump_body["assumptions"]}
        assert specs
        for item in assump_body["assumptions"]:
            assert {"parametro", "valor_actual", "unidad", "limites", "etiqueta", "entero"} <= set(item)

        demand_key = next(k for k in specs if k.startswith("demand.dem_mid.flows["))
        lanes_key = next(k for k in specs if k.endswith(".lanes"))
        green_keys = [k for k in specs if k.endswith(".green_s")]
        assert len(green_keys) >= 2
        green_a_key, green_b_key = green_keys[0], green_keys[1]

        # Elegir valores manuales válidos dentro de límites
        demand_spec = specs[demand_key]
        new_demand_vph = round(min(demand_spec["limites"][1], max(demand_spec["valor_actual"] + 80.0, 200.0)), 1)

        lanes_spec = specs[lanes_key]
        old_lanes = int(lanes_spec["valor_actual"])
        new_lanes = old_lanes + 1 if old_lanes < int(lanes_spec["limites"][1]) else old_lanes - 1

        old_ga = int(specs[green_a_key]["valor_actual"])
        old_gb = int(specs[green_b_key]["valor_actual"])
        # Ajustar verde manteniendo ciclo en rango [40, 180]
        new_ga = old_ga + 2 if old_gb - 2 >= 15 else old_ga - 2
        new_gb = old_gb - (new_ga - old_ga)

        link_id = lanes_key.split(".")[1]
        orig_link = next(lk for lk in raw_case["network"]["links"] if lk["id"] == link_id)

        # 4. Aplicar overrides manuales (demanda, pistas, verde)
        r_apply = client.post(
            "/api/ai/calibrate/apply",
            json={
                "project_id": project_id,
                "confirmed_by_human": True,
                "aceptadas": [
                    {
                        "parametro": demand_key,
                        "valor": new_demand_vph,
                        "razonamiento": "Ajuste manual de demanda en punta.",
                        "source": "manual",
                    },
                    {
                        "parametro": lanes_key,
                        "valor": new_lanes,
                        "razonamiento": "Ajuste manual de pistas observadas en terreno.",
                        "source": "manual",
                    },
                    {
                        "parametro": green_a_key,
                        "valor": new_ga,
                        "razonamiento": "Ajuste manual de fase principal.",
                        "source": "manual",
                    },
                    {
                        "parametro": green_b_key,
                        "valor": new_gb,
                        "razonamiento": "Ajuste manual complementario de fase transversal.",
                        "source": "manual",
                    },
                ],
            },
        )
        assert r_apply.status_code == 200, r_apply.text
        apply_body = r_apply.json()
        assert apply_body["rechazadas"] == []
        assert set(apply_body["aplicadas"]) == {demand_key, lanes_key, green_a_key, green_b_key}

        # 5. Verificar effective-case y catálogo actualizado
        r_eff = client.get(f"/api/projects/{project_id}/effective-case")
        assert r_eff.status_code == 200, r_eff.text
        eff_case = r_eff.json()
        eff_link = next(lk for lk in eff_case["network"]["links"] if lk["id"] == link_id)
        assert eff_link["lanes"] == new_lanes
        assert eff_link["saturation_flow_vph"] == pytest.approx(
            round(orig_link["saturation_flow_vph"] * (new_lanes / orig_link["lanes"]), 1)
        )
        assert eff_link["storage_capacity_veh"] == max(
            1, round(orig_link["storage_capacity_veh"] * (new_lanes / orig_link["lanes"]))
        )

        r_assump2 = client.get(f"/api/projects/{project_id}/assumptions")
        assert r_assump2.status_code == 200
        specs2 = {item["parametro"]: item for item in r_assump2.json()["assumptions"]}
        assert specs2[lanes_key]["valor_actual"] == float(new_lanes)
        assert specs2[green_a_key]["valor_actual"] == float(new_ga)
        assert specs2[green_b_key]["valor_actual"] == float(new_gb)

        # 6. Comparar escenarios Base vs Propuesta con el caso efectivo del proyecto
        r_cmp = client.post(
            "/api/simulate/compare",
            json={"case_id": case_id, "project_id": project_id, "demand_id": "dem_mid"},
        )
        assert r_cmp.status_code == 200, r_cmp.text
        comparisons = r_cmp.json()["comparisons"]
        assert len(comparisons) == 1
        cmp = comparisons[0]
        _assert_trip_conservation(cmp["base"])
        _assert_trip_conservation(cmp["proposal"])
        assert cmp["base"]["requested_trips"] == cmp["proposal"]["requested_trips"]
        assert cmp["base"]["demand_fingerprint"] == cmp["proposal"]["demand_fingerprint"]
        assert cmp["delta_delay_veh_min"] != 0.0

        # 7. Optimizar plan semafórico sobre el caso efectivo del proyecto
        r_opt = client.post(
            "/api/simulate/optimize",
            json={
                "case_id": case_id,
                "project_id": project_id,
                "demand_id": "dem_mid",
                "max_evaluations": 25,
            },
        )
        assert r_opt.status_code == 200, r_opt.text
        opt = r_opt.json()
        assert opt["iterations_evaluated"] > 0
        assert opt["best_proposal"]["id"]
        _assert_trip_conservation(opt["comparison"]["base"])
        _assert_trip_conservation(opt["comparison"]["proposal"])
        assert (
            opt["comparison"]["base"]["demand_fingerprint"]
            == opt["comparison"]["proposal"]["demand_fingerprint"]
        )
    finally:
        deps.get_build_area_use_case.cache_clear()


def test_lanes_override_bounds_and_assumptions_404(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client = _make_client(tmp_path, monkeypatch, FIXTURE_WITH_SIGNALS)
    try:
        assert client.get("/api/projects/p-000000000000/assumptions").status_code == 404

        r_area = client.post(
            "/api/areas/build",
            json={"lat": LAT, "lon": LON, "tipo": "cruce", "tamano": "inmediato"},
        )
        assert r_area.status_code == 200
        area_id = r_area.json()["area"]["id"]
        proj_id = client.post(
            "/api/projects",
            json={"area_id": area_id, "name": "Bounds test"},
        ).json()["id"]

        assumptions = client.get(f"/api/projects/{proj_id}/assumptions").json()["assumptions"]
        lanes_key = next(a["parametro"] for a in assumptions if a["parametro"].endswith(".lanes"))

        # Fuera de rango seguro [1, 6]
        for bad_val in (0, 7):
            r_bad = client.post(
                "/api/ai/calibrate/apply",
                json={
                    "project_id": proj_id,
                    "confirmed_by_human": True,
                    "aceptadas": [{"parametro": lanes_key, "valor": bad_val, "source": "manual"}],
                },
            )
            assert r_bad.status_code == 422
    finally:
        deps.get_build_area_use_case.cache_clear()


def test_osm_default_proposal_active_when_transversal_green_at_minimum() -> None:
    """Incluso con eje principal muy ancho (green_b <= 30 s), default_proposal tiene overrides válidos."""
    skewed = copy.deepcopy(FIXTURE_NO_SIGNALS)
    for el in skewed["elements"]:
        if el.get("type") == "way" and (el.get("tags") or {}).get("highway") == "primary":
            el["tags"]["lanes"] = "8"  # 4 pistas por sentido vs 1 pista transversal -> green_a=55, green_b=25

    built = generate(
        skewed["elements"],
        area_id="skewed",
        name="Zona asimétrica",
        lat=LAT,
        lon=LON,
        radius_m=500,
        fetched_at="2026-12-06T00:00:00+00:00",
    )
    case_raw = built["case_raw"]
    assert len(case_raw["base_plans"]) == 1
    pa, pb = case_raw["base_plans"][0]["phases"]
    assert pb["green_s"] <= 30
    overrides = case_raw["default_proposal"]["signal_overrides"]
    assert len(overrides) == 2
    assert sum(o["green_s"] for o in overrides) == pa["green_s"] + pb["green_s"]
    assert all(15 <= o["green_s"] <= 180 for o in overrides)
