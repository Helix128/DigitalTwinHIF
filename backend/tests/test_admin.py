"""API de administración: token, lecturas, purgas acotadas, cuotas y reconstrucción OSM."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from digital_twin.domain.project import Project
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache
from digital_twin.infrastructure.config.settings import REPO_ROOT, Settings
from digital_twin.infrastructure.persistence.json_project_repository import JsonProjectRepository
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http.app import create_app

TOKEN = "s3cret-token"
H = {"X-Admin-Token": TOKEN}
GETS = ["check", "overview", "osm", "data", "quotas", "technical", "memory", "storage"]


def _settings(tmp: Path, token: str = TOKEN) -> Settings:
    return Settings(
        admin_token=token,
        areas_dir=str(tmp / "areas"),
        projects_dir=str(tmp / "projects"),
        croma_cache_dir=str(tmp / "cases" / "cache"),  # solo lectura: jamás se purga
        croma_agent_cache_dir=str(tmp / "croma"),
        evidence_packs_dir=str(tmp / "packs"),
        doc_cache_dir=str(tmp / "docs"),
        osm_index_path="",
        osm_extract_path=str(tmp / "osm" / "chile-latest.osm.pbf"),
    )


def _area(areas: Path, aid: str, expires: datetime) -> None:
    areas.mkdir(parents=True, exist_ok=True)
    fetched = expires - timedelta(days=30)
    meta = {
        "id": aid, "name": f"Zona {aid}", "lat": -33.4, "lon": -70.6, "radius_m": 500.0,
        "bbox": [-70.61, -33.41, -70.59, -33.39], "fetched_at": fetched.isoformat(),
        "expires_at": expires.isoformat(), "stats": {"vias": 3},
    }
    (areas / f"{aid}.meta.json").write_text(json.dumps(meta))
    (areas / f"{aid}.json").write_text(json.dumps({"case": {}, "layers": {}}))


@pytest.fixture
def env(tmp_path, monkeypatch):
    s = _settings(tmp_path)
    monkeypatch.setattr(deps, "get_settings", lambda: s)
    now = datetime.now(timezone.utc)
    _area(tmp_path / "areas", "zvieja0001", now - timedelta(days=1))
    _area(tmp_path / "areas", "znueva0001", now + timedelta(days=20))
    # caché Croma del agente + contadores
    cache = FileCromaCache(tmp_path / "croma")
    cache.put("/cl/leychile/norms-search/v1", {"query": "a"}, {"r": 1})
    cache.try_reserve("/cl/leychile/norms-search/v1", None, 90)
    # caché de casos (solo lectura) con un archivo centinela
    sentinel = tmp_path / "cases" / "cache" / "keep.json"
    sentinel.parent.mkdir(parents=True)
    sentinel.write_text("{}")
    # evidencia
    (tmp_path / "packs").mkdir()
    (tmp_path / "packs" / "pack-0123456789ab.json").write_text(json.dumps(
        {"id": "pack-0123456789ab", "created_at": "2026-12-01T00:00:00+00:00", "project_id": None, "case_id": None}))
    # proyecto de usuario
    JsonProjectRepository(s.resolved_cases_dir(), s.resolved_projects_dir()).save(Project(
        id="p-0123456789ab", name="Mi proyecto", kind="user", base_case_id="costanera_nueva_tajamar",
        created_at="2026-12-01T00:00:00+00:00", updated_at="2026-12-02T00:00:00+00:00"))
    return TestClient(create_app()), tmp_path, sentinel


def test_disabled_without_token(tmp_path, monkeypatch):
    s = _settings(tmp_path, token="")
    monkeypatch.setattr(deps, "get_settings", lambda: s)
    c = TestClient(create_app())
    r = c.get("/api/admin/check", headers=H)
    assert r.status_code == 503
    assert r.json()["detail"] == "Administración deshabilitada: define ADMIN_TOKEN en .env"


def test_wrong_or_missing_token_401(env):
    c, *_ = env
    assert c.get("/api/admin/check").status_code == 401
    assert c.get("/api/admin/check", headers={"X-Admin-Token": "nope"}).status_code == 401
    assert c.delete("/api/admin/data/croma", headers={"X-Admin-Token": "nope"}).status_code == 401
    assert c.post("/api/admin/osm/rebuild").status_code == 401


@pytest.mark.parametrize("path", GETS)
def test_every_get_ok(env, path):
    c, *_ = env
    r = c.get(f"/api/admin/{path}", headers=H)
    assert r.status_code == 200, r.text
    assert TOKEN not in r.text


def test_contract_shapes(env):
    c, tmp, _ = env
    ov = c.get("/api/admin/overview", headers=H).json()
    assert ov["kpis"]["proyectos"] == 1 and ov["kpis"]["demos"] >= 2 and ov["kpis"]["zonas"] == 2
    assert ov["kpis"]["paquetes_evidencia"] == 1 and ov["kpis"]["llamadas_croma_24h"] == 1
    assert ov["osm"] == {"disponible": False, "fecha_datos": None} and ov["storage_total_bytes"] > 0
    d = c.get("/api/admin/data", headers=H).json()
    assert {z["id"]: z["vencida"] for z in d["zonas"]} == {"zvieja0001": True, "znueva0001": False}
    assert d["croma"][0]["endpoint"] == "/cl/leychile/norms-search/v1" and d["croma"][0]["entradas"] == 1
    assert d["evidencia"][0]["id"] == "pack-0123456789ab"
    q = c.get("/api/admin/quotas", headers=H).json()
    assert q["ia"]["por_minuto"] == 40
    rows = {r["endpoint"]: r for r in q["croma"]}
    assert rows["/cl/leychile/norms-search/v1"]["dia"] == 1 and rows["/cl/leychile/norms-search/v1"]["tope_hora"] is None
    # plan pagado por defecto: sin tope por hora, tope de seguridad diario
    assert rows["/global/web-search/v1"]["tope_hora"] is None and rows["/global/web-search/v1"]["tope_dia"] == 300
    assert q["croma_plan"] == "pagado" and q["creditos"] is None
    t = c.get("/api/admin/technical", headers=H).json()
    assert t["plantillas"] and {"id", "nombre", "supuestos"} <= set(t["casos"][0])
    assert t["casos"][0]["supuestos"] and t["config"]["croma_ttl_dias"] == 7
    assert not any("key" in k or "token" in k for k in t["config"])
    m = c.get("/api/admin/memory", headers=H).json()["proyectos"]
    assert m[0]["id"] == "p-0123456789ab" and m[0]["tipo"] and m[0]["bytes"] > 0 and m[0]["corridas"] == 0
    st = c.get("/api/admin/storage", headers=H).json()
    assert st["disco"]["total"] > 0 and {"nombre", "ruta", "bytes", "archivos"} <= set(st["carpetas"][0])


def test_purge_croma_stays_inside_and_keeps_counters(env):
    c, tmp, sentinel = env
    r = c.delete("/api/admin/data/croma", headers=H)
    assert r.status_code == 200 and r.json()["borrados"] == 1
    assert not list((tmp / "croma").glob("cl_*/*.json"))
    assert (tmp / "croma" / "_counters" / "usage.json").is_file()
    assert sentinel.is_file()  # cases/cache intacto
    assert (tmp / "projects" / "p-0123456789ab.json").is_file()
    assert c.get("/api/admin/quotas", headers=H).json()["croma"]  # contadores siguen


def test_purge_symlink_outside_is_skipped(env):
    c, tmp, sentinel = env
    link = tmp / "croma" / "cl_leychile_norms_search_v1" / "evil.json"
    link.symlink_to(sentinel)
    c.delete("/api/admin/data/croma", headers=H)
    assert sentinel.is_file()


def test_purge_zonas_and_evidencia(env):
    c, tmp, _ = env
    assert c.delete("/api/admin/data/zonas_vencidas", headers=H).json()["borrados"] == 1
    assert not (tmp / "areas" / "zvieja0001.json").exists() and (tmp / "areas" / "znueva0001.json").exists()
    assert c.delete("/api/admin/data/zonas", headers=H).json()["borrados"] == 1
    assert c.delete("/api/admin/data/evidencia", headers=H).json()["borrados"] == 1
    assert (tmp / "projects" / "p-0123456789ab.json").is_file()
    assert c.delete("/api/admin/data/proyectos", headers=H).status_code == 404


def test_rebuild_400_when_extract_missing(env):
    c, *_ = env
    r = c.post("/api/admin/osm/rebuild", headers=H)
    assert r.status_code == 400
    assert c.get("/api/admin/osm", headers=H).json()["reconstruccion"]["estado"] in ("inactivo", "ok", "error")


def test_rebuild_400_when_index_path_empty_or_no_osmium(env, monkeypatch):
    c, tmp, _ = env
    (tmp / "osm").mkdir()
    (tmp / "osm" / "chile-latest.osm.pbf").write_bytes(b"x")
    r = c.post("/api/admin/osm/rebuild", headers=H)
    assert r.status_code == 400  # osm_index_path vacío


def test_rebuild_runs_in_subprocess_and_409(tmp_path, monkeypatch):
    import sys
    from digital_twin.infrastructure.admin import inspector as insp

    s = _settings(tmp_path)
    s = s.model_copy(update={"osm_index_path": str(tmp_path / "osm" / "chile.sqlite")})
    monkeypatch.setattr(deps, "get_settings", lambda: s)
    (tmp_path / "osm").mkdir()
    (tmp_path / "osm" / "chile-latest.osm.pbf").write_bytes(b"x")
    monkeypatch.setattr(insp.importlib.util, "find_spec", lambda name: object())
    monkeypatch.setattr(insp, "REBUILD", insp.OsmRebuildManager())
    mgr = insp.REBUILD
    real_popen = insp.subprocess.Popen
    monkeypatch.setattr(insp.subprocess, "Popen", lambda cmd, **kw: real_popen(
        [sys.executable, "-c", "import time; time.sleep(1.5); print('listo')"], **{k: v for k, v in kw.items() if k != "cwd"}))
    c = TestClient(create_app())
    r = c.post("/api/admin/osm/rebuild", headers=H)
    assert r.status_code == 202 and r.json() == {"estado": "en_curso"}
    assert c.post("/api/admin/osm/rebuild", headers=H).status_code == 409
    assert c.get("/api/admin/osm", headers=H).json()["reconstruccion"]["estado"] == "en_curso"
    mgr._proc.wait(timeout=10)
    rec = c.get("/api/admin/osm", headers=H).json()["reconstruccion"]
    assert rec["estado"] == "ok" and rec["mensaje"] == "listo" and rec["fin"]


def test_local_osm_meta_cache_invalidates_on_mtime(tmp_path):
    import os
    import sqlite3
    from digital_twin.infrastructure.areas.local_osm_index import LocalOsmIndex

    p = tmp_path / "i.sqlite"

    def make(ts: str) -> None:
        db = sqlite3.connect(p)
        db.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)")
        db.execute("INSERT OR REPLACE INTO meta VALUES ('data_timestamp', ?)", (ts,))
        db.commit()
        db.close()

    make("2026-01-01")
    idx = LocalOsmIndex(p)
    assert idx.meta()["data_timestamp"] == "2026-01-01"
    make("2026-02-02")
    os.utime(p, ns=(1, 2_000_000_000_000_000_000))
    assert idx.meta()["data_timestamp"] == "2026-02-02"
