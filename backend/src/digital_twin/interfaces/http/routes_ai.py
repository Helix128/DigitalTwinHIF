"""Rutas IA contextuales: sugerencias y borrador de plan. Texto siempre Inkling (respaldo Mistral)."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from digital_twin.application.ai_assist import PlanDraftUseCase, SuggestionCache, SuggestUseCase
from digital_twin.application.projects import GetProjectUseCase
from digital_twin.domain.errors import (
    CaseNotFoundError,
    DomainValidationError,
    ExternalIntegrationError,
)
from digital_twin.infrastructure.ai.prompt_library import default_library
from digital_twin.interfaces.http import dependencies, routes_documents
from digital_twin.interfaces.http.routes_projects import LocationDTO

router = APIRouter(prefix="/api/ai", tags=["ai"])
_cache = SuggestionCache()


class LastRunDTO(BaseModel):
    alerts: list[dict[str, Any]] = Field(default_factory=list)
    metrics: dict[str, Any] = Field(default_factory=dict)


class SuggestionsRequest(BaseModel):
    case_id: str | None = None
    project_id: str | None = None
    last_run: LastRunDTO | None = None


class PlanDraftRequest(BaseModel):
    location: LocationDTO
    tipo: Literal["acceso_comercial", "interseccion", "corredor"]
    objetivo: str = Field(min_length=1, max_length=2000)


def _provider() -> str:
    return "inkling" if dependencies.get_settings().inkling_api_key else "mistral"


@router.post("/suggestions")
async def suggestions(req: SuggestionsRequest) -> dict:
    try:
        case_id = req.case_id
        if case_id is None and req.project_id:
            case_id = GetProjectUseCase(dependencies.get_project_repository()).execute(
                req.project_id
            ).base_case_id
        if not case_id:
            raise DomainValidationError("Indica case_id o project_id")
        text = routes_documents.get_text_model()
        items, used = await SuggestUseCase(
            dependencies.get_case_repository(), text, _cache,
            system_prompt=default_library().get("suggestions"),
        ).execute(case_id, req.last_run.model_dump() if req.last_run else None)
    except CaseNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc
    except DomainValidationError as exc:
        raise HTTPException(404 if "no encontrado" in str(exc) else 422, str(exc)) from exc
    except ExternalIntegrationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {
        "suggestions": [
            {"text": s.text, "kind": s.kind, "refs": list(s.refs)} for s in items
        ],
        "source": _provider() if used else "grafo",
        "pipeline": {"text_model": text.model_name if used else None, "ocr_model": None},
    }


@router.post("/plan-draft")
async def plan_draft(req: PlanDraftRequest) -> dict:
    text = routes_documents.get_text_model()
    try:
        draft, used = await PlanDraftUseCase(text, system_prompt=default_library().get("plan_draft")).execute(
            lat=req.location.lat, lon=req.location.lon, address=req.location.address,
            comuna=req.location.comuna, tipo=req.tipo, objetivo=req.objetivo,
        )
    except DomainValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    except ExternalIntegrationError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {
        "draft": draft,
        "pipeline": {"text_model": text.model_name if used else None, "ocr_model": None},
    }
