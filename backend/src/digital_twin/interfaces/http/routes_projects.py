"""Rutas HTTP de proyectos (/api/projects). DTOs Pydantic ↔ dominio."""

from __future__ import annotations

import uuid
from dataclasses import asdict
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from digital_twin.application.projects import (
    CreateProjectFromUseCase,
    DeleteProjectUseCase,
    GetProjectUseCase,
    ListProjectsUseCase,
    NearestBaseUseCase,
    base_notice,
    haversine_m,
    ProjectNotFoundError,
    RenameProjectUseCase,
    SaveProposalUseCase,
    SaveRunUseCase,
)
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import LaneOverride, ProposalPatch, SignalPhaseOverride
from digital_twin.domain.project import DocumentRef, Location, Project, RunSummary, SavedProposal
from digital_twin.interfaces.http.dependencies import get_project_repository

router = APIRouter(prefix="/api/projects", tags=["projects"])


class LocationDTO(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    address: str = ""
    comuna: str = ""


class DocumentRefDTO(BaseModel):
    title: str = Field(min_length=1)
    url: str = ""
    source: str = ""
    fetched_at: str = ""
    status: str = "publicado"


class CreateProjectDTO(BaseModel):
    from_id: str | None = None
    template_id: str | None = None
    area_id: str | None = None
    name: str = Field(min_length=1)
    location: LocationDTO | None = None
    mode: Literal["existente", "planificar"] | None = None
    documents: list[DocumentRefDTO] = Field(default_factory=list)
    tipo: str | None = None  # el dominio lo recorta a 60: una descripción libre larga no debe impedir crear el proyecto
    base_tipo: Literal["cruce", "acceso", "corredor", "barrio"] | None = None


class UpdateProjectDTO(BaseModel):
    name: str | None = None
    notes: str | None = None
    tipo: str | None = None  # el dominio lo recorta a 60: una descripción libre larga no debe impedir crear el proyecto
    base_tipo: Literal["cruce", "acceso", "corredor", "barrio"] | None = None


class SignalOverrideDTO(BaseModel):
    intersection_id: str
    phase_id: str
    green_s: int


class LaneOverrideDTO(BaseModel):
    link_id: str
    lanes: int
    saturation_flow_vph: float | None = None


class ProposalPatchDTO(BaseModel):
    id: str
    name: str
    summary: str = ""
    signal_overrides: list[SignalOverrideDTO] = []
    lane_overrides: list[LaneOverrideDTO] = []
    offset_overrides: dict[str, int] = {}
    stagger_overrides: dict[str, float] = {}
    assumptions: list[str] = []
    data_gaps: list[str] = []
    source_pages: list[str] = []
    confirmed_by_human: bool = False


class SaveProposalDTO(BaseModel):
    label: str = Field(min_length=1)
    origin: Literal["manual", "ia", "caso", "optimizador"] = "manual"
    patch: ProposalPatchDTO


class SaveRunDTO(BaseModel):
    proposal_ref: str
    metrics: dict[str, float] = {}
    label: str = ""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _dump(p: Project) -> dict[str, Any]:
    d = asdict(p)
    d["editable"] = p.editable
    return d


def _summary(p: Project) -> dict[str, Any]:
    return {
        "id": p.id,
        "name": p.name,
        "kind": p.kind,
        "base_case_id": p.base_case_id,
        "description": p.description,
        "created_at": p.created_at,
        "updated_at": p.updated_at,
        "editable": p.editable,
        "location": asdict(p.location) if p.location else None,
        "mode": p.mode,
        "tipo": p.tipo,
        "base_tipo": p.base_tipo,
        "proposals_count": len(p.saved_proposals),
        "runs_count": len(p.runs),
    }


def _err(exc: Exception) -> HTTPException:
    if isinstance(exc, ProjectNotFoundError):
        return HTTPException(status_code=404, detail=str(exc))
    if isinstance(exc, DomainValidationError):
        msg = str(exc)
        code = 403 if "solo lectura" in msg or "no se puede eliminar" in msg else 422
        return HTTPException(status_code=code, detail=msg)
    raise exc


@router.get("")
def list_projects() -> dict:
    items = ListProjectsUseCase(get_project_repository()).execute()
    return {"projects": [_summary(p) for p in items]}


@router.get("/nearest-base")
def nearest_base(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180)) -> dict:
    try:
        return NearestBaseUseCase(get_project_repository()).execute(lat, lon)
    except DomainValidationError as exc:
        raise _err(exc) from exc


@router.get("/{project_id}")
def get_project(project_id: str) -> dict:
    try:
        return _dump(GetProjectUseCase(get_project_repository()).execute(project_id))
    except DomainValidationError as exc:
        raise _err(exc) from exc


@router.post("", status_code=201)
def create_project(body: CreateProjectDTO) -> dict:
    repo = get_project_repository()
    loc = Location(**body.location.model_dump()) if body.location else None
    now = _now()
    docs = tuple(
        DocumentRef(
            title=d.title.strip(),
            url=d.url,
            source=d.source,
            fetched_at=d.fetched_at or now,
            status=d.status,
        )
        for d in body.documents
    )
    try:
        project = CreateProjectFromUseCase(repo).execute(
            body.from_id
            or body.template_id
            or (f"area:{body.area_id}" if body.area_id else None),
            body.name, location=loc, mode=body.mode, documents=docs,
            tipo=body.tipo, base_tipo=body.base_tipo,
        )
        out = _dump(project)
        try:
            base = repo.get(f"demo:{project.base_case_id}")
        except ProjectNotFoundError:
            base = None
        if project.location and base is not None and base.location is not None:
            d = haversine_m(project.location, base.location)
            out["base_distance_m"] = round(d, 1)
            out["aviso"] = base_notice(d)
        return out
    except DomainValidationError as exc:
        raise _err(exc) from exc


@router.patch("/{project_id}")
def update_project(project_id: str, body: UpdateProjectDTO) -> dict:
    try:
        return _dump(
            RenameProjectUseCase(get_project_repository()).execute(
                project_id, name=body.name, notes=body.notes, tipo=body.tipo, base_tipo=body.base_tipo,
            )
        )
    except DomainValidationError as exc:
        raise _err(exc) from exc


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: str) -> None:
    try:
        DeleteProjectUseCase(get_project_repository()).execute(project_id)
    except DomainValidationError as exc:
        raise _err(exc) from exc


@router.post("/{project_id}/proposals", status_code=201)
def save_proposal(project_id: str, body: SaveProposalDTO) -> dict:
    pt = body.patch
    patch = ProposalPatch(
        id=pt.id,
        name=pt.name,
        summary=pt.summary,
        signal_overrides=tuple(SignalPhaseOverride(**s.model_dump()) for s in pt.signal_overrides),
        lane_overrides=tuple(LaneOverride(**s.model_dump()) for s in pt.lane_overrides),
        offset_overrides=dict(pt.offset_overrides),
        stagger_overrides=dict(pt.stagger_overrides),
        assumptions=tuple(pt.assumptions),
        data_gaps=tuple(pt.data_gaps),
        source_pages=tuple(pt.source_pages),
        confirmed_by_human=pt.confirmed_by_human,
    )
    try:
        return _dump(
            SaveProposalUseCase(get_project_repository()).execute(
                project_id,
                SavedProposal(label=body.label, created_at=_now(), origin=body.origin, patch=patch),
            )
        )
    except DomainValidationError as exc:
        raise _err(exc) from exc


@router.post("/{project_id}/runs", status_code=201)
def save_run(project_id: str, body: SaveRunDTO) -> dict:
    run = RunSummary(
        id=f"r-{uuid.uuid4().hex[:10]}",
        created_at=_now(),
        proposal_ref=body.proposal_ref,
        metrics=dict(body.metrics),
        label=body.label,
    )
    try:
        return _dump(SaveRunUseCase(get_project_repository()).execute(project_id, run))
    except DomainValidationError as exc:
        raise _err(exc) from exc
