"""Sugerencias, plan-draft, ubicación/modo de proyectos y nearest-base. Sin red."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from digital_twin.application.ai_assist import (
    PlanDraftUseCase,
    SuggestionCache,
    SuggestUseCase,
    graph_suggestions,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.persistence.json_project_repository import JsonProjectRepository
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http import routes_documents as rd
from digital_twin.interfaces.http import routes_projects
from digital_twin.interfaces.http.app import create_app

CASES = Path(__file__).resolve().parents[2] / "cases"
CASE = "costanera_nueva_tajamar"


class FakeText:
    model_name = "inkling-fake"

    def __init__(self, out: Any = None, exc: Exception | None = None, delay: float = 0) -> None:
        self.out, self.exc, self.delay, self.calls = out, exc, delay, 0

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        self.calls += 1
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.exc:
            raise self.exc
        return self.out


def _repo() -> JsonCaseRepository:
    return JsonCaseRepository(CASES)


def _run(m: FakeText, last_run: dict | None = None, timeout: float = 8.0, cache: SuggestionCache | None = None):
    return asyncio.run(SuggestUseCase(_repo(), m, cache, timeout).execute(CASE, last_run))


def test_llm_suggestions_validated() -> None:
    good = {"text": "Dar más verde a Andrés Bello", "kind": "propuesta", "refs": ["lk_ab_west_in"]}
    out = {"suggestions": [
        good,
        {"text": "Agregar pista en calle fantasma", "kind": "propuesta", "refs": ["lk_nope"]},
        {"text": "Cosas buenas", "kind": "propuesta", "refs": ["lk_ab_mid"]},  # sin verbo infinitivo
        {"text": "Agregar pista " + "x" * 90, "kind": "propuesta", "refs": ["lk_ab_mid"]},  # largo
        {"text": "¿Se traslada la fila?", "kind": "pregunta", "refs": ["int_tajamar"]},
    ] + [{"text": f"Probar variante {c}", "kind": "propuesta", "refs": ["lk_ab_mid"]} for c in "abcdef"]}
    items, used = _run(FakeText(out))
    assert used and len(items) == 4
    assert items[0].text == good["text"] and items[1].kind == "pregunta"
    assert all(len(s.text) < 90 for s in items)


@pytest.mark.parametrize("m", [
    FakeText(exc=RuntimeError("boom")),
    FakeText({"suggestions": [{"text": "Agregar pista", "kind": "propuesta", "refs": ["zzz"]}]}),
    FakeText({"x": 1}),
    FakeText({"suggestions": []}, delay=0.5),
])
def test_fallback_to_graph(m: FakeText) -> None:
    items, used = _run(m, timeout=0.05)
    case = _repo().get_case(CASE)
    ids = {lk.id for lk in case.network.links} | {i.id for i in case.network.intersections}
    assert not used and 1 <= len(items) <= 4
    assert all(r in ids and len(s.text) < 90 for s in items for r in s.refs)


def test_graph_uses_alerts_and_cache() -> None:
    case = _repo().get_case(CASE)
    run = {"alerts": [{"link_id": "lk_ab_mid", "proposal_max_queue": 30}]}
    assert "lk_ab_mid" in graph_suggestions(case, run)[0].refs
    cache = SuggestionCache()
    m = FakeText({"suggestions": [{"text": "Dar más verde a X", "kind": "propuesta", "refs": ["lk_ab_mid"]}]})
    _run(m, run, cache=cache)
    _run(m, run, cache=cache)
    assert m.calls == 1
    _run(m, {"alerts": []}, cache=cache)
    assert m.calls == 2


def test_plan_draft_rejects_invented_numbers() -> None:
    m = FakeText({
        "nombre": "Plan 25 pistas", "resumen": "Mejorar el acceso",
        "preguntas_clave": ["¿Cola de 40 autos?", "¿Cuánta cola hay?"],
        "medidas_iniciales": ["Evaluar 3 pistas", "Evaluar 12 verdes al acceso", "Ajustar verde"],
        "datos_faltantes": ["Aforos"],
    })
    draft, used = asyncio.run(PlanDraftUseCase(m).execute(
        lat=-33.4, lon=-70.6, address="Av. Kennedy 12", comuna="Vitacura",
        tipo="acceso_comercial", objetivo="Reducir cola de 12 autos",
    ))
    assert used and draft["status"] == "supuesto"
    assert "25" not in draft["nombre"]
    assert draft["preguntas_clave"] == ["¿Cuánta cola hay?"]
    assert draft["medidas_iniciales"] == ["Evaluar 12 verdes al acceso", "Ajustar verde"]


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    repo = JsonProjectRepository(CASES, tmp_path / "pr")
    monkeypatch.setattr(deps, "get_project_repository", lambda: repo)
    monkeypatch.setattr(routes_projects, "get_project_repository", lambda: repo)
    monkeypatch.setattr(rd, "get_text_model", lambda: FakeText(exc=RuntimeError("sin key")))
    return TestClient(create_app())


def test_http_suggestions_fallback_and_errors(client: TestClient) -> None:
    r = client.post("/api/ai/suggestions", json={"case_id": CASE})
    assert r.status_code == 200
    b = r.json()
    assert b["source"] == "grafo" and 1 <= len(b["suggestions"]) <= 4
    assert set(b["suggestions"][0]) == {"text", "kind", "refs"}
    assert b["pipeline"]["text_model"] is None
    r = client.post("/api/ai/suggestions", json={"project_id": "demo:" + CASE, "last_run": {"alerts": []}})
    assert r.status_code == 200
    assert client.post("/api/ai/suggestions", json={}).status_code == 422
    assert client.post("/api/ai/suggestions", json={"case_id": "nope"}).status_code == 404


def test_http_suggestions_llm_source(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    ok = FakeText({"suggestions": [{"text": "Dar más verde a Tajamar", "kind": "propuesta", "refs": ["lk_ab_mid"]}]})
    monkeypatch.setattr(rd, "get_text_model", lambda: ok)
    b = client.post("/api/ai/suggestions", json={"case_id": CASE, "last_run": {"metrics": {"k": 1}}}).json()
    assert b["source"] in ("inkling", "mistral") and b["pipeline"]["text_model"] == "inkling-fake"


def test_http_plan_draft_fallback(client: TestClient) -> None:
    body = {"location": {"lat": -33.4, "lon": -70.6, "address": "Av. X", "comuna": "Las Condes"},
            "tipo": "corredor", "objetivo": "Ordenar paraderos"}
    b = client.post("/api/ai/plan-draft", json=body).json()
    assert b["draft"]["status"] == "supuesto" and b["draft"]["medidas_iniciales"]
    assert set(b["draft"]) >= {"nombre", "resumen", "preguntas_clave", "medidas_iniciales", "datos_faltantes"}
    body["tipo"] = "otro"
    assert client.post("/api/ai/plan-draft", json=body).status_code == 422


def test_nearest_base_and_project_location(client: TestClient) -> None:
    near = client.get("/api/projects/nearest-base", params={"lat": -33.4154, "lon": -70.6062}).json()
    assert near["base_case_id"] == CASE and near["distancia_m"] < 100 and near["aviso"] is None
    far = client.get("/api/projects/nearest-base", params={"lat": -33.0, "lon": -71.0}).json()
    assert far["distancia_m"] > 1500 and "plantilla, supuesto" in far["aviso"]
    assert client.get("/api/projects/nearest-base", params={"lat": 99, "lon": 0}).status_code == 422

    lst = {p["id"]: p for p in client.get("/api/projects").json()["projects"]}
    assert lst["demo:" + CASE]["location"]["lat"] == pytest.approx(-33.4154)
    assert lst["demo:" + CASE]["mode"] == "existente"

    r = client.post("/api/projects", json={
        "name": "Mío", "mode": "planificar", "template_id": "template:acceso-centro-comercial",
        "location": {"lat": -33.0, "lon": -71.0, "address": "Valpo", "comuna": "Viña"}})
    assert r.status_code == 201
    p = r.json()
    assert p["mode"] == "planificar" and p["location"]["comuna"] == "Viña"
    assert p["aviso"] and p["base_distance_m"] > 1500
    assert client.get(f"/api/projects/{p['id']}").json()["location"]["address"] == "Valpo"

    r = client.post("/api/projects", json={"name": "Auto", "location": {"lat": -33.4154, "lon": -70.6062}})
    assert r.status_code == 201 and r.json()["base_case_id"] == CASE
    assert client.post("/api/projects", json={"name": "x"}).status_code == 422
