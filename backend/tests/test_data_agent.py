"""Agente de datos: herramientas seguras, presupuesto, caché, cupo diario y traza. Sin red."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest

from digital_twin.application import documents
from digital_twin.application.data_agent import (
    croma_limits,
    CROMA_ENDPOINTS,
    AssistantTurn,
    Budget,
    CromaGateway,
    DataToolbox,
    GatherEvidenceUseCase,
    RunState,
    ToolCall,
    ToolError,
    redact,
)
from digital_twin.application.documents import FetchDocumentUseCase, ReadDocumentUseCase
from digital_twin.domain.documents import DocumentExtract, SourceDocument
from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.evidence_pack import EvidencePack
from digital_twin.infrastructure.ai.prompt_library import default_library
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache
from digital_twin.infrastructure.organismos.json_registry import JsonOrganismRegistry
from digital_twin.infrastructure.persistence.json_evidence_pack_store import JsonEvidencePackStore
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.config.settings import REPO_ROOT

SECRET = "sk-croma-SECRET-123456"


@pytest.fixture(autouse=True)
def _registry():
    reg = JsonOrganismRegistry()
    documents.configure_registry(reg)
    yield reg
    documents.configure_registry(None)


class FakeTransport:
    def __init__(self, data: dict[str, Any] | None = None, fail: bool = False) -> None:
        self.calls: list[tuple[str, dict]] = []
        self.data = data if data is not None else {"results": [{"title": "t", "official_url": "https://www.bcn.cl/leychile/navegar?idNorma=1"}]}
        self.fail = fail

    async def post(self, endpoint: str, params: dict[str, Any]) -> dict[str, Any]:
        self.calls.append((endpoint, params))
        if self.fail:
            raise ExternalIntegrationError(f"Croma HTTP 500 Authorization: Bearer {SECRET}")
        return self.data


class FakeStore:
    def __init__(self) -> None:
        self.docs: dict[str, tuple[SourceDocument, bytes]] = {}

    def save(self, doc, content): self.docs[doc.id] = (doc, content)
    def get(self, doc_id): return self.docs.get(doc_id)
    def save_extract(self, e): pass
    def get_extract(self, doc_id): return None


class FakeFetcher:
    def __init__(self) -> None:
        self.urls: list[str] = []

    async def download(self, url, *, max_bytes):
        self.urls.append(url)
        return documents.DownloadedFile(b"%PDF-1.4 x", "application/pdf", url)


class FakeOcr:
    model_name = "ocr-fake"

    async def read(self, content, content_type, filename):
        return ["Pagina 1 texto", "Pagina 2 texto"]


def make_toolbox(tmp_path: Path, registry, transport=None, clock=None, **gw):
    transport = transport or FakeTransport()
    cache = FileCromaCache(tmp_path / "cache")
    gateway = CromaGateway(transport, cache, registry, **gw)
    store, fetcher = FakeStore(), FakeFetcher()
    tb = DataToolbox(
        croma=gateway, overpass=None, fetcher=FetchDocumentUseCase(fetcher, store),
        reader=ReadDocumentUseCase(store, FakeOcr()), registry=registry, secrets=(SECRET,),
    )
    return tb, transport, cache, fetcher


def run(coro):
    return asyncio.run(coro)


# --- registro / lista blanca ---------------------------------------------------------------------

def test_registry_feeds_whitelist_and_excludes_unverified(_registry):
    doms = documents.allowed_document_domains()
    assert "conchali.cl" in doms and "dga.mop.gob.cl" in doms and "metro.cl" in doms
    assert "conaset.cl" not in doms and "concesiones.cl" not in doms  # verificado=false
    assert documents.validate_document_url("https://www.dga.mop.gob.cl/x.pdf") == "www.dga.mop.gob.cl"
    assert documents.validate_document_url("https://www.nunoa.cl/x.pdf") == "www.nunoa.cl"
    for bad in ("https://www.conaset.cl/x.pdf", "https://nunoa.cl.evil.com/x.pdf", "https://muni-falsa.cl/x.pdf"):
        with pytest.raises(Exception):
            documents.validate_document_url(bad)


# --- croma_call ----------------------------------------------------------------------------------

def test_endpoint_allowlist_and_param_validation(tmp_path, _registry):
    tb, transport, *_ = make_toolbox(tmp_path, _registry)
    gw = tb._croma
    for ep in ("/cl/pjud/cases/v1", "/co/rama-judicial/cases-by-entity/v1", "https://evil.com/x", "/global/research/v1"):
        with pytest.raises(ToolError):
            gw.validate(ep, {})
    with pytest.raises(ToolError):
        gw.validate("/cl/leychile/norms-search/v1", {"query": "x", "inyeccion": 1})
    with pytest.raises(ToolError):
        gw.validate("/cl/red-movilidad/stop/v1", {})
    assert set(CROMA_ENDPOINTS) >= {"/global/web-search/v1", "/cl/sii-mapas/property/v1"}
    assert not transport.calls


def test_web_search_injects_site_and_filters_results(tmp_path, _registry):
    data = {"results": [
        {"url": "https://www.mop.gob.cl/a.pdf", "title": "ok"},
        {"url": "https://evil.example.com/a", "title": "malo"},
    ]}
    tb, transport, *_ = make_toolbox(tmp_path, _registry, FakeTransport(data))
    out, _ = run(tb._croma.call("/global/web-search/v1", {"query": "estudio", "organismo": "mop"}, Budget()))
    assert "site:mop.gob.cl" in transport.calls[0][1]["query"]
    assert [r["url"] for r in out["results"]] == ["https://www.mop.gob.cl/a.pdf"]
    assert out["filtrados_fuera_de_registro"] == 1
    with pytest.raises(ToolError):
        run(tb._croma.call("/global/web-search/v1", {"query": "x", "organismo": "conaset"}, Budget()))


def test_extract_rejects_domain_outside_registry(tmp_path, _registry):
    tb, transport, *_ = make_toolbox(tmp_path, _registry)
    with pytest.raises(ToolError):
        run(tb._croma.call("/global/extract/markdown/v1", {"url": "https://evil.example.com/p"}, Budget()))
    with pytest.raises(ToolError):
        run(tb._croma.call("/global/extract/markdown/v1", {"url": "http://www.mop.gob.cl/p"}, Budget()))
    run(tb._croma.call("/global/extract/markdown/v1", {"url": "https://www.mop.gob.cl/p"}, Budget()))
    assert len(transport.calls) == 1


def test_cache_hit_avoids_network_and_daily_counter(tmp_path, _registry):
    tb, transport, cache, _ = make_toolbox(tmp_path, _registry)
    p = {"query": "ley 20958"}
    ep = "/cl/leychile/norms-search/v1"
    _, cached1 = run(tb._croma.call(ep, p, Budget()))
    _, cached2 = run(tb._croma.call(ep, dict(p), Budget()))
    assert (cached1, cached2) == (False, True)
    assert len(transport.calls) == 1 and cache.usage(ep) == (1, 1)


def test_daily_cap_rejects(tmp_path, _registry):
    tb, transport, cache, _ = make_toolbox(tmp_path, _registry, plan="free")
    ep = "/cl/leychile/norms-search/v1"
    for _ in range(89):
        assert cache.try_reserve(ep, None, 90) is None
    run(tb._croma.call(ep, {"query": "a"}, Budget()))  # reserva la 90
    with pytest.raises(ToolError, match="Cupo diario"):
        run(tb._croma.call(ep, {"query": "c"}, Budget()))
    run(tb._croma.call(ep, {"query": "a"}, Budget()))  # cacheado: no consume cupo
    assert len(transport.calls) == 1


def test_hourly_cap_rejects(tmp_path, _registry):
    tb, transport, cache, _ = make_toolbox(tmp_path, _registry, plan="free")
    for _ in range(9):
        assert cache.try_reserve("/global/research/v1", 9, 90) is None
    assert "hora" in cache.try_reserve("/global/research/v1", 9, 90)
    # web-search: tope horario 90 igual al diario; extract: 54/h
    ep = "/global/extract/markdown/v1"
    for _ in range(54):
        assert cache.try_reserve(ep, 54, 90) is None
    with pytest.raises(ToolError, match="hora"):
        run(tb._croma.call(ep, {"url": "https://www.mop.gob.cl/p"}, Budget()))
    assert not transport.calls


def test_croma_limits_table():
    assert croma_limits("/global/web-search/v1", "free") == (90, 90)
    assert croma_limits("/global/extract/markdown/v1", "free") == (54, 90)
    assert croma_limits("/global/generate/json/v1", "free") == (54, 90)
    assert croma_limits("/global/research/v1", "free") == (9, 90)
    assert croma_limits("/cl/leychile/norm/v1", "free") == (None, 90)
    # plan pagado: el límite real son los créditos; solo tope de seguridad diario configurable
    assert croma_limits("/global/research/v1") == (None, 300)
    assert croma_limits("/global/web-search/v1", "paid", 1000) == (None, 1000)
    assert croma_limits("/global/web-search/v1", "paid", 0) == (None, None)


def test_paid_plan_has_no_hourly_cap(tmp_path, _registry):
    tb, transport, cache, _ = make_toolbox(tmp_path, _registry, paid_daily=0)
    ep = "/global/extract/markdown/v1"
    for _ in range(200):
        assert cache.try_reserve(ep, None, None) is None
    run(tb._croma.call(ep, {"url": "https://www.mop.gob.cl/p"}, Budget()))
    assert len(transport.calls) == 1


def test_credits_recorded_from_headers(tmp_path):
    cache = FileCromaCache(tmp_path, clock=lambda: 5.0)
    assert cache.credits() is None
    cache.record_credits({"ratelimit-policy": '"web-search";q=100;w=3600',
                          "x-ratelimit-limit": "100", "x-ratelimit-remaining": "3"})
    assert cache.credits() is None  # ventana horaria, no saldo
    cache.record_credits({"ratelimit-policy": '"credits";q=20000;w=2592000', "x-ratelimit-limit": "20000",
                          "x-ratelimit-remaining": "19990", "x-ratelimit-reset": "2027-01-01T00:00:00.000Z"})
    assert cache.credits() == {"limite": 20000, "restantes": 19990,
                               "reinicio": "2027-01-01T00:00:00.000Z", "visto": 5.0}


def test_transport_reports_headers_and_402(tmp_path):
    import httpx

    from digital_twin.domain.errors import ExternalIntegrationError
    from digital_twin.infrastructure.ai.tools.croma_transport import HttpCromaTransport

    seen = []
    hdr = {"RateLimit-Policy": '"credits";q=20000;w=2592000', "X-RateLimit-Limit": "20000",
           "X-RateLimit-Remaining": "0"}

    def handler(req):
        return httpx.Response(402, headers=hdr, json={"error": {"type": "billing_error"}})

    t = HttpCromaTransport(api_key="k", transport=httpx.MockTransport(handler), on_headers=seen.append)
    with pytest.raises(ExternalIntegrationError, match="créditos"):
        run(t.post("/global/web-search/v1", {"query": "a"}))
    assert seen and seen[0]["x-ratelimit-remaining"] == "0"


def test_croma_x_cache_hit_does_not_consume_daily_budget(tmp_path, _registry):
    import httpx

    from digital_twin.infrastructure.ai.tools.croma_transport import HttpCromaTransport

    ep = "/cl/leychile/norms-search/v1"
    responses = [
        {"X-Cache": "HIT"},
        {"x-cache": "hit"},
        {"X-CACHE": " Hit "},
        {"X-Cache": "MISS"},
        {},
    ]
    idx = [0]

    def handler(req):
        hdr = responses[idx[0]]
        idx[0] += 1
        return httpx.Response(200, headers=hdr, json={"data": {"results": [{"title": f"r{idx[0]}"}]}})

    cache = FileCromaCache(tmp_path / "cache")
    transport = HttpCromaTransport(
        api_key="k", transport=httpx.MockTransport(handler), on_headers=cache.record_credits,
    )
    gw = CromaGateway(transport, cache, _registry, plan="paid", paid_daily=2)

    # Tres respuestas con X-Cache: HIT (insensible a mayúsculas) no incrementan el contador diario
    for i in range(3):
        data, local_cached = run(gw.call(ep, {"query": f"hit-{i}"}, Budget()))
        assert not local_cached and data["results"][0]["title"] == f"r{i + 1}"
    assert cache.usage(ep) == (0, 0)
    assert cache.usage_all() == {}

    # X-Cache: MISS y sin cabecera sí incrementan el contador diario
    run(gw.call(ep, {"query": "miss-1"}, Budget()))
    assert cache.usage(ep) == (1, 1)
    run(gw.call(ep, {"query": "no-hdr-2"}, Budget()))
    assert cache.usage(ep) == (2, 2)

    # Con paid_daily=2 agotado por los 2 MISS/sin cabecera, una nueva consulta se rechaza
    with pytest.raises(ToolError, match="Cupo diario"):
        run(gw.call(ep, {"query": "blocked-3"}, Budget()))


def test_cache_release_handles_empty_and_decrements(tmp_path):
    cache = FileCromaCache(tmp_path)
    cache.release("/x")  # no-op cuando no hay reservas
    assert cache.usage("/x") == (0, 0) and cache.usage_all() == {}
    assert cache.try_reserve("/x", None, 5) is None
    assert cache.try_reserve("/x", None, 5) is None
    assert cache.usage("/x") == (2, 2)
    cache.release("/x")
    assert cache.usage("/x") == (1, 1)
    cache.release("/x")
    assert cache.usage("/x") == (0, 0) and cache.usage_all() == {}


def test_rolling_window_expiry(tmp_path):
    now = [1_000_000.0]
    cache = FileCromaCache(tmp_path, clock=lambda: now[0])
    for _ in range(3):
        assert cache.try_reserve("/x", 3, 10) is None
    assert cache.try_reserve("/x", 3, 10) is not None
    assert cache.usage("/x") == (3, 3)
    now[0] += 3601  # salen de la ventana horaria, siguen en la diaria
    assert cache.usage("/x") == (0, 3)
    assert cache.try_reserve("/x", 3, 10) is None
    now[0] += 24 * 3600  # todo vence
    assert cache.usage("/x") == (0, 0)
    assert cache.usage_all() == {}


def test_usage_persists_across_instances(tmp_path):
    now = [1_000_000.0]
    a = FileCromaCache(tmp_path, clock=lambda: now[0])
    a.try_reserve("/x", None, 5)
    a.try_reserve("/y", None, 5)
    b = FileCromaCache(tmp_path, clock=lambda: now[0])
    assert b.usage_all() == {"/x": (1, 1), "/y": (1, 1)}
    for _ in range(4):
        assert b.try_reserve("/x", None, 5) is None
    assert a.try_reserve("/x", None, 5) is not None


def test_usage_seeds_from_legacy_counter(tmp_path):
    now = 1_000_000.0
    day = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m-%d")
    (tmp_path / "_counters").mkdir()
    (tmp_path / "_counters" / f"{day}.json").write_text(json.dumps({"/x": 4}))
    cache = FileCromaCache(tmp_path, clock=lambda: now)
    assert cache.usage("/x") == (4, 4)
    assert cache.try_reserve("/x", None, 5) is None
    assert cache.try_reserve("/x", None, 5) is not None
    assert (tmp_path / "_counters" / "usage.json").is_file()


def test_cache_ttl_expires(tmp_path):
    now = [1_000_000.0]
    cache = FileCromaCache(tmp_path, clock=lambda: now[0])
    cache.put("/x", {"a": 1}, {"r": 1})
    assert cache.get("/x", {"a": 1}, 100) == {"r": 1}
    now[0] += 8 * 24 * 3600
    assert cache.get("/x", {"a": 1}, 7 * 24 * 3600) is None


def test_per_endpoint_budget_per_run(tmp_path, _registry):
    tb, *_ = make_toolbox(tmp_path, _registry)
    ep = "/cl/leychile/norms-search/v1"
    unlimited = Budget()
    for q in "abcde":
        run(tb._croma.call(ep, {"query": q}, unlimited))
    limited = Budget(per_endpoint=3)
    for q in "abc":
        run(tb._croma.call(ep, {"query": f"l{q}"}, limited))
    with pytest.raises(ToolError, match="Presupuesto"):
        run(tb._croma.call(ep, {"query": "ld"}, limited))


# --- traza sin secretos ---------------------------------------------------------------------------

def test_trace_has_no_secrets(tmp_path, _registry):
    tb, *_ = make_toolbox(tmp_path, _registry, FakeTransport(fail=True))
    state = RunState()
    call = ToolCall("1", "croma_call", {"endpoint": "/cl/leychile/norms-search/v1",
                                        "params": {"query": f"x {SECRET}"}, "authorization": f"Bearer {SECRET}"})
    body = run(tb.run(call, Budget(), state))  # el transporte falla con un Bearer en el mensaje
    dump = json.dumps(state.trace) + body
    assert SECRET not in dump and "Bearer sk" not in dump and '"authorization"' not in dump
    entry = state.trace[0]
    assert entry["ok"] is False and set(entry) == {"tool", "args", "ok", "resumen", "ms"}
    assert redact({"token": "x", "api_key": "y", "n": 1}) == {"n": 1}


def test_fetch_outside_registry_rejected_and_read(tmp_path, _registry):
    tb, _, _, fetcher = make_toolbox(tmp_path, _registry)
    state = RunState()
    bad = json.loads(run(tb.run(ToolCall("1", "fetch_document", {"url": "https://evil.example.com/a.pdf"}), Budget(), state)))
    assert "error" in bad and not fetcher.urls
    ok = json.loads(run(tb.run(ToolCall("2", "fetch_document", {"url": "https://www.mop.gob.cl/a.pdf"}), Budget(), state)))
    rd = json.loads(run(tb.run(ToolCall("3", "read_document", {"doc_id": ok["doc_id"]}), Budget(), state)))
    assert rd["paginas_totales"] == 2 and [t["tool"] for t in state.trace] == ["fetch_document"] * 2 + ["read_document"]


# --- bucle agente ----------------------------------------------------------------------------------

class ScriptedModel:
    model_name = "scripted"

    def __init__(self, turns: list[AssistantTurn], delay: float = 0.0) -> None:
        self.turns, self.delay, self.calls = list(turns), delay, []

    async def chat(self, messages, tools):
        self.calls.append((len(messages), tools is not None))
        if self.delay:
            await asyncio.sleep(self.delay)
        return self.turns.pop(0) if self.turns else AssistantTurn(content="")


def make_use_case(tmp_path, registry, model, **kw):
    tb, transport, *_ = make_toolbox(tmp_path, registry)
    repo = JsonCaseRepository(REPO_ROOT / "cases")
    uc = GatherEvidenceUseCase(
        model=model, toolbox=tb, case_repo=repo, project_repo=None,
        pack_store=JsonEvidencePackStore(tmp_path / "packs"), prompts=default_library(), **kw,
    )
    return uc, transport


def tc(i, name, **args):
    return ToolCall(f"c{i}", name, args)


def test_agent_builds_pack_and_degrades_invented_urls(tmp_path, _registry):
    final = json.dumps({"items": [
        {"titulo": "Ley 20.958", "organismo": "BCN", "url": "https://www.bcn.cl/leychile/navegar?idNorma=1",
         "fecha": "2016", "tipo": "norma", "status": "publicado", "extracto": "x" * 900},
        {"titulo": "Inventado", "organismo": "MOP", "url": "https://www.mop.gob.cl/inventado.pdf",
         "tipo": "estudio", "status": "publicado", "extracto": "no existe"},
    ], "no_encontrado": ["aforos UOCT"], "resumen": "ok"})
    model = ScriptedModel([
        AssistantTurn(tool_calls=(tc(1, "croma_call", endpoint="/cl/leychile/norms-search/v1", params={"query": "ley 20958"}),)),
        AssistantTurn(content="```json\n" + final + "\n```"),
    ])
    uc, transport = make_use_case(tmp_path, _registry, model)
    pack = run(uc.execute(case_id="costanera_nueva_tajamar"))
    assert isinstance(pack, EvidencePack) and len(transport.calls) == 1
    good, bad = pack.items
    assert good.status == "publicado" and len(good.extracto) <= 400 and good.url
    assert bad.status == "supuesto" and bad.url == ""
    assert pack.no_encontrado == ("aforos UOCT",) and pack.traza[0]["tool"] == "croma_call"
    assert any("degradados" in w for w in pack.advertencias)
    assert JsonEvidencePackStore(tmp_path / "packs").get(pack.id) is not None


def test_agent_step_budget_forces_final_without_tools(tmp_path, _registry):
    loop = [AssistantTurn(tool_calls=(tc(i, "list_organismos", tema="vialidad"),)) for i in range(20)]
    model = ScriptedModel(loop)
    uc, _ = make_use_case(tmp_path, _registry, model, max_steps=4)
    pack = run(uc.execute(case_id="costanera_nueva_tajamar"))
    assert len(model.calls) <= 4 and model.calls[-1][1] is False  # último paso sin herramientas
    assert pack.items == () and pack.no_encontrado


def test_agent_total_timeout(tmp_path, _registry):
    model = ScriptedModel([AssistantTurn(content='{"items":[]}')], delay=1.0)
    uc, _ = make_use_case(tmp_path, _registry, model, timeout_s=0.2)
    pack = run(uc.execute(case_id="costanera_nueva_tajamar"))
    assert pack.items == () and any("Tiempo" in w for w in pack.advertencias)


def test_agent_croma_per_endpoint_limit_in_run(tmp_path, _registry):
    calls = tuple(tc(i, "croma_call", endpoint="/cl/leychile/norms-search/v1", params={"query": f"q{i}"}) for i in range(4))
    uc_free, transport_free = make_use_case(
        tmp_path / "free", _registry,
        ScriptedModel([AssistantTurn(tool_calls=calls), AssistantTurn(content='{"items":[],"no_encontrado":["x"]}')]),
    )
    pack_free = run(uc_free.execute(case_id="costanera_nueva_tajamar"))
    assert len(transport_free.calls) == 4 and [t["ok"] for t in pack_free.traza] == [True, True, True, True]

    uc_lim, transport_lim = make_use_case(
        tmp_path / "lim", _registry,
        ScriptedModel([AssistantTurn(tool_calls=calls), AssistantTurn(content='{"items":[],"no_encontrado":["x"]}')]),
        per_endpoint=3,
    )
    pack_lim = run(uc_lim.execute(case_id="costanera_nueva_tajamar"))
    assert len(transport_lim.calls) == 3 and [t["ok"] for t in pack_lim.traza] == [True, True, True, False]


def test_cl_endpoints_get_official_portal_url(tmp_path, _registry):
    tb, *_ = make_toolbox(tmp_path, _registry, FakeTransport({"stops": [{"code": "PC1"}]}))
    state = RunState()
    run(tb.run(tc(1, "croma_call", endpoint="/cl/red-movilidad/stops-search/v1", params={"latitude": -33.4, "longitude": -70.6}), Budget(), state))
    assert "https://www.red.cl/planifica-tu-viaje/cuando-llega/" in state.seen_urls


def test_advertencia_de_modelo_caido_sale_redactada(tmp_path, _registry):
    """El error del modelo puede traer un token en el cuerpo de la respuesta: la advertencia al cliente va redactada."""
    from digital_twin.domain.errors import ExternalIntegrationError

    class Boom:
        model_name = "boom"

        async def chat(self, messages, tools):
            raise ExternalIntegrationError("Inkling devolvió HTTP 401: Authorization: Bearer abc123xyz-secreto")

    uc, _ = make_use_case(tmp_path, _registry, Boom())
    pack = run(uc.execute(case_id="costanera_nueva_tajamar"))
    texto = " ".join(pack.advertencias)
    assert "Modelo no disponible" in texto and "abc123xyz" not in texto
