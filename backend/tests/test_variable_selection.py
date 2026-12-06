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
    default_selection,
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
    assert out.selection.ids == heuristic_selection(default_selection(project, case)).ids


def test_respaldo_si_el_modelo_falla(project, case) -> None:  # type: ignore[no-untyped-def]
    out = _run(FakeModel(boom=True), project, case)
    assert not out.used_model and out.selection.ids


def test_validate_exige_palanca(case) -> None:  # type: ignore[no-untyped-def]
    cands = candidates("acceso", "mall", case)
    assert validate_selection({"variables": [{"id": "demand.flow", "activar": True}]}, cands)[0] == []


def test_sin_seleccion_un_proyecto_con_tipo_ve_la_receta_de_su_familia(project, case) -> None:  # type: ignore[no-untyped-def]
    items = panel_items(project, case)
    active = {i["id"] for i in items if i["active"]}
    assert active == {v.id for v in default_selection(project, case)}
    assert "link.free_speed" not in active and "link.free_speed" in {i["id"] for i in items if i["applicable"]}  # se puede encender a mano
    assert {"link.service_rate", "fleet.pce", "demand.stagger", "curb.window_capacity_loss"} <= active
    assert any(i["level"] == "B" and not i["active"] and not i["applicable"] for i in items)


def _defaults(project, case, tipo, base):  # type: ignore[no-untyped-def]
    return {v.id for v in default_selection(replace(project, tipo=tipo, base_tipo=base), case)}


def test_la_receta_por_defecto_cambia_con_la_familia(project, case) -> None:  # type: ignore[no-untyped-def]
    acceso, cruce, corredor, barrio = (_defaults(project, case, t, b) for t, b in
                                       (("mall", "acceso"), ("cruce_semaforizado", "cruce"), ("ciclovia", "corredor"), ("parque", "barrio")))
    assert len({frozenset(x) for x in (acceso, cruce, corredor, barrio)}) == 4
    assert "signal.lost_time" in cruce and "signal.lost_time" not in acceso
    assert "demand.stagger" in acceso and "demand.stagger" not in cruce and "demand.stagger" not in corredor
    assert "link.free_speed" in corredor and "link.free_speed" not in barrio
    assert "signal.green" in acceso  # con planes de semáforo en el caso, las variables de semáforo siguen disponibles


def test_proyecto_sin_tipo_ve_exactamente_las_variables_de_antes(project, case) -> None:  # type: ignore[no-untyped-def]
    from digital_twin.domain.variables import LEGACY_IDS

    sin_tipo = replace(project, tipo="", base_tipo="")
    active = {i["id"] for i in panel_items(sin_tipo, case) if i["active"]}
    assert active == LEGACY_IDS
    assert not {"fleet.pce", "signal.lost_time", "curb.window_capacity_loss", "demand.stagger"} & active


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


# --- razonamiento con herramientas (paso 5) -----------------------------------------------------------

from digital_twin.application.bounded_agent import AssistantTurn, ToolCall  # noqa: E402
from digital_twin.application.variable_selection import (  # noqa: E402
    ReasonedSelectVariablesUseCase,
    needs_reasoning,
    selection_errors,
)
from dataclasses import replace  # noqa: E402
from digital_twin.domain.project import DocumentRef  # noqa: E402

OFICIAL = "https://www.mop.gob.cl/estudio-accesos.pdf"


class ToolModel:
    model_name = "fake-tools"

    def __init__(self, turns: list[AssistantTurn]) -> None:
        self.turns, self.calls, self.tools_offered = turns, 0, []

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> AssistantTurn:
        self.tools_offered.append([t["function"]["name"] for t in tools] if tools else None)
        self.calls += 1
        return self.turns[min(self.calls - 1, len(self.turns) - 1)]


class FakeToolbox:
    def __init__(self, urls: tuple[str, ...] = (OFICIAL,)) -> None:
        self.urls, self.ran = urls, []
        self.has_firecrawl = False
        self.prefetched: list[tuple[float, float]] = []

    async def prefetch_transporte(self, lat: float, lon: float, budget: Any, state: Any) -> dict[str, Any]:
        self.prefetched.append((lat, lon))
        return {"fuente": "Croma · Red Movilidad", "estado": "ok", "cantidad": 0}

    async def run(self, call: ToolCall, budget: Any, state: Any) -> str:
        self.ran.append(call.name)
        state.seen_urls |= set(self.urls)
        return json.dumps({"organismos": [{"id": "mop"}]})


def _agent(model: ToolModel, tb: FakeToolbox | None = None) -> ReasonedSelectVariablesUseCase:
    return ReasonedSelectVariablesUseCase(model, tb or FakeToolbox(), "sys", timeout_s=60.0)


def _final(*items: dict[str, Any]) -> AssistantTurn:
    return AssistantTurn(json.dumps({"variables": list(items)}))


def test_enrutador_solo_razona_con_tipo_fuera_de_catalogo_o_documentos(project, case) -> None:  # type: ignore[no-untyped-def]
    assert not needs_reasoning(project)  # mall del catálogo, sin documentos
    assert needs_reasoning(replace(project, tipo="Aeropuerto", base_tipo="barrio"))
    doc = DocumentRef("Estudio", OFICIAL, "organismo", "2026-01-01")
    assert needs_reasoning(replace(project, documents=(doc,)))
    assert not needs_reasoning(replace(project, tipo="", base_tipo=""))


def test_agente_consulta_cita_solo_urls_vistas_y_revisa_una_vez(project, case) -> None:  # type: ignore[no-untyped-def]
    project = replace(project, tipo="Aeropuerto", base_tipo="barrio")
    model = ToolModel([
        AssistantTurn("", (ToolCall("c1", "list_organismos", {"tema": "aeropuerto"}),)),
        _final({"id": "link.service_rate", "activar": True, "motivo": "Control de acceso.", "citas": [OFICIAL, "https://inventada.cl/x"]},
               {"id": "demand.flow", "activar": True, "motivo": "Punta."},
               {"id": "no.existe", "activar": True, "motivo": "x"}),
        _final({"id": "link.service_rate", "activar": True, "motivo": "Control de acceso.", "citas": [OFICIAL, "https://inventada.cl/x"]},
               {"id": "demand.flow", "activar": True, "motivo": "Punta."}),
    ])
    tb = FakeToolbox()
    out = asyncio.run(_agent(model, tb).execute(project, case))
    assert out is not None and out.used_model and out.reasoning["reviews"] == 1 and out.reasoning["tool_calls"] == 1
    by = {a.id: a for a in out.selection.active}
    assert by["link.service_rate"].citas == (f"url:{OFICIAL}",)  # la inventada se descarta
    assert by["demand.flow"].citas == ()
    assert tb.ran == ["list_organismos"] and "env.noise" not in by


def test_agente_solo_ofrece_herramientas_de_lectura_acotadas(project, case) -> None:  # type: ignore[no-untyped-def]
    model = ToolModel([_final({"id": "link.service_rate", "activar": True, "motivo": "m"}, {"id": "demand.flow", "activar": True})])
    asyncio.run(_agent(model).execute(replace(project, tipo="Puerto", base_tipo="acceso"), case))
    assert set(model.tools_offered[0] or []) == {"croma_call", "list_organismos"}


def test_agente_que_no_para_nunca_devuelve_none_sin_colgarse(project, case) -> None:  # type: ignore[no-untyped-def]
    forever = ToolModel([AssistantTurn("", (ToolCall("c", "list_organismos", {"tema": "x"}),))])
    tb = FakeToolbox(urls=())  # nunca trae nada nuevo
    out = asyncio.run(_agent(forever, tb).execute(replace(project, tipo="Puerto", base_tipo="acceso"), case))
    assert out is None and forever.calls <= 6 and len(tb.ran) <= 1


def test_herramienta_fuera_de_la_lista_blanca_no_se_ejecuta(project, case) -> None:  # type: ignore[no-untyped-def]
    model = ToolModel([
        AssistantTurn("", (ToolCall("c1", "fetch_document", {"url": "https://x.cl/a.pdf"}),)),
        _final({"id": "link.service_rate", "activar": True, "motivo": "m"}, {"id": "demand.flow", "activar": True}),
    ])
    tb = FakeToolbox()
    out = asyncio.run(_agent(model, tb).execute(replace(project, tipo="Puerto", base_tipo="acceso"), case))
    assert out is not None and tb.ran == []


def test_errores_de_autorrevision_nombran_el_problema(case) -> None:  # type: ignore[no-untyped-def]
    cands = candidates("acceso", "mall", case)
    errs = selection_errors({"variables": [{"id": "x", "activar": True}]}, cands)
    assert any("no existen" in e for e in errs) and any("faltan" in e for e in errs) and any("palanca" in e for e in errs)
    assert selection_errors({}, cands) == ["falta la lista `variables`"]


def test_http_usa_el_razonamiento_si_responde_y_cae_a_la_seleccion_simple_si_no(
    client: TestClient, monkeypatch: pytest.MonkeyPatch,
) -> None:
    from digital_twin.interfaces.http import routes_variables as rv

    simple = FakeModel({"variables": [{"id": "link.service_rate", "activar": True, "motivo": "Barrera."},
                                      {"id": "demand.flow", "activar": True}]})
    monkeypatch.setattr(routes_documents, "get_text_model", lambda: simple)

    async def no_reasoning(project, case):  # type: ignore[no-untyped-def]
        return None

    monkeypatch.setattr(rv, "_reasoned", no_reasoning)
    pid = _new(client, tipo="Aeropuerto", base_tipo="barrio")
    r = client.post(f"/api/projects/{pid}/variables/select")
    assert r.status_code == 200 and r.json()["pipeline"]["source"] == "inkling" and r.json()["pipeline"]["razonamiento"] is None
    assert simple.calls == 1


def test_http_tipo_libre_largo_se_recorta_en_vez_de_rechazar(client: TestClient) -> None:
    r = client.post("/api/projects", json={"from_id": f"demo:{CASE}", "name": "Largo", "tipo": "x" * 150, "base_tipo": "acceso"})
    assert r.status_code == 201 and len(r.json()["tipo"]) == 60
    pid = r.json()["id"]
    assert client.patch(f"/api/projects/{pid}", json={"tipo": "y" * 200, "base_tipo": "barrio"}).status_code == 200


def test_cambiar_el_tipo_descarta_la_seleccion_automatica_pero_no_la_manual(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routes_documents, "get_text_model", lambda: FakeModel({"variables": [
        {"id": "link.service_rate", "activar": True}, {"id": "demand.flow", "activar": True}]}))
    pid = _new(client, tipo="mall")
    assert client.post(f"/api/projects/{pid}/variables/select").json()["selection"]["source"] == "inkling"
    client.patch(f"/api/projects/{pid}", json={"tipo": "ciclovia"})
    assert client.get(f"/api/projects/{pid}/variables").json()["selection"] is None  # elegida para otro tipo
    client.put(f"/api/projects/{pid}/variables", json={"active": ["link.lanes", "demand.flow"]})
    client.patch(f"/api/projects/{pid}", json={"tipo": "mall"})
    assert client.get(f"/api/projects/{pid}/variables").json()["selection"]["source"] == "manual"  # la manual se respeta
