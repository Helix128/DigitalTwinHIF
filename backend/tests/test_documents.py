"""Documentos: whitelist, tamaño, citas, números no citados y pipeline. Sin red."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from digital_twin.application.documents import (
    MAX_DOCUMENT_BYTES,
    DownloadedFile,
    DraftProjectFromDocumentsUseCase,
    FetchDocumentUseCase,
    IngestUploadUseCase,
    ReadDocumentUseCase,
    validate_document_url,
)
from digital_twin.domain.errors import DomainValidationError
from digital_twin.infrastructure.documents.file_store import FileDocumentStore
from digital_twin.infrastructure.documents.firecrawl_client import FirecrawlAdapter
from digital_twin.infrastructure.documents.http_fetcher import HttpDocumentFetcher
from digital_twin.interfaces.http import app as app_module
from digital_twin.interfaces.http import routes_documents as rd

URL = "https://concesiones.mop.gob.cl/uploads/x/Bases.pdf"


class FakeFetcher:
    def __init__(self, content: bytes = b"%PDF-1.4 x", ctype: str = "application/pdf") -> None:
        self.file = DownloadedFile(content, ctype, URL)

    async def download(self, url: str, *, max_bytes: int) -> DownloadedFile:
        return self.file


class FakeOcr:
    model_name = "ocr-fake"

    def __init__(self, pages: list[str]) -> None:
        self.pages = pages

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]:
        return self.pages


class FakeText:
    model_name = "text-fake"

    def __init__(self, out: dict[str, Any]) -> None:
        self.out = out

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        return self.out


def _fetch(tmp_path: Path, **kw: Any):
    store = FileDocumentStore(tmp_path)
    doc = asyncio.run(FetchDocumentUseCase(FakeFetcher(**kw), store).execute(URL))
    return store, doc


@pytest.mark.parametrize(
    "url",
    ["http://concesiones.mop.gob.cl/a.pdf", "https://evil.com/a.pdf",
     "https://mop.gob.cl.evil.com/a.pdf", "https://user@mop.gob.cl/a.pdf"],
)
def test_whitelist_rejects(url: str) -> None:
    with pytest.raises(DomainValidationError):
        validate_document_url(url)


def test_whitelist_accepts_subdomain() -> None:
    assert validate_document_url("https://seia.sea.gob.cl/x") == "seia.sea.gob.cl"
    assert validate_document_url("https://www.mop.gob.cl/x") == "www.mop.gob.cl"


def test_fetch_ok_is_publicado_with_sha(tmp_path: Path) -> None:
    store, doc = _fetch(tmp_path)
    assert doc.status == "publicado" and doc.source == "mop" and len(doc.sha256) == 64
    assert store.get(doc.id) is not None


def test_recent_documents_lists_cached_files_and_endpoint(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    store, doc = _fetch(tmp_path)
    monkeypatch.setattr(rd, "get_store", lambda: store)
    response = TestClient(app_module.create_app()).get("/api/documents/recent")
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["documents"]] == [doc.id]


def test_fetch_rejects_content_type_and_size(tmp_path: Path) -> None:
    with pytest.raises(DomainValidationError):
        _fetch(tmp_path, ctype="text/html")
    with pytest.raises(DomainValidationError):
        _fetch(tmp_path, content=b"x" * (MAX_DOCUMENT_BYTES + 1))


def test_http_fetcher_size_limit_and_redirect_whitelist() -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/redir":
            return httpx.Response(302, headers={"location": "https://evil.com/a.pdf"})
        return httpx.Response(200, content=b"x" * 100, headers={"content-type": "application/pdf"})

    f = HttpDocumentFetcher(transport=httpx.MockTransport(handler))
    with pytest.raises(DomainValidationError):
        asyncio.run(f.download("https://mop.gob.cl/big.pdf", max_bytes=10))
    with pytest.raises(DomainValidationError):
        asyncio.run(f.download("https://mop.gob.cl/redir", max_bytes=1000))
    ok = asyncio.run(f.download("https://mop.gob.cl/a.pdf", max_bytes=1000))
    assert len(ok.content) == 100


def test_download_cache_revalidates_and_respects_limits(tmp_path: Path) -> None:
    requests = []

    def handler(req: httpx.Request) -> httpx.Response:
        requests.append(req)
        if req.headers.get("if-none-match") == '"v1"':
            return httpx.Response(304, headers={"cache-control": "max-age=60"})
        return httpx.Response(200, content=b"%PDF-1", headers={
            "content-type": "application/pdf", "cache-control": "max-age=0", "etag": '"v1"',
        })

    def fetcher():
        return HttpDocumentFetcher(transport=httpx.MockTransport(handler), cache_dir=tmp_path)

    assert asyncio.run(fetcher().download(URL, max_bytes=100)).content == b"%PDF-1"
    assert asyncio.run(fetcher().download(URL, max_bytes=100)).content == b"%PDF-1"
    assert asyncio.run(fetcher().download(URL, max_bytes=100)).content == b"%PDF-1"
    assert len(requests) == 2
    with pytest.raises(DomainValidationError):
        asyncio.run(fetcher().download(URL, max_bytes=1))


def test_download_cache_does_not_store_no_store(tmp_path: Path) -> None:
    calls = []
    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(req)
        return httpx.Response(200, content=b"%PDF", headers={
            "content-type": "application/pdf", "cache-control": "no-store",
        })
    fetcher = HttpDocumentFetcher(transport=httpx.MockTransport(handler), cache_dir=tmp_path)
    for _ in range(2):
        asyncio.run(fetcher.download(URL, max_bytes=100))
    assert len(calls) == 2


def test_firecrawl_search_cache_scoped_by_query_and_credentials(tmp_path: Path, monkeypatch) -> None:
    calls = []

    class FakeClient:
        def __init__(self, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            pass
        async def post(self, url, *, json, headers):
            calls.append((url, json))
            return httpx.Response(200, json={"success": True, "data": [{"url": "https://mop.gob.cl"}]})

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient)
    for key, query in [("a", "obra"), ("a", "obra"), ("a", "ruta"), ("b", "obra")]:
        adapter = FirecrawlAdapter(api_key=key, cache_dir=tmp_path)
        assert asyncio.run(adapter.search(query)) == [{"url": "https://mop.gob.cl"}]
    assert len(calls) == 3


def test_upload_is_supuesto(tmp_path: Path) -> None:
    doc = IngestUploadUseCase(FileDocumentStore(tmp_path)).execute(b"%PDF", "application/pdf", "a.pdf")
    assert doc.status == "supuesto" and doc.source == "upload"


def _draft(tmp_path: Path, raw: dict[str, Any], pages: list[str], **kw: Any):
    store, doc = _fetch(tmp_path, **kw)
    uc = DraftProjectFromDocumentsUseCase(ReadDocumentUseCase(store, FakeOcr(pages)), FakeText(raw))
    draft, _ = asyncio.run(uc.execute([doc.id]))
    return draft, doc


def test_invalid_citations_discarded_and_numbers_checked(tmp_path: Path) -> None:
    store, doc = _fetch(tmp_path)
    pages = ["Acceso Andrés Bello con 3 pistas.", "Demanda 1.200 veh/h en Holanda."]
    raw = {
        "nombre": {"valor": "Costanera", "doc_id": doc.id, "page": 1},
        "ubicacion": {"valor": "Providencia", "doc_id": "nope", "page": 1},
        "accesos": [
            {"valor": "Andrés Bello", "doc_id": doc.id, "page": 1},
            {"valor": "Otro", "doc_id": doc.id, "page": 9},
        ],
        "pistas": [
            {"valor": "3 pistas", "doc_id": doc.id, "page": 1},
            {"valor": "5 pistas", "doc_id": doc.id, "page": 1},
        ],
        "demanda": [{"valor": "1200 veh/h", "doc_id": doc.id, "page": 2}],
    }
    uc = DraftProjectFromDocumentsUseCase(ReadDocumentUseCase(store, FakeOcr(pages)), FakeText(raw))
    d, _ = asyncio.run(uc.execute([doc.id]))
    # "Costanera" no aparece en la página 1: texto sin cifras también debe estar en la página.
    assert d.nombre.status == "supuesto" and d.nombre.citation.page == 1
    assert d.ubicacion.citation is None and d.ubicacion.status == "supuesto"
    assert d.accesos[0].status == "publicado"
    assert d.accesos[1].citation is None and d.accesos[1].status == "supuesto"
    assert d.pistas[0].status == "publicado"
    assert d.pistas[1].citation is not None and d.pistas[1].status == "supuesto"  # 5 no está en p.1
    assert d.demanda[0].status == "publicado"  # 1.200 == 1200


def test_upload_source_never_publicado(tmp_path: Path) -> None:
    store = FileDocumentStore(tmp_path)
    doc = IngestUploadUseCase(store).execute(b"%PDF", "application/pdf", "a.pdf")
    raw = {"nombre": {"valor": "X", "doc_id": doc.id, "page": 1}}
    uc = DraftProjectFromDocumentsUseCase(ReadDocumentUseCase(store, FakeOcr(["X"])), FakeText(raw))
    d, _ = asyncio.run(uc.execute([doc.id]))
    assert d.nombre.status == "supuesto" and d.nombre.citation is not None


def test_http_pipeline_and_errors(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    store, doc = _fetch(tmp_path)
    monkeypatch.setattr(rd, "get_store", lambda: store)
    monkeypatch.setattr(rd, "get_ocr", lambda: FakeOcr(["Texto con 4 pistas"]))
    monkeypatch.setattr(
        rd, "get_text_model",
        lambda: FakeText({"pistas": [{"valor": "4 pistas", "doc_id": doc.id, "page": 1}]}),
    )
    c = TestClient(app_module.create_app())
    r = c.post("/api/ai/project-draft", json={"document_ids": [doc.id], "instrucciones": ""})
    assert r.status_code == 200
    body = r.json()
    assert body["pipeline"] == {"ocr_model": "ocr-fake", "text_model": "text-fake"}
    assert body["draft"]["pistas"][0]["status"] == "publicado"
    assert c.post("/api/ai/project-draft", json={"document_ids": ["0" * 16]}).status_code == 422
    assert c.post("/api/documents/fetch", json={"url": "https://evil.com/a.pdf"}).status_code == 422
    up = c.post("/api/documents/upload", files={"file": ("a.txt", b"hola", "text/plain")})
    assert up.status_code == 422
    up = c.post("/api/documents/upload", files={"file": ("a.pdf", b"%PDF-1", "application/pdf")})
    assert up.status_code == 200 and up.json()["document"]["status"] == "supuesto"


def test_refine_validates_against_graph(monkeypatch: pytest.MonkeyPatch) -> None:
    from digital_twin.application.use_cases import DraftProposalUseCase
    from digital_twin.domain.models import LaneOverride, ProposalPatch
    from digital_twin.interfaces.http import dependencies

    class Drafter:
        def __init__(self, link: str) -> None:
            self.link = link
            self.prompt = ""

        async def draft_from_prompt(self, *, case, user_prompt, pdf_bytes=None, pdf_filename=None):
            self.prompt = user_prompt
            return ProposalPatch("p", "P", "", lane_overrides=(LaneOverride(self.link, 2, None),))

    repo = dependencies.get_case_repository()
    case_id = repo.list_case_ids()[0]
    real = repo.get_case(case_id).network.links[0].id
    body = {"case_id": case_id, "proposal": {"id": "a", "name": "A"}, "instruccion": "más pistas"}
    c = TestClient(app_module.create_app())
    for link, code in ((real, 200), ("tramo_inventado", 422)):
        d = Drafter(link)
        monkeypatch.setattr(dependencies, "get_ai_draft_use_case", lambda d=d: DraftProposalUseCase(repo, d))
        assert c.post("/api/ai/refine-proposal", json=body).status_code == code
        assert "más pistas" in d.prompt


def test_whitelist_conchali_y_aulavirtual_mop() -> None:
    from digital_twin.application.documents import _source_for_host

    assert validate_document_url("https://conchali.cl/prc.pdf") == "conchali.cl"
    assert validate_document_url("https://aulavirtual.mop.gob.cl/a.pdf") == "aulavirtual.mop.gob.cl"
    assert _source_for_host("conchali.cl") == ("municipal", "Municipalidad de Conchalí")
    with pytest.raises(DomainValidationError):
        validate_document_url("https://falsoconchali.cl/x.pdf")


def test_exact_numbers_keep_decimals() -> None:
    from digital_twin.application.documents import exact_numbers_in, text_in_page

    assert exact_numbers_in("1,5") == {"1.5"} != exact_numbers_in("15")
    assert exact_numbers_in("1.200 veh/h") == {"1200"} == exact_numbers_in("1200")
    assert exact_numbers_in("2.300,8") == {"2300.8"}
    assert text_in_page("andres  bello", "Acceso Andrés Bello con 3 pistas.")
