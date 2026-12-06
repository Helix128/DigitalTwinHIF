"""Casos de uso de proyectos (plantillas, demos y proyectos del usuario)."""

from __future__ import annotations

import math
import uuid
from dataclasses import replace
from datetime import datetime, timezone
from typing import Callable, Protocol

from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.project import DocumentRef, Location, Project, RunSummary, SavedProposal


class ProjectNotFoundError(DomainValidationError):
    """Proyecto inexistente."""


class ProjectRepository(Protocol):
    def list_all(self) -> list[Project]: ...

    def get(self, project_id: str) -> Project:
        """Lanza ProjectNotFoundError si no existe."""
        ...

    def save(self, project: Project) -> None:
        """Persiste un proyecto de usuario (rechaza template/demo)."""
        ...

    def delete(self, project_id: str) -> None: ...

    def list_zones(self) -> list[Project]:
        """Zonas preparadas vigentes (candidatas de nearest-base)."""
        ...


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class _Base:
    def __init__(self, repo: ProjectRepository, clock: Callable[[], str] = _utc_now) -> None:
        self._repo = repo
        self._clock = clock


class ListProjectsUseCase(_Base):
    def execute(self) -> list[Project]:
        return self._repo.list_all()


class GetProjectUseCase(_Base):
    def execute(self, project_id: str) -> Project:
        return self._repo.get(project_id)


FAR_BASE_M = 1500.0
FAR_BASE_NOTICE = "Red de plantilla, supuesto: la ubicación elegida está a {d:.0f} m de la red simulable."


def haversine_m(a: Location, b: Location) -> float:
    r = 6371000.0
    p1, p2 = math.radians(a.lat), math.radians(b.lat)
    dp, dl = p2 - p1, math.radians(b.lon - a.lon)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def base_notice(distance_m: float) -> str | None:
    return FAR_BASE_NOTICE.format(d=distance_m) if distance_m > FAR_BASE_M else None


class NearestBaseUseCase(_Base):
    """Caso/plantilla simulable más cercano a una ubicación (distancia haversine)."""

    def execute(self, lat: float, lon: float) -> dict:
        here = Location(lat=lat, lon=lon)
        ranked = [
            (haversine_m(here, p.location), p.kind != "demo", p)
            for p in [*self._repo.list_all(), *self._repo.list_zones()]
            if p.kind in ("template", "demo") and p.location is not None
        ]
        if not ranked:
            raise DomainValidationError("No hay casos simulables con coordenadas")
        dist, _, best = min(ranked, key=lambda t: (t[0], t[1]))
        return {
            "project_id": best.id,
            "base_case_id": best.base_case_id,
            "name": best.name,
            "kind": best.kind,
            "distancia_m": round(dist, 1),
            "aviso": base_notice(dist),
        }


class CreateProjectFromUseCase(_Base):
    def execute(
        self,
        from_id: str | None,
        name: str,
        location: Location | None = None,
        mode: str | None = None,
        documents: tuple[DocumentRef, ...] = (),
    ) -> Project:
        if from_id is None:
            if location is None:
                raise DomainValidationError("Indica from_id/template_id o una ubicación")
            from_id = NearestBaseUseCase(self._repo, self._clock).execute(
                location.lat, location.lon
            )["project_id"]
        src = self._repo.get(from_id)
        if src.kind not in ("template", "demo"):
            raise DomainValidationError("Solo se crea desde plantilla o demo")
        if not name.strip():
            raise DomainValidationError("El nombre del proyecto no puede estar vacío")
        now = self._clock()
        project = replace(
            src,
            id=f"p-{uuid.uuid4().hex[:12]}",
            name=name.strip(),
            kind="user",
            created_at=now,
            updated_at=now,
            location=location or src.location,
            mode=mode or src.mode,
            documents=(*src.documents, *documents),
        )
        self._repo.save(project)
        return project


class SaveProposalUseCase(_Base):
    def execute(self, project_id: str, proposal: SavedProposal) -> Project:
        project = self._repo.get(project_id).with_proposal(proposal, self._clock())
        self._repo.save(project)
        return project


class RemoveAssumptionOverrideUseCase(_Base):
    """Quita un ajuste (supuesto) ya aplicado: el parámetro vuelve al valor del caso base.

    No toca la demanda: la re-simulación posterior usa los mismos viajes solicitados.
    """

    def execute(self, project_id: str, parametro: str) -> Project:
        project = self._repo.get(project_id).without_assumption_override(parametro, self._clock())
        self._repo.save(project)
        return project


class SaveRunUseCase(_Base):
    def execute(self, project_id: str, run: RunSummary) -> Project:
        project = self._repo.get(project_id).with_run(run, self._clock())
        self._repo.save(project)
        return project


class RenameProjectUseCase(_Base):
    def execute(
        self, project_id: str, name: str | None = None, notes: str | None = None
    ) -> Project:
        project = self._repo.get(project_id)
        now = self._clock()
        if name is None and notes is None:
            raise DomainValidationError("Nada que actualizar")
        if name is not None:
            project = project.renamed(name, now)
        if notes is not None:
            project = project.with_notes(notes, now)
        self._repo.save(project)
        return project


class DeleteProjectUseCase(_Base):
    def execute(self, project_id: str) -> None:
        project = self._repo.get(project_id)
        if not project.editable:
            raise DomainValidationError(
                f"Proyecto '{project_id}' ({project.kind}) no se puede eliminar"
            )
        self._repo.delete(project_id)
