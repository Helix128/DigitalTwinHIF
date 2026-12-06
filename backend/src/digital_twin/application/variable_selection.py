"""Selección de variables activas por proyecto (docs/decisiones/variables-por-tipo.md, paso 3).

Precedencia: selección manual guardada > Inkling > heurística por familia. La IA solo ELIGE entre
variables del registro que aplican a la familia y que el caso realmente emite; nunca define variables
nuevas ni calcula métricas. El resultado se guarda en el proyecto para que base y propuesta usen el
mismo conjunto y el gemelo sea reproducible.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from digital_twin.application.assumptions import catalog
from digital_twin.application.documents import TextModelPort
from digital_twin.application.projects import GetProjectUseCase, ProjectRepository
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import CaseStudy
from digital_twin.domain.project import ActiveVariable, Project, VariableSelection
from digital_twin.domain.variables import REGISTRY, VariableSpec, variable

MAX_REASON = 160
TIMEOUT_S = 25.0
# Familia usada solo para filtrar el registro cuando el proyecto no declara una: se deduce del caso.
FALLBACK_FAMILY_SIGNALS, FALLBACK_FAMILY_NO_SIGNALS = "cruce", "acceso"


def has_signal_plans(case: CaseStudy) -> bool:
    return any(len(p.phases) > 0 for p in case.base_plans)


def effective_family(project_family: str, case: CaseStudy) -> str:
    if project_family:
        return project_family
    return FALLBACK_FAMILY_SIGNALS if has_signal_plans(case) else FALLBACK_FAMILY_NO_SIGNALS


def candidates(family: str, tipo: str, case: CaseStudy) -> list[VariableSpec]:
    """Variables activables que aplican a la familia y que el caso emite de verdad (parámetros reales)."""
    params = [s.parametro for s in catalog(case)]
    signals = has_signal_plans(case)
    out = []
    for v in REGISTRY:
        if not v.activable or family not in v.families or (v.tipos and tipo not in v.tipos):
            continue
        if v.needs_signals and not signals:
            continue
        if any(v.matches(p) for p in params):
            out.append(v)
    return out


def heuristic_selection(cands: list[VariableSpec], now: str = "") -> VariableSelection:
    return VariableSelection(
        active=tuple(ActiveVariable(v.id, "Aplica a este tipo de proyecto.") for v in cands),
        source="heuristica", selected_at=now,
    )


def validate_selection(raw: Any, cands: list[VariableSpec]) -> tuple[list[ActiveVariable], int]:
    """(variables válidas, descartadas). Se descarta todo id fuera de los candidatos y se exige alguna palanca."""
    allowed = {v.id for v in cands}
    items = raw.get("variables") if isinstance(raw, dict) else None
    out: list[ActiveVariable] = []
    seen: set[str] = set()
    dropped = 0
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            dropped += 1
            continue
        vid = it.get("id")
        if not isinstance(vid, str) or vid not in allowed or vid in seen:
            dropped += 1
            continue
        seen.add(vid)
        if it.get("activar") is not True:
            continue
        reason = " ".join(str(it.get("motivo") or "").split())[:MAX_REASON]
        out.append(ActiveVariable(vid, reason or "Elegida por la IA para este tipo de proyecto."))
    lever = any((v := variable(a.id)) is not None and v.role == "palanca" for a in out)
    return (out if out and lever else []), dropped


def case_summary(case: CaseStudy) -> dict[str, Any]:
    d = case.demand_profiles[0] if case.demand_profiles else None
    return {
        "tramos": len(case.network.links),
        "entradas_externas": sum(1 for lk in case.network.links if lk.is_external_entry),
        "intersecciones": len(case.network.intersections),
        "planes_de_semaforo": len(case.base_plans),
        "viajes": len(d.trips) if d else 0,
        "modos": sorted({t.mode for t in d.trips}) if d else [],
    }


@dataclass(frozen=True)
class SelectionOutcome:
    selection: VariableSelection
    used_model: bool
    dropped: int
    reason: str = ""  # por qué se usó la heurística, si aplica


class SelectVariablesUseCase:
    def __init__(self, text_model: TextModelPort, system_prompt: str, timeout_s: float = TIMEOUT_S,
                 clock: Callable[[], str] | None = None) -> None:
        self._model, self._system, self._timeout = text_model, system_prompt, timeout_s
        self._clock = clock or (lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))

    async def execute(self, project: Project, case: CaseStudy) -> SelectionOutcome:
        family = effective_family(project.base_tipo, case)
        cands = candidates(family, project.tipo, case)
        now = self._clock()
        if not cands:
            raise DomainValidationError("Este caso no emite variables ajustables para su tipo de proyecto.")
        fallback = heuristic_selection(cands, now)
        user = json.dumps({
            "proyecto": {"nombre": project.name, "descripcion": project.description[:300], "tipo": project.tipo or None,
                         "familia": family},
            "caso": case_summary(case),
            "variables": [
                {"id": v.id, "etiqueta": v.label_for(family), "rol": v.role, "mecanismo": v.mechanism, "unidad": v.unit}
                for v in cands
            ],
        }, ensure_ascii=False)
        try:
            raw = await asyncio.wait_for(self._model.complete_json(self._system, user), self._timeout)
        except Exception:  # noqa: BLE001 - cualquier falla del modelo cae a la heurística
            return SelectionOutcome(fallback, False, 0, "El modelo no respondió.")
        active, dropped = validate_selection(raw, cands)
        if not active:
            return SelectionOutcome(fallback, False, dropped, "La respuesta del modelo no era válida.")
        sel = VariableSelection(active=tuple(active), source="inkling", model=self._model.model_name, selected_at=now)
        return SelectionOutcome(sel, True, dropped)


class SaveVariableSelectionUseCase:
    """Guarda un conjunto de variables en el proyecto. Manual: valida ids contra los candidatos del caso."""

    def __init__(self, repo: ProjectRepository, clock: Callable[[], str]) -> None:
        self._repo, self._clock = repo, clock

    def save(self, project_id: str, selection: VariableSelection) -> Project:
        project = GetProjectUseCase(self._repo).execute(project_id).with_variable_selection(selection, self._clock())
        self._repo.save(project)
        return project

    def save_manual(self, project: Project, case: CaseStudy, ids: list[str]) -> Project:
        cands = {v.id: v for v in candidates(effective_family(project.base_tipo, case), project.tipo, case)}
        unknown = [i for i in ids if i not in cands]
        if unknown:
            raise DomainValidationError(f"Variables no activables en este proyecto: {', '.join(unknown)}")
        if not ids:
            raise DomainValidationError("Deja al menos una variable activa.")
        if not any(cands[i].role == "palanca" for i in ids):
            raise DomainValidationError("Deja al menos una variable que se pueda ajustar como palanca.")
        now = self._clock()
        sel = VariableSelection(
            active=tuple(ActiveVariable(i, "Elegida por la persona.") for i in dict.fromkeys(ids)),
            source="manual", selected_at=now,
        )
        return self.save(project.id, sel)


def panel_items(project: Project, case: CaseStudy) -> list[dict[str, Any]]:
    """Variables que ve la persona: activas o no, simuladas o «no simuladas», con su motivo."""
    from digital_twin.domain.variables import for_family

    family = effective_family(project.base_tipo, case)
    cands = {v.id for v in candidates(family, project.tipo, case)}
    sel = project.variable_selection
    reasons = {a.id: a.reason for a in sel.active} if sel else {}
    out = []
    for v in for_family(family, project.tipo):
        applicable = v.id in cands
        out.append({
            "id": v.id, "label": v.label_for(family), "role": v.role, "mechanism": v.mechanism, "unit": v.unit,
            "level": v.level, "note": v.note, "proposable": v.proposable, "applicable": applicable,
            "active": applicable and (sel is None or v.id in sel.ids),
            "reason": reasons.get(v.id, ""),
        })
    return out
