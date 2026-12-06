"""Rutas de documentos y asistencia IA (descarga, subida, borrador de proyecto, refinado)."""

from __future__ import annotations

from pathlib import Path

from dataclasses import asdict
from typing import Any

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field

from digital_twin.application.data_agent import CromaGateway
from digital_twin.application.documents import (
    MAX_DOCUMENT_BYTES,
    DocumentFetcherPort,
    DocumentStorePort,
    DraftProjectFromDocumentsUseCase,
    FetchDocumentUseCase,
    IngestUploadUseCase,
    ListRecentDocumentsUseCase,
    OcrPort,
    ReadDocumentUseCase,
    RefineProposalUseCase,
    TextModelPort,
    validate_document_url,
)
from digital_twin.application.public_hit_enrichment import (
    EnrichPublicHitsUseCase,
    enrichment_to_dict,
)
from digital_twin.application.project_search import (
    PreviewPublicDocumentUseCase,
    PublicProjectHit,
    SearchPublicProjectsUseCase,
)
from digital_twin.domain.errors import (
    CaseNotFoundError,
    DomainValidationError,
    ExternalIntegrationError,
)
from digital_twin.domain.models import LaneOverride, ProposalPatch, SignalPhaseOverride
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache
from digital_twin.infrastructure.ai.tools.croma_transport import HttpCromaTransport
from digital_twin.infrastructure.ai.tools.inkling_tool_model import InklingToolModel
from digital_twin.infrastructure.documents.firecrawl_client import FirecrawlAdapter
from digital_twin.infrastructure.documents.file_store import FileDocumentStore
from digital_twin.infrastructure.documents.http_fetcher import (
    HttpDocumentFetcher,
    HttpUrlHealthChecker,
)
from digital_twin.infrastructure.documents.models import (
    HybridOcrAdapter,
    InklingTextModel,
    MistralOcrAdapter,
    MistralTextModel,
)
from digital_twin.infrastructure.ai.prompt_library import default_library
from digital_twin.interfaces.http import dependencies

router = APIRouter()


def get_store() -> DocumentStorePort:
    return FileDocumentStore(Path(dependencies.get_settings().doc_cache_dir))


def get_fetcher() -> DocumentFetcherPort:
    return HttpDocumentFetcher(cache_dir=Path(dependencies.get_settings().doc_cache_dir) / "http")


def get_ocr() -> OcrPort:
    s = dependencies.get_settings()
    return HybridOcrAdapter(MistralOcrAdapter(api_key=s.mistral_api_key, model=s.mistral_ocr_model))


def get_text_model() -> TextModelPort:
    s = dependencies.get_settings()
    if s.inkling_api_key:
        return InklingTextModel(api_key=s.inkling_api_key, base_url=s.inkling_base_url, model=s.inkling_model)
    return MistralTextModel(api_key=s.mistral_api_key, model=s.mistral_model)


def get_draft_tool_model() -> InklingToolModel | None:
    s = dependencies.get_settings()
    if not s.inkling_api_key:
        return None
    return InklingToolModel(api_key=s.inkling_api_key, base_url=s.inkling_base_url, model=s.inkling_model)


def _pipeline(ocr: OcrPort | None, text: TextModelPort | None) -> dict[str, str | None]:
    return {
        "ocr_model": ocr.model_name if ocr else None,
        "text_model": text.model_name if text else None,
    }


class FetchRequest(BaseModel):
    url: str = Field(max_length=2000)


class PublicSearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=200)
    organismo: str = Field(default="todos", max_length=40)
    limit: int = Field(default=20, ge=1, le=20)


class EnrichHit(BaseModel):
    url: str = Field(min_length=8, max_length=2000)
    title: str = Field(default="", max_length=300)
    snippet: str = Field(default="", max_length=600)
    organismo: str = Field(default="", max_length=80)
    simulability: str | None = None


class EnrichRequest(BaseModel):
    query: str = Field(default="", max_length=200)
    hits: list[EnrichHit] = Field(min_length=1, max_length=20)


class PublicPreviewRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


class ProjectDraftRequest(BaseModel):
    document_ids: list[str] = Field(default_factory=list, max_length=25)
    instrucciones: str = Field(default="", max_length=2000)  # compatibilidad: nota opcional; las reglas las arma el sistema
    tipo: str = Field(default="", max_length=80)  # tipo ya elegido (id de catálogo o etiqueta libre)


class RefineRequest(BaseModel):
    case_id: str
    proposal: dict[str, Any]
    instruccion: str = Field(max_length=2000)


def _http(exc: Exception) -> HTTPException:
    if isinstance(exc, CaseNotFoundError):
        return HTTPException(404, str(exc))
    if isinstance(exc, DomainValidationError):
        return HTTPException(422, str(exc))
    return HTTPException(502, str(exc))


_ERRORS = (CaseNotFoundError, DomainValidationError, ExternalIntegrationError)


def _is_valid_doc_url(url: str) -> bool:
    try:
        validate_document_url(url)
        return True
    except DomainValidationError:
        return False


def _optional_croma() -> CromaGateway | None:
    s = dependencies.get_settings()
    if not s.croma_api_key:
        return None
    cache = FileCromaCache(Path(s.croma_agent_cache_dir))
    return CromaGateway(
        HttpCromaTransport(api_key=s.croma_api_key, base_url=s.croma_base_url, on_headers=cache.record_credits),
        cache,
        dependencies.get_organism_registry(),
        plan=s.croma_plan,
        paid_daily=s.croma_daily_budget_per_endpoint,
    )


def _optional_firecrawl() -> FirecrawlAdapter | None:
    s = dependencies.get_settings()
    if not s.firecrawl_api_key:
        return None
    return FirecrawlAdapter(
        api_key=s.firecrawl_api_key,
        base_url=s.firecrawl_base_url,
        timeout_s=s.firecrawl_timeout_seconds,
        cache_dir=Path(s.doc_cache_dir) / "api",
    )


@router.post("/api/documents/search-public")
async def search_public_projects(req: PublicSearchRequest) -> dict:
    try:
        res = await SearchPublicProjectsUseCase(
            _optional_croma(), _optional_firecrawl(), url_health=HttpUrlHealthChecker()
        ).execute(req.query, organismo=req.organismo, limit=req.limit)
    except _ERRORS as exc:
        raise _http(exc) from exc
    return asdict(res)


@router.post("/api/documents/search-public/enrich")
async def enrich_public_hits(req: EnrichRequest) -> dict:
    s = dependencies.get_settings()
    if not (s.inkling_api_key or s.mistral_api_key):
        return {"enrichments": [], "note": "Sin modelo de texto configurado; se muestran los títulos oficiales."}
    hits = [
        PublicProjectHit(
            title=h.title, url=h.url, organismo=h.organismo, snippet=h.snippet, is_pdf=True,
            source="organismo", simulability=h.simulability,
        )
        for h in req.hits
        if _is_valid_doc_url(h.url)
    ]
    res = await EnrichPublicHitsUseCase(
        get_text_model(), get_fetcher(), get_ocr(),
        top_k=s.inkling_enrich_top_k, max_concurrency=s.inkling_max_concurrency,
    ).execute(hits, req.query)
    return {"enrichments": [enrichment_to_dict(e) for e in res], "note": ""}


@router.post("/api/documents/preview")
async def preview_public_document(req: PublicPreviewRequest) -> dict:
    try:
        res = await PreviewPublicDocumentUseCase(
            _optional_firecrawl(), url_health=HttpUrlHealthChecker()
        ).execute(req.url)
    except _ERRORS as exc:
        raise _http(exc) from exc
    return asdict(res)


@router.post("/api/documents/fetch")
async def fetch_document(req: FetchRequest) -> dict:
    try:
        doc = await FetchDocumentUseCase(get_fetcher(), get_store()).execute(req.url)
    except _ERRORS as exc:
        raise _http(exc) from exc
    return {"document": asdict(doc)}


@router.get("/api/documents/recent")
def recent_documents(limit: int = Query(default=20, ge=1, le=50)) -> dict:
    docs = ListRecentDocumentsUseCase(get_store()).execute(limit)
    return {"documents": [asdict(doc) for doc in docs]}


@router.post("/api/documents/upload")
async def upload_document(file: UploadFile = File(...)) -> dict:
    content = await file.read(MAX_DOCUMENT_BYTES + 1)
    try:
        doc = IngestUploadUseCase(get_store()).execute(
            content, file.content_type or "", file.filename or "documento"
        )
    except _ERRORS as exc:
        raise _http(exc) from exc
    return {"document": asdict(doc)}


@router.post("/api/ai/project-draft")
async def project_draft(req: ProjectDraftRequest) -> dict:
    ocr, text = get_ocr(), get_text_model()
    try:
        uc = DraftProjectFromDocumentsUseCase(
            ReadDocumentUseCase(get_store(), ocr),
            text,
            default_library().get("project_draft"),
            tool_model=get_draft_tool_model(),
        )
        draft, docs, plan = await uc.execute_detailed(req.document_ids, req.instrucciones, req.tipo)
    except _ERRORS as exc:
        raise _http(exc) from exc
    return {
        "draft": asdict(draft),
        "location": {
            "address": asdict(draft.ubicacion) if draft.ubicacion else None,
            "comuna": asdict(draft.comuna) if draft.comuna else None,
        },
        "documents": [asdict(d) for d in docs],
        "pipeline": _pipeline(ocr, text),
        "extraction": {
            "tipo_detectado": plan.tipo_label,
            "perfil_id": plan.profile.id,
            "perfil": plan.profile.label,
            "base_tipo": plan.profile.base_tipo,
            "origen": plan.origen,
            "reglas": list(plan.reglas),
            "estado": "supuesto",
        },
    }


def _patch_from_dict(raw: dict[str, Any]) -> ProposalPatch:
    try:
        return ProposalPatch(
            id=str(raw.get("id") or "propuesta"),
            name=str(raw.get("name") or "Propuesta"),
            summary=str(raw.get("summary") or ""),
            signal_overrides=tuple(
                SignalPhaseOverride(str(o["intersection_id"]), str(o["phase_id"]), int(o["green_s"]))
                for o in raw.get("signal_overrides") or ()
            ),
            lane_overrides=tuple(
                LaneOverride(
                    str(o["link_id"]),
                    int(o["lanes"]),
                    float(o["saturation_flow_vph"]) if o.get("saturation_flow_vph") is not None else None,
                )
                for o in raw.get("lane_overrides") or ()
            ),
            offset_overrides={str(k): int(v) for k, v in (raw.get("offset_overrides") or {}).items()},
            assumptions=tuple(str(a) for a in raw.get("assumptions") or ()),
            data_gaps=tuple(str(a) for a in raw.get("data_gaps") or ()),
            source_pages=tuple(str(a) for a in raw.get("source_pages") or ()),
        )
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise DomainValidationError(f"Propuesta actual con estructura inválida: {exc}") from exc


@router.post("/api/ai/refine-proposal")
async def refine_proposal(req: RefineRequest) -> dict:
    try:
        current = _patch_from_dict(req.proposal)
        patch = await RefineProposalUseCase(dependencies.get_ai_draft_use_case()).execute(
            case_id=req.case_id, proposal=current, instruccion=req.instruccion
        )
    except _ERRORS as exc:
        raise _http(exc) from exc
    return {"draft": asdict(patch), "pipeline": dependencies.get_pipeline_info(False)}
