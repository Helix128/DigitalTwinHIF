"""Contexto de ciudad: Croma primero (pre-fetch en el servidor) y Firecrawl solo de respaldo. Sin red."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest

from digital_twin.application import documents
from digital_twin.application import variable_selection as vs
from digital_twin.application.bounded_agent import AssistantTurn, ToolCall
from digital_twin.application.city_context import CityToolError, FirecrawlFallback, FuentesCatalog, outcome_of
from digital_twin.application.data_agent import Budget, CromaGateway, DataToolbox, RunState
from digital_twin.application.documents import FetchDocumentUseCase, ReadDocumentUseCase
from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.project import Project
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache
from digital_twin.infrastructure.fuentes.json_fuentes import load_fuentes
from digital_twin.infrastructure.organismos.json_registry import JsonOrganismRegistry
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.config.settings import REPO_ROOT

SECRET = "sk-croma-SECRET-123456"
STOPS = "/cl/red-movilidad/stops-search/v1"
LEY = "/cl/leychile/norms-search/v1"
PORTAL = "https://www.red.cl/planifica-tu-viaje/cuando-llega/"


@pytest.fixture(autouse=True)
def _registry():
    reg = JsonOrganismRegistry()
    documents.configure_registry(reg)
    yield reg
    documents.configure_registry(None)


class FakeTransport:
    def __init__(self, data: dict[str, Any] | None = None, fail: bool = False) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.data = data if data is not None else {"stops": [{"stop_id": "PC207", "name": "Parada 2", "kind": "stop"}]}
        self.fail = fail

    async def post(self, endpoint: str, params: dict[str, Any]) -> dict[str, Any]:
        self.calls.append((endpoint, params))
        if self.fail:
            raise ExternalIntegrationError(f"Croma HTTP 500 Authorization: Bearer {SECRET}")
        return self.data


class FakeWeb:
    """Búsqueda y lectura de Firecrawl falsas: registran lo que se les pidió."""

    def __init__(self, results: list[dict[str, Any]] | None = None) -> None:
        self.queries: list[str] = []
        self.scraped: list[str] = []
        self.results = results if results is not None else [
            {"url": "https://deis.minsal.cl/rem", "title": "REM", "description": "Atenciones de urgencia"},
            {"url": "https://sitio-no-oficial.example/x", "title": "Ruido", "description": "no"},
        ]

    async def search(self, query: str, *, limit: int = 20) -> list[dict[str, Any]]:
        self.queries.append(query)
        return self.results

    async def scrape(self, url: str) -> dict[str, Any]:
        self.scraped.append(url)
        return {"markdown": "Texto   de la página " * 400}


class _NoStore:
    def save(self, *a, **k): ...
    def get(self, *a, **k): return None
    def save_extract(self, *a, **k): ...
    def get_extract(self, *a, **k): return None


class _NoFetcher:
    async def download(self, url, *, max_bytes): raise AssertionError("no se descarga nada")


class _NoOcr:
    model_name = "ocr"

    async def read(self, *a, **k): return []


def catalog(registry) -> FuentesCatalog:  # type: ignore[no-untyped-def]
    return FuentesCatalog(load_fuentes(registry))


def toolbox(tmp_path: Path, registry, transport=None, web=None) -> tuple[DataToolbox, FakeTransport]:
    transport = transport or FakeTransport()
    gw = CromaGateway(transport, FileCromaCache(tmp_path / "c"), registry)
    tb = DataToolbox(croma=gw, overpass=None, fetcher=FetchDocumentUseCase(_NoFetcher(), _NoStore()),
                     reader=ReadDocumentUseCase(_NoStore(), _NoOcr()), registry=registry, secrets=(SECRET,),
                     web_search=web, web_scrape=web, fuentes=catalog(registry))
    return tb, transport


def run(coro):
    return asyncio.run(coro)


def fc(name: str = "firecrawl_fallback", **args: Any) -> ToolCall:
    return ToolCall("1", name, args)


# --- reglas puras ---------------------------------------------------------------------------------

def test_catalogo_se_valida_contra_el_registro_y_cada_semilla_es_https_de_sus_dominios(_registry) -> None:
    fuentes = load_fuentes(_registry)
    assert {f.necesidad for f in fuentes} == {"transporte", "normativa", "censo", "salud", "educacion", "aire"}
    for f in fuentes:
        for d in f.dominios:
            assert documents.validate_document_url(f"https://{d}/x")  # el registro verificado lo acepta
        assert f.semillas, f.id


def test_catalogo_rechaza_dominio_ajeno_al_organismo_y_semilla_fuera_de_dominio(tmp_path, _registry) -> None:
    def write(**over: Any) -> Path:
        f = {"id": "x", "necesidad": "salud", "organismo_id": "minsal", "nombre": "n", "dominios": ["minsal.cl"],
             "datos": "d", "semillas": [{"url": "https://deis.minsal.cl/", "descripcion": "d"}], **over}
        p = tmp_path / f"{len(list(tmp_path.iterdir()))}.json"
        p.write_text(json.dumps({"fuentes": [f]}), encoding="utf-8")
        return p

    assert load_fuentes(_registry, write())
    with pytest.raises(ValueError, match="no pertenece"):
        load_fuentes(_registry, write(dominios=["ine.gob.cl"]))  # dominio de otro organismo
    with pytest.raises(ValueError, match="no pertenece"):
        load_fuentes(_registry, write(dominios=["conaset.cl"]))  # organismo no verificado
    with pytest.raises(ValueError, match="semilla"):
        load_fuentes(_registry, write(semillas=[{"url": "https://evil.example/", "descripcion": "d"}]))
    with pytest.raises(ValueError, match="semilla"):
        load_fuentes(_registry, write(semillas=[{"url": "http://deis.minsal.cl/", "descripcion": "d"}]))


def test_croma_solo_cubre_transporte_y_normativa(_registry) -> None:
    cat = catalog(_registry)
    assert cat.croma_needs == {"transporte", "normativa"}
    assert cat.need_of_endpoint(STOPS) == "transporte" and cat.need_of_endpoint(LEY) == "normativa"
    assert cat.need_of_endpoint("/global/web-search/v1") is None


def test_salud_censo_educacion_y_aire_no_exigen_croma_primero(_registry) -> None:
    cat = catalog(_registry)
    for need in ("salud", "censo", "educacion", "aire"):
        cat.check_order(need, {})
    with pytest.raises(CityToolError, match="Croma primero"):
        cat.check_order("transporte", {})
    with pytest.raises(CityToolError, match="ya respondió"):
        cat.check_order("transporte", {"transporte": "ok"})
    cat.check_order("transporte", {"transporte": "vacio"})
    cat.check_order("normativa", {"normativa": "error"})
    with pytest.raises(CityToolError, match="desconocida"):
        cat.check_order("clima", {})


def test_el_modelo_ve_las_fuentes_a_la_mano_pero_no_las_edita(_registry) -> None:
    pub = catalog(_registry).public()
    salud = next(p for p in pub if p["necesidad"] == "salud")
    assert salud["semillas"] == ["https://deis.minsal.cl/"] and salud["cobertura_croma"] is False
    assert next(p for p in pub if p["necesidad"] == "transporte")["cobertura_croma"] is True


def test_outcome_de_distingue_vacio() -> None:
    assert outcome_of({"stops": []}) == "vacio"
    assert outcome_of({"stops": [{"a": 1}]}) == "ok"
    assert outcome_of({}) == "vacio"


# --- pre-fetch de Croma ---------------------------------------------------------------------------

def test_prefetch_consulta_croma_con_el_centro_sin_gastar_un_paso_del_modelo(tmp_path, _registry) -> None:
    tb, transport = toolbox(tmp_path, _registry)
    budget, state = Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState()
    out = run(tb.prefetch_transporte(-33.41, -70.60, budget, state))
    assert transport.calls[0][0] == STOPS
    assert transport.calls[0][1]["latitude"] == -33.41 and transport.calls[0][1]["radius_m"] == 500
    assert out["estado"] == "ok" and out["cantidad"] == 1 and out["paraderos"][0]["stop_id"] == "PC207"
    assert state.croma_outcome == {"transporte": "ok"}
    assert budget.steps == 0 and budget.croma_calls == {STOPS: 1}  # una de las 2 llamadas, ningún paso
    assert PORTAL in state.seen_urls  # citable: portal oficial que añade el backend


def test_prefetch_no_rompe_si_croma_falla_y_no_filtra_la_clave(tmp_path, _registry) -> None:
    tb, _ = toolbox(tmp_path, _registry, FakeTransport(fail=True))
    state = RunState()
    out = run(tb.prefetch_transporte(-33.4, -70.6, Budget(max_steps=6, per_endpoint=2, timeout_s=30), state))
    assert out["estado"] == "no_disponible" and SECRET not in json.dumps(out)
    assert state.croma_outcome == {"transporte": "error"}


def test_croma_vacio_se_registra_como_vacio(tmp_path, _registry) -> None:
    tb, _ = toolbox(tmp_path, _registry, FakeTransport({"stops": []}))
    state = RunState()
    out = run(tb.prefetch_transporte(-33.4, -70.6, Budget(max_steps=6, per_endpoint=2, timeout_s=30), state))
    assert out["estado"] == "vacio" and state.croma_outcome["transporte"] == "vacio"


# --- Firecrawl de respaldo: orden, dominios y tope ------------------------------------------------

def test_firecrawl_se_rechaza_para_transporte_hasta_que_croma_respondio_vacio_o_error(tmp_path, _registry) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, FakeTransport({"stops": []}), web)
    budget, state = Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState()
    body = json.loads(run(tb.run(fc(necesidad="transporte", query="paraderos"), budget, state)))
    assert "Croma primero" in body["error"] and web.queries == [] and state.firecrawl_calls == 0
    run(tb.run(ToolCall("2", "croma_call", {"endpoint": STOPS, "params": {"query": "x"}}), budget, state))
    assert state.croma_outcome["transporte"] == "vacio"
    body = json.loads(run(tb.run(fc(necesidad="transporte", query="paraderos"), budget, state)))
    assert "resultados" in body and web.queries and state.firecrawl_calls == 1


def test_firecrawl_se_rechaza_si_croma_ya_trajo_datos(tmp_path, _registry) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    budget, state = Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState()
    run(tb.prefetch_transporte(-33.4, -70.6, budget, state))
    body = json.loads(run(tb.run(fc(necesidad="transporte", query="paraderos"), budget, state)))
    assert "Croma ya respondió" in body["error"] and web.queries == []


def test_firecrawl_directo_para_lo_que_croma_no_cubre_filtra_dominios_y_agrega_site(tmp_path, _registry) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    state = RunState()
    body = json.loads(run(tb.run(fc(necesidad="salud", query="atenciones de urgencia 2024"),
                                 Budget(max_steps=6, per_endpoint=2, timeout_s=30), state)))
    assert "site:minsal.cl" in web.queries[0]
    assert [r["url"] for r in body["resultados"]] == ["https://deis.minsal.cl/rem"]
    assert body["descartados_fuera_de_dominio"] == 1
    assert "https://deis.minsal.cl/rem" in state.seen_urls and "https://sitio-no-oficial.example/x" not in state.seen_urls


def test_cambiar_la_etiqueta_no_salta_el_orden_ni_el_dominio(tmp_path, _registry) -> None:
    """Una consulta de transporte etiquetada «censo» solo puede leer ine.gob.cl: red.cl se rechaza."""
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    state = RunState()
    body = json.loads(run(tb.run(fc(necesidad="censo", url="https://www.red.cl/planifica-tu-viaje/"),
                                 Budget(max_steps=6, per_endpoint=2, timeout_s=30), state)))
    assert "dominios" in body["error"] and web.scraped == []
    # y una búsqueda «censo» no devuelve páginas de red.cl aunque el buscador las traiga
    web2 = FakeWeb([{"url": "https://www.red.cl/x", "title": "paraderos", "description": ""}])
    tb2, _ = toolbox(tmp_path, _registry, None, web2)
    body = json.loads(run(tb2.run(fc(necesidad="censo", query="paraderos"),
                                  Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState())))
    assert body["resultados"] == [] and body["descartados_fuera_de_dominio"] == 1


def test_leer_una_pagina_exige_https_y_organismo_verificado(tmp_path, _registry) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    budget, state = Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState()
    for bad in ("http://deis.minsal.cl/x", "https://evil.example/ine.gob.cl"):
        body = json.loads(run(tb.run(fc(necesidad="salud", url=bad), budget, state)))
        assert "error" in body
    assert web.scraped == []
    ok = json.loads(run(tb.run(fc(necesidad="salud", url="https://deis.minsal.cl/rem"), budget, state)))
    assert ok["url"] == "https://deis.minsal.cl/rem" and len(ok["texto"]) <= 3000 and "  " not in ok["texto"]


def test_tope_de_dos_llamadas_a_firecrawl_por_corrida(tmp_path, _registry) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    budget, state = Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState()
    for i in range(2):
        assert "resultados" in json.loads(run(tb.run(fc(necesidad="salud", query=f"q{i}"), budget, state)))
    body = json.loads(run(tb.run(fc(necesidad="salud", query="q3"), budget, state)))
    assert "máximo 2" in body["error"] and len(web.queries) == 2


def test_firecrawl_pide_query_o_url_pero_no_ambas_ni_ninguna(tmp_path, _registry) -> None:
    tb, _ = toolbox(tmp_path, _registry, None, FakeWeb())
    for args in ({"necesidad": "salud"}, {"necesidad": "salud", "query": "a", "url": "https://deis.minsal.cl/"}):
        assert "error" in json.loads(run(tb.run(fc(**args), Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState())))


def test_sin_firecrawl_configurado_no_se_ofrece_ni_funciona(tmp_path, _registry) -> None:
    tb, _ = toolbox(tmp_path, _registry, None, None)
    assert not tb.has_firecrawl
    body = json.loads(run(tb.run(fc(necesidad="salud", query="x"), Budget(max_steps=6, per_endpoint=2, timeout_s=30), RunState())))
    assert "no disponible" in body["error"]
    assert FirecrawlFallback(FakeWeb(), None, catalog(_registry)).available
    assert not FirecrawlFallback(FakeWeb(), None, FuentesCatalog(())).available  # sin catálogo no hay respaldo


# --- el agente: pre-fetch en ambos caminos, tope con un modelo que no para ------------------------

CASES = REPO_ROOT / "cases"
CASE = "costanera_nueva_tajamar"
OK_FINAL = {"variables": [{"id": "link.service_rate", "activar": True, "motivo": "m", "citas": ["https://deis.minsal.cl/rem"]},
                          {"id": "demand.flow", "activar": True, "motivo": "m", "citas": ["https://inventada.example/x"]}]}


@pytest.fixture
def case():  # type: ignore[no-untyped-def]
    return JsonCaseRepository(CASES).get_case(CASE)


@pytest.fixture
def project(tmp_path: Path):  # type: ignore[no-untyped-def]
    from digital_twin.application.projects import CreateProjectFromUseCase
    from digital_twin.infrastructure.persistence.json_project_repository import JsonProjectRepository

    repo = JsonProjectRepository(CASES, tmp_path / "p")
    return CreateProjectFromUseCase(repo).execute(f"demo:{CASE}", "Terminal", tipo="Puerto", base_tipo="acceso")


class ScriptedModel:
    model_name = "fake-tools"

    def __init__(self, turns: list[AssistantTurn]) -> None:
        self.turns, self.calls, self.offered, self.first_user = turns, 0, [], ""

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> AssistantTurn:
        if not self.calls:
            self.first_user = messages[1]["content"]
        self.offered.append([t["function"]["name"] for t in tools] if tools else None)
        self.calls += 1
        return self.turns[min(self.calls - 1, len(self.turns) - 1)]


def test_razonado_hace_el_prefetch_antes_del_modelo_y_lo_pone_en_el_contexto(tmp_path, _registry, project, case) -> None:
    tb, transport = toolbox(tmp_path, _registry, None, FakeWeb())
    model = ScriptedModel([AssistantTurn(json.dumps(OK_FINAL))])
    out = run(vs.ReasonedSelectVariablesUseCase(model, tb, "sys", timeout_s=60).execute(project, case))
    assert out is not None and transport.calls[0][0] == STOPS  # Croma consultado sin que el modelo lo pidiera
    ctx = json.loads(model.first_user)
    assert ctx["entorno"]["estado"] == "ok" and ctx["entorno"]["paraderos"][0]["stop_id"] == "PC207"
    assert "firecrawl_fallback" in (model.offered[0] or [])  # respaldo ofrecido porque hay Firecrawl
    fuentes = ctx["fuentes_firecrawl"]  # fuentes a la mano, con semillas
    assert {f["necesidad"] for f in fuentes} >= {"censo", "salud", "educacion", "aire"}
    assert "https://censo2024.ine.gob.cl" in next(f for f in fuentes if f["necesidad"] == "censo")["semillas"]
    assert out.entorno == {"fuente": "Croma · Red Movilidad", "estado": "ok", "desde_cache": False, "cantidad": 1}
    assert out.reasoning["croma_calls"] == {STOPS: 1} and out.reasoning["firecrawl_calls"] == 0


def test_razonado_sin_firecrawl_no_ofrece_el_respaldo(tmp_path, _registry, project, case) -> None:
    tb, _ = toolbox(tmp_path, _registry, None, None)
    model = ScriptedModel([AssistantTurn(json.dumps(OK_FINAL))])
    run(vs.ReasonedSelectVariablesUseCase(model, tb, "sys", timeout_s=60).execute(project, case))
    assert "firecrawl_fallback" not in (model.offered[0] or [])
    assert json.loads(model.first_user)["fuentes_firecrawl"] == []  # sin Firecrawl no se anuncian fuentes


def test_cita_de_firecrawl_vale_solo_si_la_url_volvio_de_una_herramienta(tmp_path, _registry, project, case) -> None:
    tb, _ = toolbox(tmp_path, _registry, None, FakeWeb())
    model = ScriptedModel([
        AssistantTurn("", (ToolCall("c1", "firecrawl_fallback", {"necesidad": "salud", "query": "urgencias"}),)),
        AssistantTurn(json.dumps(OK_FINAL)),
    ])
    out = run(vs.ReasonedSelectVariablesUseCase(model, tb, "sys", timeout_s=60).execute(project, case))
    cites = {a.id: a.citas for a in out.selection.active}
    assert cites["link.service_rate"] == ("url:https://deis.minsal.cl/rem",)
    assert cites["demand.flow"] == ()  # URL inventada: descartada
    assert out.reasoning["firecrawl_calls"] == 1


def test_modelo_que_no_para_de_pedir_firecrawl_se_corta_y_no_pasa_de_dos_llamadas(tmp_path, _registry, project, case) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    calls = [AssistantTurn("", (ToolCall(f"c{i}", "firecrawl_fallback", {"necesidad": "salud", "query": f"q{i}"}),))
             for i in range(30)]
    model = ScriptedModel(calls)
    out = run(vs.ReasonedSelectVariablesUseCase(model, tb, "sys", timeout_s=60).execute(project, case))
    assert out is None and model.calls <= 6 and len(web.queries) <= 2


def test_modelo_que_repite_la_misma_consulta_no_gasta_mas_firecrawl(tmp_path, _registry, project, case) -> None:
    web = FakeWeb()
    tb, _ = toolbox(tmp_path, _registry, None, web)
    same = AssistantTurn("", (ToolCall("c", "firecrawl_fallback", {"necesidad": "salud", "query": "igual"}),))
    model = ScriptedModel([same, same, same, AssistantTurn(json.dumps(OK_FINAL))])
    run(vs.ReasonedSelectVariablesUseCase(model, tb, "sys", timeout_s=60).execute(project, case))
    assert len(web.queries) == 1


# --- selección simple: también Croma primero, con tope de tiempo ------------------------------------

class JsonModel:
    model_name = "fake-json"

    def __init__(self) -> None:
        self.user = ""

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        self.user = user
        return {"variables": [{"id": "link.service_rate", "activar": True, "motivo": "m"}]}


def test_seleccion_simple_recibe_el_entorno_de_croma(tmp_path, _registry, project, case) -> None:
    tb, transport = toolbox(tmp_path, _registry, None, None)
    model = JsonModel()
    out = run(vs.SelectVariablesUseCase(model, "sys", entorno=vs.croma_entorno(tb)).execute(project, case))
    assert transport.calls[0][0] == STOPS and json.loads(model.user)["entorno"]["estado"] == "ok"
    assert out.used_model and out.entorno["estado"] == "ok" and out.entorno["cantidad"] == 1


def test_seleccion_simple_sigue_si_croma_cuelga(monkeypatch, project, case) -> None:
    monkeypatch.setattr(vs, "ENTORNO_TIMEOUT_S", 0.05)

    async def hang(_case):  # type: ignore[no-untyped-def]
        await asyncio.sleep(30)

    model = JsonModel()
    out = run(vs.SelectVariablesUseCase(model, "sys", entorno=hang).execute(project, case))
    assert out.used_model and json.loads(model.user)["entorno"]["estado"] == "no_disponible"


def test_seleccion_simple_sin_croma_le_dice_al_modelo_que_no_hay_entorno(project, case) -> None:
    model = JsonModel()
    run(vs.SelectVariablesUseCase(model, "sys").execute(project, case))
    assert json.loads(model.user)["entorno"]["estado"] == "no_disponible"
