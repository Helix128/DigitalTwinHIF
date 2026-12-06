"""Repositorio de proyectos: demos (derivadas de cases/*.json), plantillas y usuario (projects/)."""

from __future__ import annotations

import json
import os
import re
import tempfile
from dataclasses import asdict, replace
from pathlib import Path
from typing import Any

from digital_twin.application.projects import ProjectNotFoundError
from datetime import datetime, timezone

from digital_twin.domain.errors import AreaNotFoundError, DomainValidationError
from digital_twin.domain.models import LaneOverride, ProposalPatch, SignalPhaseOverride
from digital_twin.infrastructure.persistence.json_area_store import JsonAreaStore
from digital_twin.domain.project import (
    ActiveVariable, AssumptionOverride, DocumentRef, Location, Project, RunSummary, SavedProposal, VariableSelection,
)

_USER_ID = re.compile(r"^p-[0-9a-f]{12}\Z")
_EPOCH = "2026-01-01T00:00:00+00:00"
DEFAULT_TEMPLATES = Path(__file__).resolve().parents[4] / "data" / "templates.json"


def _patch_from_dict(d: dict[str, Any]) -> ProposalPatch:
    return ProposalPatch(
        id=d["id"],
        name=d["name"],
        summary=d.get("summary", ""),
        signal_overrides=tuple(SignalPhaseOverride(**s) for s in d.get("signal_overrides", [])),
        lane_overrides=tuple(LaneOverride(**s) for s in d.get("lane_overrides", [])),
        offset_overrides={k: int(v) for k, v in d.get("offset_overrides", {}).items()},
        stagger_overrides={k: float(v) for k, v in d.get("stagger_overrides", {}).items()},
        assumptions=tuple(d.get("assumptions", [])),
        data_gaps=tuple(d.get("data_gaps", [])),
        source_pages=tuple(d.get("source_pages", [])),
        confirmed_by_human=bool(d.get("confirmed_by_human", False)),
    )


def project_to_dict(p: Project) -> dict[str, Any]:
    return asdict(p)


def _selection_from_dict(d: dict[str, Any] | None) -> VariableSelection | None:
    if not d:
        return None
    return VariableSelection(
        active=tuple(
            ActiveVariable(id=a["id"], reason=a.get("reason", ""), citas=tuple(a.get("citas", ())))
            for a in d.get("active", [])
        ),
        source=d.get("source", "heuristica"), model=d.get("model", ""), selected_at=d.get("selected_at", ""),
    )


def project_from_dict(d: dict[str, Any]) -> Project:
    return Project(
        id=d["id"],
        name=d["name"],
        kind=d["kind"],
        base_case_id=d["base_case_id"],
        created_at=d["created_at"],
        updated_at=d["updated_at"],
        description=d.get("description", ""),
        saved_proposals=tuple(
            SavedProposal(
                label=s["label"],
                created_at=s["created_at"],
                origin=s["origin"],
                patch=_patch_from_dict(s["patch"]),
            )
            for s in d.get("saved_proposals", [])
        ),
        runs=tuple(RunSummary(**r) for r in d.get("runs", [])),
        documents=tuple(DocumentRef(**r) for r in d.get("documents", [])),
        notes=d.get("notes", ""),
        location=Location(**d["location"]) if d.get("location") else None,
        mode=d.get("mode", "existente"),
        tipo=d.get("tipo", ""),
        base_tipo=d.get("base_tipo", ""),
        variable_selection=_selection_from_dict(d.get("variable_selection")),
        assumption_overrides=tuple(
            AssumptionOverride(**{**o, "citas": tuple(o.get("citas", ()))})
            for o in d.get("assumption_overrides", [])
        ),
    )


class JsonProjectRepository:
    def __init__(
        self,
        cases_dir: Path,
        projects_dir: Path,
        templates_file: Path = DEFAULT_TEMPLATES,
        area_store: JsonAreaStore | None = None,
    ) -> None:
        self._areas = area_store
        self._cases_dir = cases_dir
        self._projects_dir = projects_dir
        self._templates_file = templates_file

    # --- lectura ---
    def _case_location(self, case_id: str) -> Location | None:
        """Ubicación derivada del centro de la red del caso base (retrocompatibilidad)."""
        if case_id.startswith("area:"):
            if self._areas is None:
                return None
            try:
                m = self._areas.get_meta(case_id[5:])
            except AreaNotFoundError:
                return None
            return Location(lat=m.lat, lon=m.lon, address=m.name, comuna="")
        path = self._cases_dir / f"{case_id}.json"
        if not path.is_file():
            return None
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            lon, lat = raw["network"]["center"]
            return Location(lat=float(lat), lon=float(lon), address=raw.get("name", ""), comuna="")
        except (KeyError, ValueError, TypeError):
            return None

    def _with_location(self, p: Project) -> Project:
        if p.location is not None:
            return p
        return replace(p, location=self._case_location(p.base_case_id))

    def _demos(self) -> list[Project]:
        out: list[Project] = []
        if not self._cases_dir.exists():
            return out
        for path in sorted(self._cases_dir.glob("*.json")):
            raw = json.loads(path.read_text(encoding="utf-8"))
            out.append(
                self._with_location(Project(
                    id=f"demo:{path.stem}",
                    name=raw.get("name", path.stem),
                    kind="demo",
                    base_case_id=path.stem,
                    created_at=_EPOCH,
                    updated_at=_EPOCH,
                    description=raw.get("summary", ""),
                ))
            )
        return out

    def _templates(self) -> list[Project]:
        if not self._templates_file.exists():
            return []
        raw = json.loads(self._templates_file.read_text(encoding="utf-8"))
        return [
            self._with_location(Project(
                id=t["id"],
                name=t["name"],
                kind="template",
                base_case_id=t["base_case_id"],
                created_at=_EPOCH,
                updated_at=_EPOCH,
                description=t.get("description", ""),
            ))
            for t in raw.get("templates", [])
        ]

    def _users(self) -> list[Project]:
        if not self._projects_dir.exists():
            return []
        out = [
            self._with_location(project_from_dict(json.loads(p.read_text(encoding="utf-8"))))
            for p in self._projects_dir.glob("p-*.json")
        ]
        return sorted(out, key=lambda p: p.created_at)

    def _zone_project(self, m) -> Project:  # noqa: ANN001
        return Project(
            id=m.case_id, name=m.name, kind="template", base_case_id=m.case_id,
            created_at=m.fetched_at, updated_at=m.fetched_at,
            description="Zona preparada desde OpenStreetMap (red borrador, supuestos).",
            location=Location(lat=m.lat, lon=m.lon, address=m.name, comuna=""),
        )

    def list_zones(self) -> list[Project]:
        """Zonas preparadas vigentes (candidatas para nearest-base); no aparecen en list_all."""
        if self._areas is None:
            return []
        now = datetime.now(timezone.utc)
        return [self._zone_project(m) for m in self._areas.list_meta() if not m.is_stale(now)]

    def list_all(self) -> list[Project]:
        return [*self._templates(), *self._demos(), *self._users()]

    def get(self, project_id: str) -> Project:
        if _USER_ID.match(project_id):
            path = self._projects_dir / f"{project_id}.json"
            if path.is_file():
                return self._with_location(
                    project_from_dict(json.loads(path.read_text(encoding="utf-8")))
                )
        elif project_id.startswith("area:") and self._areas is not None:
            try:
                return self._zone_project(self._areas.get_meta(project_id[5:]))
            except AreaNotFoundError:
                pass
        else:
            for p in (*self._templates(), *self._demos()):
                if p.id == project_id:
                    return p
        raise ProjectNotFoundError(f"Proyecto '{project_id}' no encontrado")

    # --- escritura (solo usuario) ---
    def save(self, project: Project) -> None:
        if project.kind != "user" or not _USER_ID.match(project.id):
            raise DomainValidationError("Solo se persisten proyectos de usuario")
        self._projects_dir.mkdir(parents=True, exist_ok=True)
        target = self._projects_dir / f"{project.id}.json"
        fd, tmp = tempfile.mkstemp(dir=self._projects_dir, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(project_to_dict(project), fh, ensure_ascii=False, indent=2)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def delete(self, project_id: str) -> None:
        if not _USER_ID.match(project_id):
            raise DomainValidationError("Solo se eliminan proyectos de usuario")
        path = self._projects_dir / f"{project_id}.json"
        if not path.is_file():
            raise ProjectNotFoundError(f"Proyecto '{project_id}' no encontrado")
        path.unlink()
