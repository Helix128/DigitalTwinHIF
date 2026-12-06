"""Variables activas de un proyecto: ver, elegir con IA (con respaldo heurístico) y ajustar a mano."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from digital_twin.application.projects import GetProjectUseCase, ProjectNotFoundError
from digital_twin.application.variable_selection import (
    SaveVariableSelectionUseCase,
    SelectVariablesUseCase,
    effective_family,
    panel_items,
)
from digital_twin.domain.errors import CaseNotFoundError, DomainValidationError
from digital_twin.domain.project import Project
from digital_twin.infrastructure.ai.prompt_library import default_library
from digital_twin.interfaces.http import dependencies, routes_documents
from digital_twin.interfaces.http.rate_limit import ai_quota
from digital_twin.interfaces.http.routes_calibration import _resolve

router = APIRouter(prefix="/api/projects/{project_id}/variables", tags=["variables"])


class ManualSelectionDTO(BaseModel):
    active: list[str] = Field(min_length=1, max_length=40)


def _http(exc: Exception) -> HTTPException:
    if isinstance(exc, (CaseNotFoundError, ProjectNotFoundError)):
        return HTTPException(404, str(exc))
    if isinstance(exc, DomainValidationError):
        msg = str(exc)
        return HTTPException(403 if "solo lectura" in msg else 422, msg)
    raise exc


def _payload(project: Project, case: Any) -> dict[str, Any]:
    sel = project.variable_selection
    return {
        "project_id": project.id,
        "tipo": project.tipo,
        "family": effective_family(project.base_tipo, case),
        "selection": None if sel is None else {"source": sel.source, "model": sel.model, "selected_at": sel.selected_at},
        "items": panel_items(project, case),
    }


def _load(project_id: str) -> tuple[Project, Any]:
    project = GetProjectUseCase(dependencies.get_project_repository()).execute(project_id)
    base_id, repo = _resolve(None, project_id)
    return project, repo.get_case(base_id)


@router.get("")
def get_variables(project_id: str) -> dict:
    try:
        project, case = _load(project_id)
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    return _payload(project, case)


@router.post("/select", dependencies=[Depends(ai_quota)])
async def select_variables(project_id: str) -> dict:
    """Pide a la IA qué variables activar. Si no responde bien, aplica la heurística de la familia y lo dice."""
    try:
        project, case = _load(project_id)
        if not project.editable:
            raise DomainValidationError(f"Proyecto '{project_id}' es de solo lectura; duplícalo para editar")
        text = routes_documents.get_text_model()
        outcome = await SelectVariablesUseCase(text, default_library().get("select_variables")).execute(project, case)
        saved = SaveVariableSelectionUseCase(dependencies.get_project_repository(), _clock).save(project_id, outcome.selection)
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    out = _payload(saved, case)
    out["pipeline"] = {
        "source": "inkling" if outcome.used_model else "heuristica", "model": outcome.selection.model or None,
        "descartadas": outcome.dropped, "motivo_respaldo": outcome.reason or None,
    }
    return out


@router.put("")
def set_variables(project_id: str, body: ManualSelectionDTO) -> dict:
    try:
        project, case = _load(project_id)
        saved = SaveVariableSelectionUseCase(dependencies.get_project_repository(), _clock).save_manual(
            project, case, body.active
        )
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    return _payload(saved, case)


def _clock() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat(timespec="seconds")
