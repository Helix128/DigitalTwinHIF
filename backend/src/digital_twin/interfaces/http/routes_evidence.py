"""Ruta del agente de datos: Inkling + herramientas seguras -> paquete de evidencia pública."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from digital_twin.application.city_context import FuentesCatalog
from digital_twin.application.data_agent import (
    CromaGateway,
    DataToolbox,
    GatherEvidenceUseCase,
)
from digital_twin.application.documents import FetchDocumentUseCase, ReadDocumentUseCase
from digital_twin.application.projects import ProjectNotFoundError
from digital_twin.domain.errors import (
    CaseNotFoundError,
    DomainValidationError,
    ExternalIntegrationError,
)
from digital_twin.infrastructure.ai.prompt_library import default_library
from digital_twin.infrastructure.fuentes.json_fuentes import load_fuentes
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache
from digital_twin.infrastructure.ai.tools.croma_transport import HttpCromaTransport
from digital_twin.infrastructure.ai.tools.inkling_tool_model import InklingToolModel
from digital_twin.infrastructure.ai.tools.overpass_summary import OverpassSummaryAdapter
from digital_twin.infrastructure.areas.overpass_area_source import OverpassAreaSource
from digital_twin.infrastructure.areas.overpass_client import OverpassClient
from digital_twin.interfaces.http import dependencies, routes_documents

router = APIRouter(tags=["ai-evidence"])


class GatherRequest(BaseModel):
    case_id: str | None = None
    project_id: str | None = None
    descripcion: str = ""
    lat: float | None = Field(default=None, ge=-90, le=90)
    lon: float | None = Field(default=None, ge=-180, le=180)
    temas: list[str] = Field(default_factory=list, max_length=8)


def build_toolbox() -> DataToolbox:
    """Herramientas del agente (Croma con lista blanca y cupo, OSM, documentos oficiales); compartidas con otros agentes."""
    s = dependencies.get_settings()
    registry = dependencies.get_organism_registry()
    store = routes_documents.get_store()
    from pathlib import Path

    croma_cache = FileCromaCache(Path(s.croma_agent_cache_dir))
    croma = CromaGateway(
        HttpCromaTransport(api_key=s.croma_api_key, base_url=s.croma_base_url,
                           on_headers=croma_cache.record_credits),
        croma_cache,
        registry,
        plan=s.croma_plan, paid_daily=s.croma_daily_budget_per_endpoint,
    )
    firecrawl = routes_documents._optional_firecrawl()  # respaldo: solo si hay clave de Firecrawl
    return DataToolbox(
        croma=croma,
        overpass=OverpassSummaryAdapter(OverpassAreaSource(OverpassClient(url=s.overpass_url.split(",")))),
        fetcher=FetchDocumentUseCase(routes_documents.get_fetcher(), store),
        reader=ReadDocumentUseCase(store, routes_documents.get_ocr()),
        registry=registry,
        secrets=(s.croma_api_key, s.inkling_api_key, s.mistral_api_key, s.firecrawl_api_key),
        web_search=firecrawl, web_scrape=firecrawl,
        fuentes=FuentesCatalog(load_fuentes(registry)),
    )


def build_use_case() -> GatherEvidenceUseCase:
    s = dependencies.get_settings()
    if not s.inkling_api_key:
        raise ExternalIntegrationError("INKLING_API_KEY no configurada: el agente de datos requiere Inkling.")
    toolbox = build_toolbox()
    return GatherEvidenceUseCase(
        model=InklingToolModel(api_key=s.inkling_api_key, base_url=s.inkling_base_url, model=s.inkling_model),
        toolbox=toolbox,
        case_repo=dependencies.get_case_repository(),
        project_repo=dependencies.get_project_repository(),
        pack_store=dependencies.get_evidence_pack_store(),
        prompts=default_library(),
    )


@router.post("/api/ai/gather-evidence")
async def gather_evidence(req: GatherRequest) -> dict[str, Any]:
    try:
        pack = await build_use_case().execute(
            case_id=req.case_id, project_id=req.project_id, descripcion=req.descripcion,
            lat=req.lat, lon=req.lon, temas=tuple(t.strip() for t in req.temas if t.strip()),
        )
    except (CaseNotFoundError, ProjectNotFoundError) as exc:
        raise HTTPException(404, str(exc)) from exc
    except DomainValidationError as exc:
        raise HTTPException(403 if "solo lectura" in str(exc) else 422, str(exc)) from exc
    except ExternalIntegrationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"pack": asdict(pack), "pipeline": pack.pipeline}


@router.get("/api/ai/evidence-packs/{pack_id}")
def get_pack(pack_id: str) -> dict[str, Any]:
    pack = dependencies.get_evidence_pack_store().get(pack_id)
    if pack is None:
        raise HTTPException(404, f"Paquete '{pack_id}' no encontrado")
    return {"pack": asdict(pack)}


@router.get("/api/ai/evidence-packs")
def latest_pack(project_id: str) -> dict[str, Any]:
    pack = dependencies.get_evidence_pack_store().latest_for(project_id)
    return {"pack": asdict(pack) if pack else None}
