"""Pruebas para búsqueda pública de proyectos (Croma/MOP) y extracción enriquecida de ProjectDraft."""

from __future__ import annotations

import asyncio

from digital_twin.application.data_agent import CromaGateway, CromaResponse
from digital_twin.application.documents import DraftProjectFromDocumentsUseCase, ReadDocumentUseCase
from digital_twin.application.project_search import SearchPublicProjectsUseCase
from digital_twin.domain.documents import DocumentExtract, SourceDocument
from digital_twin.domain.organismo import Organismo


class _MemoryDocStore:
    def __init__(self, doc: SourceDocument, pages: list[str]) -> None:
        self._doc = doc
        self._pages = pages

    def save(self, doc: SourceDocument, content: bytes) -> None:
        self._doc = doc

    def get(self, doc_id: str):
        return (self._doc, b"%PDF-1.4") if doc_id == self._doc.id else None

    def save_extract(self, extract: DocumentExtract) -> None:
        pass

    def get_extract(self, doc_id: str):
        return DocumentExtract(doc_id=doc_id, pages=tuple(self._pages), ocr_model="mistral-ocr-latest")


class _StubOcr:
    model_name = "mistral-ocr-latest"

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]:
        return []


class _StubTextModel:
    model_name = "inkling-2-mini"

    def __init__(self, payload: dict) -> None:
        self._payload = payload

    async def complete_json(self, system: str, user: str) -> dict:
        return self._payload


class _FakeRegistry:
    def all(self) -> list[Organismo]:
        return [
            Organismo(
                id="mop",
                nombre="Ministerio de Obras Públicas",
                sigla="MOP",
                ministerio="MOP",
                dominios=("concesiones.mop.gob.cl", "mop.gob.cl"),
                tipos=("infraestructura",),
                verificado=True,
                notas="",
            )
        ]


class _FakeCache:
    def get(self, endpoint, params, max_age_s):
        return None

    def put(self, endpoint, params, response):
        pass

    def try_reserve(self, endpoint, per_hour, per_day):
        return None

    def release(self, endpoint):
        pass

    def usage(self, endpoint):
        return (0, 0)

    def usage_all(self):
        return {}


class _FakeTransport:
    def __init__(self, results: list[dict]) -> None:
        self._results = results

    async def post(self, endpoint: str, params: dict):
        return CromaResponse(data={"results": self._results}, cache_hit=False)


def test_search_public_offline_matches_verified_mop() -> None:
    uc = SearchPublicProjectsUseCase(croma=None)
    res = asyncio.run(uc.execute("Tajamar 318", organismo="mop", limit=5))
    assert res.mode == "catalogo_verificado"
    assert len(res.hits) >= 1
    assert any("318" in h.title and h.is_pdf for h in res.hits)


def test_search_public_with_croma_filters_unverified_domains() -> None:
    gw = CromaGateway(
        _FakeTransport(
            [
                {
                    "title": "Proyecto Vial Costanera MOP",
                    "url": "https://concesiones.mop.gob.cl/uploads/estudio-costanera.pdf",
                    "snippet": "Estudio oficial MOP",
                },
                {
                    "title": "Blog externo no verificado",
                    "url": "https://ejemplo-no-oficial.com/archivo.pdf",
                    "snippet": "Debe filtrarse",
                },
            ]
        ),
        _FakeCache(),
        _FakeRegistry(),
    )
    res = asyncio.run(SearchPublicProjectsUseCase(croma=gw).execute("Costanera", organismo="mop", limit=5))
    assert res.mode == "croma"
    assert all("ejemplo-no-oficial.com" not in h.url for h in res.hits)
    assert any(h.url == "https://concesiones.mop.gob.cl/uploads/estudio-costanera.pdf" and h.is_pdf for h in res.hits)


def test_project_draft_verifies_rango_horizonte_and_supuestos() -> None:
    doc = SourceDocument(
        id="doc318",
        title="Decreto 318.pdf",
        url="https://concesiones.mop.gob.cl/uploads/318.pdf",
        organismo="MOP",
        source="mop",
        fetched_at="2026-12-06T00:00:00Z",
        status="publicado",
        sha256="abc",
    )
    pages = [
        "En horizonte 2030 y punta mañana 07:30-09:30, se asume tasa de ocupación 1,35 pax/veh en Av. Andrés Bello."
    ]
    payload = {
        "nombre": {"valor": "Mejoramiento Andrés Bello", "doc_id": "doc318", "page": 1},
        "rango_horario": {"valor": "punta mañana 07:30-09:30", "doc_id": "doc318", "page": 1},
        "horizonte": {"valor": "2030", "doc_id": "doc318", "page": 1},
        "supuestos_clave": [
            {"valor": "tasa de ocupación 1,35 pax/veh", "doc_id": "doc318", "page": 1},
            {"valor": "velocidad libre 99 km/h", "doc_id": "doc318", "page": 1},
        ],
    }
    uc = DraftProjectFromDocumentsUseCase(
        ReadDocumentUseCase(_MemoryDocStore(doc, pages), _StubOcr()),
        _StubTextModel(payload),
    )
    draft, docs = asyncio.run(uc.execute(["doc318"]))
    assert len(docs) == 1
    assert draft.rango_horario is not None and draft.rango_horario.status == "publicado"
    assert draft.horizonte is not None and draft.horizonte.status == "publicado"
    assert len(draft.supuestos_clave) == 2
    assert draft.supuestos_clave[0].status == "publicado"
    assert draft.supuestos_clave[1].status == "supuesto"
