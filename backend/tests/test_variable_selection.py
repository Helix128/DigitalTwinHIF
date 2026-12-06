"""Selección de variables activas (paso 3): IA acotada al registro, respaldo heurístico y persistencia."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from digital_twin.application.projects import CreateProjectFromUseCase
from digital_twin.application.variable_selection import (
    SelectVariablesUseCase,
    candidates,
    heuristic_selection,
    panel_items,
    validate_selection,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.persistence.json_project_repository import JsonProjectRepository
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http import routes_documents
from digital_twin.interfaces.http.app import create_app

CASES = Path(__file__).resolve().parents[2] / "cases"
CASE = "costanera_nueva_tajamar"


class FakeModel:
    model_name = "fake-inkling"

    def __init__(self, reply: Any = None, boom: bool = False) -> None:
        self.reply, self.boom, self.calls = reply, boom, 0

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        self.calls += 1
        if self.boom:
            raise RuntimeError("caído")
        return self.reply


@pytest.fixture
def case():  # type: ignore[no-untyped-def]
    return JsonCaseRepository(CASES).get_case(CASE)


@pytest.fixture
def project(tmp_path: Path):  # type: ignore[no-untyped-def]
    repo = JsonProjectRepository(CASES, tmp_path / "p")
    return CreateProjectFromUseCase(repo).execute(f"demo:{CASE}", "Mall", tipo="mall")


def _run(model: FakeModel, project, case):  # type: ignore[no-untyped-def]
    return asyncio.run(SelectVariablesUseCase(model, "sys").execute(project, case))


def test_candidatos_son_del_registro_y_del_caso(case) -> None:  # type: ignore[no-untyped-def]
    ids = {v.id for v in candidates("acceso", "mall", case)}
    assert {"link.service_rate", "demand.flow", "link.lanes"} <= ids
    assert all(v.activable for v in candidates("acceso", "mall", case))
    assert "env.noise" not in ids  # nivel B jamás es candidato


def test_ia_elige_y_se_descarta_lo_inventado(project, case) -> None:  # type: ignore[no-untyped-def]
    reply = {"variables": [
        {"id": "link.service_rate", "activar": True, "motivo": "Cuello de botella de la barrera."},
        {"id": "demand.flow", "activar": True, "motivo": "Define la punta."},
        {"id": "link.free_speed", "activar": False, "motivo": "No influye."},
        {"id": "inventada.variable", "activar": True, "motivo": "x"},
        {"id": "env.noise", "activar": True, "motivo": "no simulada"},
    ]}
    out = _run(FakeModel(reply), project, case)
    assert out.used_model and out.selection.source == "inkling" and out.selection.model == "fake-inkling"
    assert out.selection.ids == {"link.service_rate", "demand.flow"}
    assert out.dropped == 2


@pytest.mark.parametrize("reply", [
    None, {}, {"variables": []}, {"variables": "x"},
    {"variables": [{"id": "demand.flow", "activar": True}]},  # sin palanca
    {"variables": [{"id": "link.service_rate", "activar": False}]},  # todo apagado
])
def test_respaldo_heuristico_si_la_respuesta_no_sirve(project, case, reply) -> None:  # type: ignore[no-untyped-def]
    out = _run(FakeModel(reply), project, case)
    assert not out.used_model and out.selection.source == "heuristica"
    assert out.selection.ids == heuristic_selection(candidates("acceso", "mall", case)).ids


def test_respaldo_si_el_modelo_falla(project, case) -> None:  # type: ignore[no-untyped-def]
    out = _run(FakeModel(boom=True), project, case)
    assert not out.used_model and out.selection.ids


def test_validate_exige_palanca(case) -> None:  # type: ignore[no-untyped-def]
    cands = candidates("acceso", "mall", case)
    assert validate_selection({"variables": [{"id": "demand.flow", "activar": True}]}, cands)[0] == []


def test_sin_seleccion_todo_lo_aplicable_esta_activo(project, case) -> None:  # type: ignore[no-untyped-def]
    items = panel_items(project, case)
    assert all(i["active"] for i in items if i["applicable"])
    assert any(i["level"] == "B" and not i["active"] and not i["applicable"] for i in items)


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(deps, "get_project_repository", lambda: JsonProjectRepository(CASES, tmp_path / "pr"))
    from digital_twin.interfaces.http import routes_projects

    monkeypatch.setattr(routes_projects, "get_project_repository", deps.get_project_repository)
    return TestClient(create_app())


def _new(client: TestClient, **kw: Any) -> str:
    r = client.post("/api/projects", json={"from_id": f"demo:{CASE}", "name": "Mall", **kw})
    assert r.status_code == 201
    return r.json()["id"]


def test_http_select_persiste_y_get_lo_devuelve(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeModel({"variables": [
        {"id": "link.service_rate", "activar": True, "motivo": "Barrera."},
        {"id": "demand.flow", "activar": True, "motivo": "Punta."},
    ]})
    monkeypatch.setattr(routes_documents, "get_text_model", lambda: fake)
    pid = _new(client, tipo="mall")
    r = client.post(f"/api/projects/{pid}/variables/select")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["pipeline"]["source"] == "inkling" and body["selection"]["source"] == "inkling"
    active = {i["id"] for i in body["items"] if i["active"]}
    assert active == {"link.service_rate", "demand.flow"}
    assert fake.calls == 1
    again = client.get(f"/api/projects/{pid}/variables").json()  # no vuelve a preguntar a la IA
    assert {i["id"] for i in again["items"] if i["active"]} == active and fake.calls == 1


def test_http_manual_valida_ids_y_demo_es_solo_lectura(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routes_documents, "get_text_model", lambda: FakeModel({}))
    pid = _new(client, tipo="mall")
    ok = client.put(f"/api/projects/{pid}/variables", json={"active": ["link.lanes", "demand.flow"]})
    assert ok.status_code == 200 and ok.json()["selection"]["source"] == "manual"
    assert client.put(f"/api/projects/{pid}/variables", json={"active": ["env.noise"]}).status_code == 422
    assert client.put(f"/api/projects/{pid}/variables", json={"active": ["demand.flow"]}).status_code == 422  # sin palanca
    assert client.post(f"/api/projects/demo:{CASE}/variables/select").status_code == 403
    assert client.get("/api/projects/p-000000000000/variables").status_code == 404


def test_assumptions_traen_variable_id(client: TestClient) -> None:
    pid = _new(client, tipo="mall")
    items = client.get(f"/api/projects/{pid}/assumptions").json()["assumptions"]
    assert items and all(i["variable_id"] for i in items)
    json.dumps(items)
