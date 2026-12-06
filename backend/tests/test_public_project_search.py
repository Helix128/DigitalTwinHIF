"""Pruebas para búsqueda pública de proyectos (Croma/MOP) y extracción enriquecida de ProjectDraft."""

from __future__ import annotations

import asyncio
import pytest

from digital_twin.application.data_agent import CromaGateway, CromaResponse
from digital_twin.application.documents import DraftProjectFromDocumentsUseCase, ReadDocumentUseCase
from digital_twin.application.project_search import (
    VERIFIED_MOP_CATALOG,
    PreviewPublicDocumentUseCase,
    SearchPublicProjectsUseCase,
    _extract_work_title,
    classify_public_hit,
)
from digital_twin.domain.documents import DocumentExtract, SourceDocument
from digital_twin.domain.errors import DomainValidationError, ExternalIntegrationError
from digital_twin.infrastructure.documents.models import HybridOcrAdapter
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


def test_verified_catalog_has_preclassification_and_never_alta() -> None:
    by_url = {h.url: h for h in VERIFIED_MOP_CATALOG}
    ds318 = next(h for h in VERIFIED_MOP_CATALOG if "318" in h.title)
    assert ds318.doc_category == "obra_proyecto"
    assert ds318.is_specific_work is True
    assert ds318.simulability == "parcial"

    manual = next(h for h in VERIFIED_MOP_CATALOG if "Manual de Carreteras" in h.title)
    assert manual.doc_category == "normativa_manual"
    assert manual.is_specific_work is False
    assert manual.simulability == "solo_referencia"

    sea = next(h for h in VERIFIED_MOP_CATALOG if h.source == "sea")
    assert sea.doc_category == "estudio_impacto"
    assert sea.simulability is None

    assert all(h.simulability != "alta" for h in by_url.values())


def test_classify_public_hit_conservative_rules() -> None:
    # Obra vial específica -> parcial
    cat, spec, sim, _ = classify_public_hit(
        "Mejoramiento enlace Costanera Norte", "Ampliación de tercera pista", "", "MOP"
    )
    assert (cat, spec, sim) == ("obra_proyecto", True, "parcial")

    # Manual -> solo_referencia
    cat, spec, sim, _ = classify_public_hit(
        "Manual de Carreteras Volumen 3", "Norma técnica de diseño", "", "Vialidad"
    )
    assert (cat, spec, sim) == ("normativa_manual", False, "solo_referencia")

    # Acto contractual/costos -> administrativo_otro + solo_referencia
    cat, spec, sim, _ = classify_public_hit(
        "Decreto MOP 110", "Convenio ad referendum por reconocimiento de costos", "", "MOP"
    )
    assert (cat, spec, sim) == ("administrativo_otro", None, "solo_referencia")

    # Decreto ambiguo sin señales suficientes -> None ("Por verificar")
    cat, spec, sim, _ = classify_public_hit(
        "Decreto Supremo N° 420", "Publicación oficial del Ministerio de Obras Públicas", "", "MOP"
    )
    assert (cat, spec, sim) == (None, None, None)


class _StubWebSearch:
    def __init__(self, rows: list[dict] | None = None, fail: bool = False) -> None:
        self._rows = rows or []
        self._fail = fail

    async def search(self, query: str, *, limit: int = 20) -> list[dict]:
        if self._fail:
            raise ExternalIntegrationError("Firecrawl HTTP 503")
        return self._rows


class _StubWebPreview:
    def __init__(self, data: dict | None = None, fail: bool = False) -> None:
        self._data = data or {}
        self._fail = fail

    async def scrape(self, url: str) -> dict:
        if self._fail:
            raise ExternalIntegrationError("Firecrawl scrape timeout")
        return self._data


def test_search_public_with_firecrawl_unified_multi_organism() -> None:
    ws = _StubWebSearch(
        [
            {
                "title": "Proyecto Mejoramiento Enlace Costanera",
                "url": "https://concesiones.mop.gob.cl/proyectos/costanera-centro.pdf",
                "description": "Ficha oficial del proyecto vial MOP.",
            },
            {
                "title": "DIA Ampliación Acceso Norte",
                "url": "https://seia.sea.gob.cl/expediente/ficha123.pdf",
                "description": "EISTU y mitigaciones viales declaradas.",
            },
            {
                "title": "Sitio no permitido",
                "url": "https://sitio-random.example.com/obra.pdf",
                "description": "Debe filtrarse.",
            },
        ]
    )
    res = asyncio.run(SearchPublicProjectsUseCase(croma=None, web_search=ws).execute("Costanera", limit=20))
    assert res.mode == "firecrawl"
    urls = [h.url for h in res.hits]
    assert "https://concesiones.mop.gob.cl/proyectos/costanera-centro.pdf" in urls
    assert "https://seia.sea.gob.cl/expediente/ficha123.pdf" in urls
    assert all("sitio-random.example.com" not in u for u in urls)


def test_search_public_firecrawl_error_falls_back_to_catalog() -> None:
    ws = _StubWebSearch(fail=True)
    res = asyncio.run(SearchPublicProjectsUseCase(croma=None, web_search=ws).execute("Tajamar 318"))
    assert res.mode == "catalogo_verificado"
    assert any("318" in h.title for h in res.hits)


def test_preview_public_document_rejects_unverified_domain() -> None:
    uc = PreviewPublicDocumentUseCase(web_preview=None)
    with pytest.raises(DomainValidationError):
        asyncio.run(uc.execute("https://ejemplo-no-oficial.com/doc.pdf"))


def test_preview_public_document_extracts_summary_and_linked_pdfs() -> None:
    wp = _StubWebPreview(
        {
            "metadata": {"title": "Ficha Programa Santiago Centro-Oriente"},
            "markdown": (
                "Proyecto vial en eje Andrés Bello y Nueva Tajamar.\n"
                "Ver [Anexo Tránsito](https://concesiones.mop.gob.cl/uploads/anexo-transito.pdf)."
            ),
            "links": [
                "https://concesiones.mop.gob.cl/uploads/Decreto-318.pdf",
                "https://sitio-externo.com/otro.pdf",
                "https://concesiones.mop.gob.cl/pagina-html",
            ],
        }
    )
    preview = asyncio.run(
        PreviewPublicDocumentUseCase(web_preview=wp).execute(
            "https://concesiones.mop.gob.cl/proyectos/santiago-centro-oriente"
        )
    )
    assert preview.mode == "firecrawl"
    assert preview.organismo == "MOP Concesiones"
    assert "Andrés Bello" in preview.summary
    pdf_urls = [p.url for p in preview.linked_pdfs]
    assert "https://concesiones.mop.gob.cl/uploads/Decreto-318.pdf" in pdf_urls
    assert "https://concesiones.mop.gob.cl/uploads/anexo-transito.pdf" in pdf_urls
    assert all("sitio-externo.com" not in u and not u.endswith("pagina-html") for u in pdf_urls)


def test_preview_public_document_without_adapter_returns_metadata_mode() -> None:
    preview = asyncio.run(
        PreviewPublicDocumentUseCase(web_preview=None).execute(
            "https://concesiones.mop.gob.cl/uploads/sites/4/2025/01/Decreto-Supremo-N%C2%B0-318-2013.pdf"
        )
    )
    assert preview.mode == "metadata"
    assert preview.is_pdf is True
    assert preview.organismo == "MOP Concesiones"


def test_search_filters_noise_and_classifies_urban_inmobiliario() -> None:
    ws = _StubWebSearch(
        [
            {
                "title": "1ª Comisaría de Iquique",
                "url": "https://repositoriodirplan.mop.gob.cl/biblioteca/items/123",
                "description": "Fotografía histórica.",
            },
            {
                "title": "Cambio de representante legal",
                "url": "https://seia.sea.gob.cl/archivos/RE_15_1.PDF",
                "description": "Representante legal en Iquique.",
            },
            {
                "title": "Expediente Condominio Torres de Huayquique II",
                "url": "https://seia.sea.gob.cl/archivos/ORD_N_151_Torres_206.pdf",
                "description": "Proyecto inmobiliario en Iquique.",
            },
        ]
    )
    res = asyncio.run(SearchPublicProjectsUseCase(croma=None, web_search=ws).execute("Iquique", limit=10))
    urls = [h.url for h in res.hits]
    assert "https://repositoriodirplan.mop.gob.cl/biblioteca/items/123" not in urls
    assert "https://seia.sea.gob.cl/archivos/RE_15_1.PDF" not in urls
    hit = next(h for h in res.hits if "ORD_N_151_Torres" in h.url)
    assert hit.doc_category == "obra_proyecto"
    assert hit.simulability == "parcial"


def test_extract_work_title_prefers_real_project_name() -> None:
    assert (
        _extract_work_title(
            "Servicio de Evaluación Ambiental",
            'Expediente del Proyecto "Condominio Torres de Huayquique II" en Iquique.',
            "https://seia.sea.gob.cl/archivos/ORD_N_151_Torres_206.pdf",
        )
        == "Condominio Torres de Huayquique II"
    )
    assert (
        _extract_work_title(
            "23-05-2024 15:45:56:277 UTC -04:00 Razón: Firma realizada",
            'Adenda DIA “Mejoramiento Eje Nueva Tajamar” en Providencia.',
            "https://firma.sea.gob.cl/publicaciones/123",
        )
        == "Mejoramiento Eje Nueva Tajamar"
    )
    assert (
        _extract_work_title(
            "Teleférico Bicentenario - Dirección General de Concesiones |",
            "",
            "https://concesiones.mop.gob.cl/project/teleferico-bicentenario/",
        )
        == "Teleférico Bicentenario"
    )


def test_search_excludes_reference_manuals_when_works_exist() -> None:
    ws = _StubWebSearch(
        [
            {
                "title": "Manual de Carreteras Volumen 3",
                "url": "https://vialidad.mop.gob.cl/manual-carreteras.pdf",
                "description": "Normativa técnica general.",
            },
            {
                "title": "Concesión Alternativas de Acceso a Iquique",
                "url": "https://concesiones.mop.gob.cl/project/acceso-iquique.pdf",
                "description": "Mejoramiento a doble calzada de acceso a Iquique.",
            },
        ]
    )
    res = asyncio.run(SearchPublicProjectsUseCase(croma=None, web_search=ws).execute("Iquique", limit=10))
    assert all(h.simulability != "solo_referencia" for h in res.hits)
    assert any("Acceso a Iquique" in h.title for h in res.hits)


def test_search_filters_letterheads_and_preserves_mop_seia_interleave() -> None:
    ws = _StubWebSearch(
        [
            {
                "title": "Ilustre Municipalidad de Iquique",
                "url": "https://seia.sea.gob.cl/archivos/97_IMI.pdf",
                "description": "Oficina de Partes. Edificio Ex Aduana Teléfono (56-57) 514505 Fax: (56-57) 514583.",
            },
            {
                "title": "ANEXO 2-2 CARACTERIZACIÓN DE CALIDAD DEL AIRE",
                "url": "https://seia.sea.gob.cl/archivos/anexo_aire.pdf",
                "description": "Estaciones de monitoreo.",
            },
            {
                "title": "Concesión Alternativas de Acceso a Iquique",
                "url": "https://concesiones.mop.gob.cl/project/acceso-iquique.pdf",
                "description": "Mejoramiento a doble calzada de acceso a Iquique.",
            },
            {
                "title": "Construcción de edificio Maestranza",
                "url": "https://seia.sea.gob.cl/archivos/ORD_25_186.pdf",
                "description": 'DIA del proyecto "Construcción de edificio Maestranza".',
            },
        ]
    )
    res = asyncio.run(SearchPublicProjectsUseCase(croma=None, web_search=ws).execute("Iquique", limit=10))
    urls = [h.url for h in res.hits]
    assert "https://seia.sea.gob.cl/archivos/97_IMI.pdf" not in urls
    assert "https://seia.sea.gob.cl/archivos/anexo_aire.pdf" not in urls
    assert urls.index("https://concesiones.mop.gob.cl/project/acceso-iquique.pdf") < urls.index(
        "https://seia.sea.gob.cl/archivos/ORD_25_186.pdf"
    )


class _StubUrlHealth:
    def __init__(self, dead_urls: set[str]) -> None:
        self._dead = dead_urls

    async def is_alive(self, url: str) -> bool:
        return url not in self._dead


def test_search_filters_broken_pdf_urls_when_health_checker_enabled() -> None:
    ws = _StubWebSearch(
        [
            {
                "title": "Construcción de edificio Maestranza",
                "url": "https://seia.sea.gob.cl/archivos/ORD_25_186.pdf",
                "description": "DIA edificio.",
            },
            {
                "title": "Condominio Torres de Huayquique II",
                "url": "https://seia.sea.gob.cl/archivos/vivo.pdf",
                "description": "Condominio en Iquique.",
            },
            {
                "title": "Concesión Alternativas de Acceso a Iquique",
                "url": "https://concesiones.mop.gob.cl/project/acceso-iquique/",
                "description": "Mejoramiento acceso.",
            },
        ]
    )
    uh = _StubUrlHealth({"https://seia.sea.gob.cl/archivos/ORD_25_186.pdf"})
    res = asyncio.run(
        SearchPublicProjectsUseCase(croma=None, web_search=ws, url_health=uh).execute("Iquique", limit=10)
    )
    urls = [h.url for h in res.hits]
    assert "https://seia.sea.gob.cl/archivos/ORD_25_186.pdf" not in urls
    assert "https://seia.sea.gob.cl/archivos/vivo.pdf" in urls
    assert "https://concesiones.mop.gob.cl/project/acceso-iquique/" not in urls  # sin PDF: se descarta


def test_preview_filters_dead_linked_pdfs() -> None:
    wp = _StubWebPreview(
        {
            "metadata": {"title": "Concesión Alternativas de Acceso a Iquique"},
            "markdown": "Ficha oficial de concesión vial.",
            "links": [
                "https://concesiones.mop.gob.cl/uploads/bases-vivas.pdf",
                "https://concesiones.mop.gob.cl/uploads/enlace-roto.pdf",
            ],
        }
    )
    uh = _StubUrlHealth({"https://concesiones.mop.gob.cl/uploads/enlace-roto.pdf"})
    preview = asyncio.run(
        PreviewPublicDocumentUseCase(web_preview=wp, url_health=uh).execute(
            "https://concesiones.mop.gob.cl/project/acceso-iquique/"
        )
    )
    pdf_urls = [p.url for p in preview.linked_pdfs]
    assert pdf_urls == ["https://concesiones.mop.gob.cl/uploads/bases-vivas.pdf"]


class _SpyMistralOcr:
    model_name = "mistral-ocr-latest"

    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]:
        self.calls.append((content_type, filename))
        return ["Texto OCR Mistral"]


def test_hybrid_ocr_skips_mistral_on_digital_pdf_and_calls_on_images_or_scans(monkeypatch) -> None:
    spy = _SpyMistralOcr()
    hybrid = HybridOcrAdapter(spy)  # type: ignore[arg-type]

    monkeypatch.setattr(
        "digital_twin.infrastructure.documents.models._extract_native_pdf_pages",
        lambda _b: ["Página 1 digital con suficiente contenido de tránsito."],
    )
    pages_digital = asyncio.run(hybrid.read(b"%PDF-digital", "application/pdf", "digital.pdf"))
    assert pages_digital == ["Página 1 digital con suficiente contenido de tránsito."]
    assert spy.calls == []

    monkeypatch.setattr(
        "digital_twin.infrastructure.documents.models._extract_native_pdf_pages",
        lambda _b: None,
    )
    pages_scan = asyncio.run(hybrid.read(b"%PDF-scan", "application/pdf", "scan.pdf"))
    pages_img = asyncio.run(hybrid.read(b"PNG", "image/png", "plano.png"))
    assert pages_scan == ["Texto OCR Mistral"]
    assert pages_img == ["Texto OCR Mistral"]
    assert spy.calls == [("application/pdf", "scan.pdf"), ("image/png", "plano.png")]


class _FakeToolCall:
    def __init__(self, cid: str, name: str, arguments: dict) -> None:
        self.id = cid
        self.name = name
        self.arguments = arguments


class _FakeAssistantTurn:
    def __init__(self, content: str = "", tool_calls: tuple = ()) -> None:
        self.content = content
        self.tool_calls = tool_calls


class _StubToolModel:
    model_name = "inkling-2-mini"

    def __init__(self, turns: list[_FakeAssistantTurn], fail: bool = False) -> None:
        self._turns = list(turns)
        self._fail = fail
        self.calls = 0

    async def chat(self, messages: list[dict], tools: list[dict] | None) -> _FakeAssistantTurn:
        self.calls += 1
        if self._fail:
            raise ExternalIntegrationError("Inkling timeout")
        return self._turns.pop(0)


def test_project_draft_iterative_grep_extracts_deep_pages_and_costos() -> None:
    import json

    doc = SourceDocument(
        id="doc60",
        title="Bases Concesión Iquique.pdf",
        url="https://concesiones.mop.gob.cl/uploads/iquique.pdf",
        organismo="MOP",
        source="mop",
        fetched_at="2026-12-06T00:00:00Z",
        status="publicado",
        sha256="xyz",
    )
    pages = [f"Página de relleno número {i}." for i in range(1, 61)]
    pages[17] = "Ubicación: Ruta 16 Acceso Sur Km 12,5 en la comuna de Alto Hospicio."
    pages[41] = "El presupuesto oficial de inversión estimado asciende a UF 3.500.000."
    pages[54] = (
        "Horizonte de concesión 35 años, rango horario punta mañana 07:30-09:30, "
        "tasa de ocupación 1,45 pax/veh."
    )

    tool_turns = [
        _FakeAssistantTurn(
            tool_calls=(
                _FakeToolCall("c1", "grep_documents", {"pattern": r"ubicaci|comuna"}),
                _FakeToolCall("c2", "grep_documents", {"pattern": r"presupuesto|UF|inversi"}),
            )
        ),
        _FakeAssistantTurn(
            tool_calls=(
                _FakeToolCall("c3", "read_pages", {"doc_id": "doc60", "start_page": 55, "end_page": 55}),
            )
        ),
        _FakeAssistantTurn(
            content=json.dumps(
                {
                    "nombre": {"valor": "Bases Concesión Iquique", "doc_id": "doc60", "page": 1},
                    "ubicacion": {"valor": "Ruta 16 Acceso Sur Km 12,5", "doc_id": "doc60", "page": 18},
                    "comuna": {"valor": "Alto Hospicio", "doc_id": "doc60", "page": 18},
                    "rango_horario": {"valor": "punta mañana 07:30-09:30", "doc_id": "doc60", "page": 55},
                    "horizonte": {"valor": "35 años", "doc_id": "doc60", "page": 55},
                    "costos": [{"valor": "UF 3.500.000", "doc_id": "doc60", "page": 42}],
                    "supuestos_clave": [{"valor": "tasa de ocupación 1,45 pax/veh", "doc_id": "doc60", "page": 55}],
                }
            )
        ),
    ]
    tool_model = _StubToolModel(tool_turns)
    uc = DraftProjectFromDocumentsUseCase(
        ReadDocumentUseCase(_MemoryDocStore(doc, pages), _StubOcr()),
        _StubTextModel({}),
        tool_model=tool_model,
    )
    draft, _ = asyncio.run(uc.execute(["doc60"]))
    assert tool_model.calls == 3
    assert draft.ubicacion is not None and draft.ubicacion.status == "publicado"
    assert draft.ubicacion.citation is not None and draft.ubicacion.citation.page == 18
    assert draft.comuna is not None and draft.comuna.value == "Alto Hospicio"
    assert len(draft.costos) == 1 and draft.costos[0].value == "UF 3.500.000"
    assert draft.costos[0].status == "publicado" and draft.costos[0].citation.page == 42
    assert draft.horizonte is not None and draft.horizonte.status == "publicado"
    assert draft.supuestos_clave[0].status == "publicado"


def test_project_draft_tool_model_failure_falls_back_to_complete_json() -> None:
    doc = SourceDocument(
        id="doc1",
        title="Fallback.pdf",
        url="https://concesiones.mop.gob.cl/uploads/fallback.pdf",
        organismo="MOP",
        source="mop",
        fetched_at="2026-12-06T00:00:00Z",
        status="publicado",
        sha256="fb",
    )
    pages = ["Proyecto Enlace Tajamar en Providencia con inversión UF 120.000."]
    fallback_payload = {
        "nombre": {"valor": "Enlace Tajamar", "doc_id": "doc1", "page": 1},
        "costos": [{"valor": "UF 120.000", "doc_id": "doc1", "page": 1}],
    }
    uc = DraftProjectFromDocumentsUseCase(
        ReadDocumentUseCase(_MemoryDocStore(doc, pages), _StubOcr()),
        _StubTextModel(fallback_payload),
        tool_model=_StubToolModel([], fail=True),
    )
    draft, _ = asyncio.run(uc.execute(["doc1"]))
    assert draft.nombre is not None and draft.nombre.value == "Enlace Tajamar"
    assert len(draft.costos) == 1 and draft.costos[0].status == "publicado"


# --- Descarte sin PDF + enriquecimiento Inkling ---------------------------------------------------

from digital_twin.application.documents import DownloadedFile
from digital_twin.application.project_search import PublicProjectHit
from digital_twin.application.public_hit_enrichment import EnrichPublicHitsUseCase


def test_search_discards_hits_without_pdf_but_keeps_extensionless_sea_pdf() -> None:
    ws = _StubWebSearch(
        [
            {"title": "Ficha concesión Acceso Norte", "url": "https://concesiones.mop.gob.cl/project/acceso-norte/",
             "description": "Mejoramiento acceso."},
            {"title": "Condominio Las Torres", "url": "https://firma.sea.gob.cl/publicaciones/2025/11/05/1762_99",
             "description": "Condominio."},
        ]
    )
    res = asyncio.run(SearchPublicProjectsUseCase(croma=None, web_search=ws).execute("acceso", limit=10))
    assert res.hits and all(h.is_pdf for h in res.hits)
    assert "https://firma.sea.gob.cl/publicaciones/2025/11/05/1762_99" in [h.url for h in res.hits]


class _PdfFetcher:
    async def download(self, url: str, *, max_bytes: int) -> DownloadedFile:
        return DownloadedFile(b"%PDF-1.4", "application/pdf", url)


class _TextOcr:
    model_name = "stub-ocr"

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]:
        return ["Mejoramiento Acceso Norte a Iquique. Se amplía a 3 pistas."]


class _RankingModel:
    model_name = "inkling-2-mini"

    def __init__(self, fail_rank: bool = False) -> None:
        self.reads: list[str] = []
        self._fail_rank = fail_rank

    async def complete_json(self, system: str, user: str) -> dict:
        if "scores" in system:
            if self._fail_rank:
                raise ExternalIntegrationError("down")
            return {"scores": [{"i": 0, "score": 1}, {"i": 1, "score": 9}]}
        self.reads.append(user)
        return {"titulo": "Mejoramiento Acceso Norte", "descripcion": "Amplía a 3 pistas y 40 km."}


def _hits() -> list[PublicProjectHit]:
    mk = lambda n, t: PublicProjectHit(title=t, url=f"https://concesiones.mop.gob.cl/{n}.pdf", organismo="MOP",
                                       snippet="", is_pdf=True, source="mop")
    return [mk("a", "Manual de seguridad"), mk("b", "Mejoramiento Acceso Norte")]


def test_enrich_reads_only_top_k_and_drops_invented_numbers() -> None:
    model = _RankingModel()
    res = asyncio.run(EnrichPublicHitsUseCase(model, _PdfFetcher(), _TextOcr(), top_k=1).execute(_hits(), "acceso"))
    by_url = {r.url.rsplit("/", 1)[-1]: r for r in res}
    assert by_url["b.pdf"].read and by_url["b.pdf"].ai_title == "Mejoramiento Acceso Norte"
    assert by_url["b.pdf"].ai_summary == ""  # "40" no aparece en el PDF
    assert not by_url["a.pdf"].read and len(model.reads) == 1


def test_enrich_falls_back_to_keywords_when_inkling_ranking_fails() -> None:
    model = _RankingModel(fail_rank=True)
    res = asyncio.run(EnrichPublicHitsUseCase(model, _PdfFetcher(), _TextOcr(), top_k=1).execute(_hits(), "acceso"))
    assert [r.read for r in res] == [False, True]  # "manual" penalizado por keywords
