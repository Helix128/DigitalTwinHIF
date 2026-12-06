"""Zonas bajo demanda: generación de red, caché compartida, Chile, repo compuesto (sin red)."""

from __future__ import annotations

import asyncio
import json
import threading
import time
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from digital_twin.application.areas import (
    BuildAreaRequest,
    BuildAreaUseCase,
    StudyAreaAdvice,
    StudyAreaContext,
    nominal_radius,
)
from digital_twin.domain.errors import (
    DomainValidationError,
    ExternalIntegrationError,
    RateLimitedError,
)
from digital_twin.domain.geometry import point_in_polygon
from digital_twin.infrastructure.areas.heuristic_advisor import HeuristicStudyAreaAdvisor
from digital_twin.infrastructure.areas.overpass_area_source import OverpassAreaSource
from digital_twin.infrastructure.areas.overpass_client import (
    USER_AGENT,
    OverpassClient,
    build_query,
)
from digital_twin.infrastructure.config.settings import Settings
from digital_twin.infrastructure.geodata.chile_boundary import ChileBoundary
from digital_twin.infrastructure.persistence.composite_case_repository import (
    CompositeCaseRepository,
)
from digital_twin.infrastructure.persistence.json_area_store import JsonAreaStore
from digital_twin.infrastructure.persistence.json_case_repository import (
    JsonCaseRepository,
    parse_case,
)
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http.app import create_app

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "overpass_small.json").read_text())
LAT, LON = -20.2133, -70.1522  # Iquique centro


def _client(calls: list | None = None, payload=FIXTURE, status=200) -> OverpassClient:
    def h(req: httpx.Request) -> httpx.Response:
        if calls is not None:
            calls.append(req)
        return httpx.Response(status, json=payload)

    return OverpassClient(client=httpx.Client(transport=httpx.MockTransport(h)))


def _usecase(tmp_path: Path, calls=None, clock=None, **kw) -> BuildAreaUseCase:
    return BuildAreaUseCase(
        store=JsonAreaStore(tmp_path / "areas"),
        source=OverpassAreaSource(_client(calls, **kw)),
        advisor=HeuristicStudyAreaAdvisor(),
        boundary=ChileBoundary(),
        clock=clock or (lambda: datetime.now(timezone.utc)),
    )


def run(coro):
    return asyncio.run(coro)


# --- Chile ---
def test_chile_boundary_points() -> None:
    b = ChileBoundary()
    assert b.contains(LAT, LON) and b.contains(-33.4154, -70.6062)
    assert b.contains(-27.15, -109.43)  # Rapa Nui
    assert b.contains(-53.1625, -70.908)  # Punta Arenas (tolerancia costera)
    assert not b.contains(40.4, -3.7) and not b.contains(-34.6, -58.4)
    assert (ROOT / "backend" / "data" / "chile.geojson").stat().st_size <= 300_000
    sq = [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]], [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]]]
    assert point_in_polygon(3, 3, sq) and not point_in_polygon(1.5, 1.5, sq)


# --- generación y simulación ---
def test_generated_network_is_valid_and_simulable() -> None:
    src = OverpassAreaSource(_client())
    built = src.build(area_id="ztest", lat=LAT, lon=LON, radius_m=500, name=None)
    case = parse_case(built.case_raw)
    assert case.id == "area:ztest" and built.radius_m == 500
    assert 6 <= len(case.network.links) <= 40
    assert built.stats["signals"] == len(case.base_plans) == 2
    assert built.stats["stops"] == 2 and built.stats["links"] == len(case.network.links)
    assert all(l.data_status.value == "supuesto" for l in case.network.links)
    assert all(d.data_status.value == "supuesto" for d in case.demand_profiles)
    assert {d.id for d in case.demand_profiles} == {"dem_low", "dem_mid", "dem_high"}
    for p in case.base_plans:
        assert sum(ph.duration_s for ph in p.phases) == 90
    assert built.layers["vias"]["attribution"] == "© OpenStreetMap contributors (ODbL)"
    assert len(built.layers["semaforos"]["features"]) == 2
    sim = DiscreteQueueTrafficSimulator()
    for d in case.demand_profiles:
        r = sim.run(scenario_label="t", network=case.network, signal_plans=case.base_plans,
                    demand=d, record_timeline=False)
        assert r.requested_trips == len(d.trips) > 0
        assert r.completed_trips + r.pending_trips == r.requested_trips


def test_adaptive_radius_grows_when_few_intersections() -> None:
    # radio muy chico: pocas intersecciones útiles -> agranda y lo explica
    built = OverpassAreaSource(_client()).build(
        area_id="zsmall", lat=LAT, lon=LON, radius_m=70, name="Mini"
    )
    assert built.radius_m > 70 and built.adapted_reason
    assert built.name == "Mini"


def test_not_enough_streets_is_422_message() -> None:
    src = OverpassAreaSource(_client(payload={"elements": []}))
    with pytest.raises(DomainValidationError, match="No encontré calles suficientes"):
        src.build(area_id="zvacia", lat=LAT, lon=LON, radius_m=500, name=None)


def test_overpass_query_and_errors() -> None:
    calls: list[httpx.Request] = []
    OverpassAreaSource(_client(calls)).build(area_id="zq", lat=LAT, lon=LON, radius_m=500, name=None)
    assert calls[0].headers["user-agent"] == USER_AGENT
    q = build_query(LAT, LON, 800)
    for frag in ("traffic_signals", "bus_stop", "amenity", "residential", "around:800"):
        assert frag in q
    with pytest.raises(ExternalIntegrationError):
        OverpassAreaSource(_client(status=504)).build(
            area_id="ze", lat=LAT, lon=LON, radius_m=500, name=None
        )


# --- radios y asesor ---
def test_nominal_radius_rules() -> None:
    assert nominal_radius(None, None, None) == 700
    assert nominal_radius("cruce", "inmediato", None) == 250  # 400*0.6=240 -> clamp 250
    assert nominal_radius("barrio", "amplio", None) == 1920
    assert nominal_radius("barrio", "amplio", 5000) == 2000
    assert nominal_radius("acceso", "recomendado", None) == 700


def test_heuristic_advisor_density_and_poi() -> None:
    adv = HeuristicStudyAreaAdvisor()
    base = run(adv.advise(StudyAreaContext(lat=LAT, lon=LON, tipo="corredor")))
    assert base.radius_m == 900 and base.source == "heuristica" and base.confidence == "baja"
    dense = run(adv.advise(StudyAreaContext(
        lat=LAT, lon=LON, tipo="corredor",
        resumen_osm_preliminar={"densidad_vias_km_km2": 40, "pois_grandes": []})))
    assert dense.radius_m < 900 and dense.confidence == "media"
    poi = {"kind": "mall", "name": "Mall X", "lat": LAT + 0.002, "lon": LON, "dist_m": 220}
    near = run(adv.advise(StudyAreaContext(
        lat=LAT, lon=LON, tipo="acceso",
        resumen_osm_preliminar={"densidad_vias_km_km2": 10, "pois_grandes": [poi]})))
    assert near.radius_m > 700 and near.center_lat > LAT and "Mall X" in near.rationale


# --- caché ---
def test_cache_hit_miss_expired_refresh(tmp_path: Path) -> None:
    calls: list = []
    now = [datetime(2026, 1, 1, tzinfo=timezone.utc)]
    uc = _usecase(tmp_path, calls, clock=lambda: now[0])
    r1 = run(uc.execute(BuildAreaRequest(lat=LAT, lon=LON, tipo="cruce")))
    n1 = len(calls)
    assert not r1.cache_hit and n1 >= 2  # preliminar + descarga final
    assert r1.area.advice["source"] == "heuristica"
    # punto cercano (< radio/2): hit sin red
    r2 = run(uc.execute(BuildAreaRequest(lat=LAT + 0.0005, lon=LON, tipo="cruce")))
    assert r2.cache_hit and r2.area.id == r1.area.id and len(calls) == n1
    # lejos: miss
    r3 = run(uc.execute(BuildAreaRequest(lat=LAT + 0.0035, lon=LON, tipo="cruce")))
    assert not r3.cache_hit and r3.area.id != r1.area.id
    # vencida (TTL 30 días): se reconstruye en el mismo id
    now[0] += timedelta(days=31)
    n2 = len(calls)
    r4 = run(uc.execute(BuildAreaRequest(lat=LAT, lon=LON, tipo="cruce")))
    assert not r4.cache_hit and r4.area.id == r1.area.id and len(calls) > n2
    assert r4.area.expires_at > r1.area.expires_at
    # refresh fuerza descarga, mismo id
    n3 = len(calls)
    r5 = run(uc.refresh(r1.area.id))
    assert not r5.cache_hit and r5.area.id == r1.area.id and len(calls) > n3
    # un pedido de radio mucho mayor que la zona existente no reutiliza
    r6 = run(uc.execute(BuildAreaRequest(lat=LAT, lon=LON, radius_m=2000)))
    assert not r6.cache_hit


def test_outside_chile_rejected(tmp_path: Path) -> None:
    uc = _usecase(tmp_path)
    with pytest.raises(DomainValidationError, match="Solo se pueden preparar zonas dentro de Chile"):
        run(uc.execute(BuildAreaRequest(lat=40.4, lon=-3.7)))


def test_concurrent_build_is_rate_limited(tmp_path: Path) -> None:
    uc = _usecase(tmp_path)
    assert uc._lock.acquire(blocking=False)
    try:
        with pytest.raises(RateLimitedError) as ei:
            run(uc.execute(BuildAreaRequest(lat=LAT, lon=LON)))
        assert ei.value.retry_after_s >= 1
    finally:
        uc._lock.release()


def test_custom_advisor_is_used_and_clamped(tmp_path: Path) -> None:
    class Fake:
        async def advise(self, ctx: StudyAreaContext) -> StudyAreaAdvice:
            assert ctx.descripcion_proyecto == "mall"
            return StudyAreaAdvice(99999, ctx.lat + 5, ctx.lon, "x", "inkling", "alta")

    uc = _usecase(tmp_path)
    uc._advisor = Fake()
    r = run(uc.execute(BuildAreaRequest(lat=LAT, lon=LON, descripcion_proyecto="mall")))
    assert r.area.advice["source"] == "inkling"
    assert r.area.radius_m <= 2000
    assert abs(r.area.lat - LAT) < 0.01  # centro desplazado >600 m se ignora


# --- repo compuesto + HTTP ---
@pytest.fixture
def api(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    s = Settings(areas_dir=str(tmp_path / "areas"), projects_dir=str(tmp_path / "pr"), osm_index_path="")
    monkeypatch.setattr(deps, "get_settings", lambda: s)
    monkeypatch.setattr(
        deps, "OverpassClient", lambda url="": _client()
    )
    deps.get_build_area_use_case.cache_clear()
    yield TestClient(create_app())
    deps.get_build_area_use_case.cache_clear()


def test_composite_repository_keeps_original_cases(tmp_path: Path) -> None:
    uc = _usecase(tmp_path)
    res = run(uc.execute(BuildAreaRequest(lat=LAT, lon=LON)))
    plain = JsonCaseRepository(ROOT / "cases")
    comp = CompositeCaseRepository(plain, JsonAreaStore(tmp_path / "areas"))
    assert comp.list_case_ids()[: len(plain.list_case_ids())] == plain.list_case_ids()
    assert f"area:{res.area.id}" in comp.list_case_ids()
    for cid in plain.list_case_ids():
        assert asdict(comp.get_case(cid)) == asdict(plain.get_case(cid))
    assert comp.get_case(f"area:{res.area.id}").id == f"area:{res.area.id}"
    from digital_twin.domain.errors import CaseNotFoundError

    with pytest.raises(CaseNotFoundError):
        comp.get_case("area:nope")


def test_http_flow(api: TestClient) -> None:
    assert api.get("/api/geo/chile").json()["features"]
    r = api.post("/api/areas/build", json={"lat": LAT, "lon": LON, "tipo": "cruce", "tamano": "inmediato"})
    assert r.status_code == 200, r.text
    body = r.json()
    area = body["area"]
    assert body["cache_hit"] is False and area["stale"] is False
    assert set(area) >= {"id", "case_id", "name", "center", "radius_m", "tipo", "tamano",
                         "adapted_reason", "advice", "bbox", "fetched_at", "expires_at",
                         "source", "stats"}
    assert set(area["advice"]) == {"radius_m", "center", "rationale", "source", "confidence"}
    assert set(area["stats"]) == {"links", "intersections", "signals", "stops"}
    cid = area["case_id"]
    assert api.post("/api/areas/build", json={"lat": LAT, "lon": LON, "tipo": "cruce", "tamano": "inmediato"}).json()["cache_hit"] is True
    assert [a["id"] for a in api.get("/api/areas").json()["areas"]] == [area["id"]]
    detail = api.get(f"/api/areas/{area['id']}").json()
    assert set(detail["layers"]) == {"vias", "semaforos", "paraderos", "equipamientos"}
    assert api.get("/api/areas/nope").status_code == 404
    assert api.post(f"/api/areas/{area['id']}/refresh").json()["cache_hit"] is False
    # casos / capas / comparación
    assert cid in api.get("/api/cases").json()["case_ids"]
    assert api.get(f"/api/cases/{cid}").status_code == 200
    assert api.get(f"/api/cases/{cid}/layers/vias").json()["type"] == "FeatureCollection"
    cmp = api.post("/api/simulate/compare", json={"case_id": cid, "demand_id": "dem_mid"})
    assert cmp.status_code == 200, cmp.text
    # coverage incluye la zona vigente
    props = [f["properties"] for f in api.get("/api/coverage").json()["features"]]
    assert any(p["project_id"] == cid and p["nivel"] == "zona_preparada" for p in props)
    # nearest-base elige la zona; proyecto desde area_id
    nb = api.get("/api/projects/nearest-base", params={"lat": LAT, "lon": LON}).json()
    assert nb["base_case_id"] == cid
    pr = api.post("/api/projects", json={"area_id": area["id"], "name": "Iquique", "mode": "planificar"})
    assert pr.status_code == 201, pr.text
    assert pr.json()["base_case_id"] == cid and pr.json()["mode"] == "planificar"
    assert api.get("/api/projects").json()["projects"]  # zonas no ensucian el listado
    assert all(not p["id"].startswith("area:") for p in api.get("/api/projects").json()["projects"])


def test_http_errors(api: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    r = api.post("/api/areas/build", json={"lat": 40.4, "lon": -3.7})
    assert r.status_code == 422 and "dentro de Chile" in r.json()["detail"]
    assert api.post("/api/areas/build", json={"lat": LAT, "lon": LON, "radius_m": 100}).status_code == 422
    assert api.get("/api/geocode", params={"q": "x"}).status_code == 422
    uc = deps.get_build_area_use_case()
    uc._lock.acquire()
    try:
        r = api.post("/api/areas/build", json={"lat": LAT, "lon": LON})
        assert r.status_code == 429 and int(r.headers["Retry-After"]) >= 1
    finally:
        uc._lock.release()
    monkeypatch.setattr(deps, "OverpassClient", lambda url="": _client(status=504))
    deps.get_build_area_use_case.cache_clear()
    r = api.post("/api/areas/build", json={"lat": -33.0, "lon": -71.0, "radius_m": 500})
    assert r.status_code == 502
    monkeypatch.setattr(deps, "OverpassClient", lambda url="": _client(payload={"elements": []}))
    deps.get_build_area_use_case.cache_clear()
    r = api.post("/api/areas/build", json={"lat": -33.0, "lon": -71.0, "radius_m": 500})
    assert r.status_code == 422 and "radio mayor" in r.json()["detail"]


def test_refresh_unknown_area_is_404(api: TestClient) -> None:
    assert api.post("/api/areas/zzz_no_existe/refresh").status_code == 404


def test_case_id_cannot_escape_cases_dir(api: TestClient) -> None:
    r = api.post("/api/simulate/compare", json={"case_id": "../backend/pyproject"})
    assert r.status_code in (404, 422)
