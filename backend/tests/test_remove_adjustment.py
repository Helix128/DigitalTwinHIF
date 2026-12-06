"""Quitar un ajuste (supuesto) aplicado: vuelve al valor base y la re-simulación conserva el balance de viajes."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from digital_twin.domain.errors import AssumptionOverrideNotFoundError
from digital_twin.infrastructure.persistence.json_project_repository import JsonProjectRepository
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http import routes_projects
from digital_twin.interfaces.http.app import create_app

CASES = Path(__file__).resolve().parents[2] / "cases"
CASE = "costanera_nueva_tajamar"
GREEN = "signal_plans.plan_base_tajamar.phases.ph_ab_main.green_s"
FLOW = "demand.dem_mid.flows[lk_ab_west_in:auto]"


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    repo = JsonProjectRepository(CASES, tmp_path / "pr")
    monkeypatch.setattr(deps, "get_project_repository", lambda: repo)
    monkeypatch.setattr(routes_projects, "get_project_repository", lambda: repo)
    return TestClient(create_app())


def _apply(client: TestClient) -> str:
    r = client.post("/api/ai/calibrate/apply", json={
        "case_id": CASE, "confirmed_by_human": True,
        "aceptadas": [{"parametro": FLOW, "valor_sugerido": 800}, {"parametro": GREEN, "valor_sugerido": 46}]})
    assert r.status_code == 200, r.text
    return r.json()["project"]["id"]


def _compare(client: TestClient, pid: str) -> dict:
    r = client.post("/api/simulate/compare", json={
        "case_id": CASE, "project_id": pid, "demand_id": "dem_mid", "record_timeline": False})
    assert r.status_code == 200, r.text
    return r.json()["comparisons"][0]


def test_remove_override_restores_base_demand_and_balances_trips(client: TestClient) -> None:
    pid = _apply(client)
    adjusted = _compare(client, pid)
    r = client.delete(f"/api/projects/{pid}/assumption-overrides/{quote(FLOW, safe='')}")
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["removed"] == FLOW
    assert [o["parametro"] for o in out["project"]["assumption_overrides"]] == [GREEN]  # el otro ajuste sigue
    # persistido
    assert [o["parametro"] for o in client.get(f"/api/projects/{pid}").json()["assumption_overrides"]] == [GREEN]
    restored = _compare(client, pid)
    base = client.post("/api/simulate/compare", json={
        "case_id": CASE, "demand_id": "dem_mid", "record_timeline": False}).json()["comparisons"][0]
    assert restored["base"]["requested_trips"] == base["base"]["requested_trips"]
    assert restored["base"]["requested_trips"] > adjusted["base"]["requested_trips"]
    for s in (restored["base"], restored["proposal"]):
        assert s["completed_trips"] + s["pending_in_network"] + s["pending_external"] == s["requested_trips"]
    assert restored["base"]["demand_fingerprint"] == restored["proposal"]["demand_fingerprint"]


def test_remove_unknown_override_is_404_and_demo_is_read_only(client: TestClient) -> None:
    pid = _apply(client)
    r = client.delete(f"/api/projects/{pid}/assumption-overrides/occupancy.auto")
    assert r.status_code == 404 and "no está aplicado" in r.json()["detail"]
    assert client.delete(f"/api/projects/nope/assumption-overrides/{GREEN}").status_code == 404
    demo = client.delete(f"/api/projects/demo:{CASE}/assumption-overrides/{GREEN}")
    assert demo.status_code == 403


def test_domain_removal_is_pure(client: TestClient) -> None:
    pid = _apply(client)
    repo = deps.get_project_repository()
    p = repo.get(pid)
    q = p.without_assumption_override(GREEN, "2026-12-06T00:00:00+00:00")
    assert len(p.assumption_overrides) == 2 and len(q.assumption_overrides) == 1
    with pytest.raises(AssumptionOverrideNotFoundError):
        q.without_assumption_override(GREEN, "x")
