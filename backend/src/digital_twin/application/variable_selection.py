"""Selección de variables activas por proyecto (docs/decisiones/variables-por-tipo.md, paso 3).

Precedencia: selección manual guardada > Inkling > heurística por familia. La IA solo ELIGE entre
variables del registro que aplican a la familia y que el caso realmente emite; nunca define variables
nuevas ni calcula métricas. El resultado se guarda en el proyecto para que base y propuesta usen el
mismo conjunto y el gemelo sea reproducible.
"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from digital_twin.application.assumptions import catalog
from digital_twin.application.documents import TextModelPort
from digital_twin.application.projects import GetProjectUseCase, ProjectRepository
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import CaseStudy
from digital_twin.domain.project import ActiveVariable, Project, VariableSelection
from digital_twin.domain.variables import REGISTRY, VariableSpec, default_active, variable

MAX_REASON = 160
TIMEOUT_S = 25.0
ENTORNO_TIMEOUT_S = 8.0  # tope del contexto de Croma en la selección simple, para no pasarse de TIMEOUT_S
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


def default_selection(project: Project, case: CaseStudy) -> list[VariableSpec]:
    """Variables activas sin IA ni elección manual: la receta de la familia (o la histórica si el proyecto no tiene tipo)."""
    family = effective_family(project.base_tipo, case)
    return default_active(candidates(family, project.tipo, case), family, typed=bool(project.base_tipo))


def heuristic_selection(chosen: list[VariableSpec], now: str = "") -> VariableSelection:
    return VariableSelection(
        active=tuple(ActiveVariable(v.id, "Es lo habitual en este tipo de proyecto.") for v in chosen),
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


def selection_errors(raw: Any, cands: list[VariableSpec]) -> list[str]:
    """Problemas concretos de una respuesta, para la única pasada de autorrevisión."""
    allowed = {v.id for v in cands}
    items = raw.get("variables") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        return ["falta la lista `variables`"]
    ids = [it.get("id") for it in items if isinstance(it, dict)]
    errors = []
    if unknown := sorted({str(i) for i in ids if i not in allowed}):
        errors.append("ids que no existen (usa solo los recibidos): " + ", ".join(unknown[:6]))
    if missing := sorted(allowed - set(ids)):
        errors.append("faltan ids por responder: " + ", ".join(missing[:8]))
    if not validate_selection(raw, cands)[0]:
        errors.append("debe quedar al menos una variable con rol `palanca` activa")
    return errors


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
    reasoning: dict[str, Any] | None = None  # cómo razonó el agente (pasos, herramientas, revisión), si lo hizo
    entorno: dict[str, Any] | None = None  # contexto de Croma que vio el modelo (estado y cantidad), si se consultó


class SelectVariablesUseCase:
    def __init__(self, text_model: TextModelPort, system_prompt: str, timeout_s: float = TIMEOUT_S,
                 clock: Callable[[], str] | None = None,
                 entorno: Callable[[CaseStudy], Awaitable[dict[str, Any] | None]] | None = None) -> None:
        self._model, self._system, self._timeout = text_model, system_prompt, timeout_s
        self._entorno = entorno  # Croma primero: contexto del lugar, con su propio tope de tiempo
        self._clock = clock or (lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))

    async def execute(self, project: Project, case: CaseStudy) -> SelectionOutcome:
        family = effective_family(project.base_tipo, case)
        cands = candidates(family, project.tipo, case)
        now = self._clock()
        if not cands:
            raise DomainValidationError("Este caso no emite variables ajustables para su tipo de proyecto.")
        fallback = heuristic_selection(default_selection(project, case), now)
        entorno = await _safe_entorno(self._entorno, case)
        user = json.dumps({
            "proyecto": {"nombre": project.name, "descripcion": project.description[:300], "tipo": project.tipo or None,
                         "familia": family},
            "caso": case_summary(case),
            "entorno": entorno,
            "variables": [
                {"id": v.id, "etiqueta": v.label_for(family), "rol": v.role, "mecanismo": v.mechanism, "unidad": v.unit}
                for v in cands
            ],
        }, ensure_ascii=False)
        info = entorno_summary(entorno)
        try:
            raw = await asyncio.wait_for(self._model.complete_json(self._system, user), self._timeout)
        except Exception:  # noqa: BLE001 - cualquier falla del modelo cae a la heurística
            return SelectionOutcome(fallback, False, 0, "El modelo no respondió.", entorno=info)
        active, dropped = validate_selection(raw, cands)
        if not active:
            return SelectionOutcome(fallback, False, dropped, "La respuesta del modelo no era válida.", entorno=info)
        sel = VariableSelection(active=tuple(active), source="inkling", model=self._model.model_name, selected_at=now)
        return SelectionOutcome(sel, True, dropped, entorno=info)


def croma_entorno(toolbox: Any) -> Callable[[CaseStudy], Awaitable[dict[str, Any] | None]]:
    """Proveedor de contexto para la selección simple: la misma consulta fija a Croma, con su propio presupuesto."""

    async def provider(case: CaseStudy) -> dict[str, Any] | None:
        from digital_twin.application import data_agent as da

        center = case.network.center
        budget = da.Budget(max_steps=1, per_endpoint=2, timeout_s=ENTORNO_TIMEOUT_S)
        return await toolbox.prefetch_transporte(center.lat, center.lon, budget, da.RunState())

    return provider


async def _safe_entorno(
    provider: Callable[[CaseStudy], Awaitable[dict[str, Any] | None]] | None, case: CaseStudy,
) -> dict[str, Any]:
    """Contexto de Croma para el modelo; si falta o falla, el modelo recibe «no disponible» y sigue."""
    if provider is None:
        return {"estado": "no_disponible", "motivo": "sin Croma configurado"}
    try:
        return await asyncio.wait_for(provider(case), ENTORNO_TIMEOUT_S + 2.0) or {"estado": "no_disponible"}
    except Exception:  # noqa: BLE001 - el contexto es un extra
        return {"estado": "no_disponible", "motivo": "falló la consulta"}


def entorno_summary(entorno: dict[str, Any] | None) -> dict[str, Any] | None:
    """Resumen para el panel de pipeline (sin los registros): qué fuente respondió y cuánto."""
    if not entorno:
        return None
    return {k: entorno[k] for k in ("fuente", "estado", "desde_cache", "cantidad", "motivo") if k in entorno}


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
    defaults = {v.id for v in default_selection(project, case)}
    reasons = {a.id: a.reason for a in sel.active} if sel else {}
    cites = {a.id: list(a.citas) for a in sel.active} if sel else {}
    out = []
    for v in for_family(family, project.tipo):
        applicable = v.id in cands
        out.append({
            "id": v.id, "label": v.label_for(family), "role": v.role, "mechanism": v.mechanism, "unit": v.unit,
            "level": v.level, "note": v.note, "proposable": v.proposable, "applicable": applicable,
            "active": applicable and (v.id in defaults if sel is None else v.id in sel.ids),
            "reason": reasons.get(v.id, ""), "citas": cites.get(v.id, []),
        })
    return out


# --- razonamiento con herramientas ------------------------------------------------------------------

REASON_TOOLS = frozenset({"croma_call", "list_organismos", "firecrawl_fallback"})
REASON_MAX_STEPS = 6
REASON_TIMEOUT_S = 45.0
REASON_PER_ENDPOINT = 2
MAX_CITES = 2


def needs_reasoning(project: Project) -> bool:
    """Enrutador: solo se gastan herramientas y cupo cuando hay algo que fundamentar.

    - Tipo fuera del catálogo (p. ej. «Aeropuerto»): el modelo no tiene una receta conocida.
    - El proyecto ya trae documentos oficiales que pueden respaldar la elección.
    Un tipo del catálogo, o sin tipo, usa la selección simple.
    """
    from digital_twin.application.intent import base_tipo_of

    off_catalog = bool(project.tipo) and base_tipo_of(project.tipo) is None
    return off_catalog or len(project.documents) > 0


class ReasonedSelectVariablesUseCase:
    """Selección con un agente acotado: puede consultar fuentes oficiales y revisa su respuesta una vez.

    Si no entrega una selección válida devuelve None y quien llama cae a la selección simple.
    """

    def __init__(self, model: Any, toolbox: Any, system_prompt: str, *, max_steps: int = REASON_MAX_STEPS,
                 timeout_s: float = REASON_TIMEOUT_S, per_endpoint: int = REASON_PER_ENDPOINT,
                 clock: Callable[[], str] | None = None) -> None:
        self._model, self._tools, self._system = model, toolbox, system_prompt
        self._max_steps, self._timeout, self._per_endpoint = max_steps, timeout_s, per_endpoint
        self._clock = clock or (lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"))

    async def execute(self, project: Project, case: CaseStudy) -> SelectionOutcome | None:
        from digital_twin.application import data_agent as da
        from digital_twin.application.bounded_agent import AgentLimits, BoundedAgent, ToolCall, ToolResult

        family = effective_family(project.base_tipo, case)
        cands = candidates(family, project.tipo, case)
        if not cands:
            return None
        budget = da.Budget(max_steps=self._max_steps, per_endpoint=self._per_endpoint, timeout_s=self._timeout)
        state = da.RunState()
        # Croma primero: paquete fijo antes de que el modelo decida nada (no gasta un paso del modelo).
        center = case.network.center
        entorno = await self._tools.prefetch_transporte(center.lat, center.lon, budget, state)
        loc = project.location
        ctx = {
            "proyecto": {"nombre": project.name, "descripcion": project.description[:300], "tipo": project.tipo or None,
                         "familia": family,
                         "ubicacion": {"direccion": loc.address, "comuna": loc.comuna} if loc else None,
                         "documentos": [d.title[:120] for d in project.documents[:8]]},
            "caso": case_summary(case),
            "entorno": entorno,
            "fuentes_firecrawl": self._tools.fuentes.public() if self._tools.has_firecrawl else [],
            "variables": [
                {"id": v.id, "etiqueta": v.label_for(family), "rol": v.role, "mecanismo": v.mechanism, "unidad": v.unit}
                for v in cands
            ],
            "fecha_hoy": datetime.now(timezone.utc).date().isoformat(),
        }
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": self._system},
            {"role": "user", "content": json.dumps(ctx, ensure_ascii=False)},
        ]
        schemas = [t for t in da.tool_schemas() if t["function"]["name"] in REASON_TOOLS]
        if self._tools.has_firecrawl:
            from digital_twin.application.city_context import firecrawl_tool_schema

            schemas.append(firecrawl_tool_schema(self._tools.fuentes))

        async def run_tool(call: ToolCall) -> ToolResult:
            if call.name not in REASON_TOOLS:
                return ToolResult(json.dumps({"error": f"Herramienta no disponible aquí: {call.name}"}), progress=False)
            before = len(state.seen_urls)
            body = await self._tools.run(call, budget, state)
            return ToolResult(body, progress=len(state.seen_urls) > before)

        def parse(text: str) -> dict[str, Any] | None:
            parsed = da.parse_final_json(text)
            return parsed if parsed is not None and "variables" in parsed else None

        outcome = await BoundedAgent(self._model, AgentLimits(
            max_tool_calls_per_turn=2, max_total_tool_calls=6, max_no_progress_turns=2, max_reviews=1,
        )).run(
            messages=messages, schemas=schemas, budget=budget, run_tool=run_tool, parse_final=parse,
            review=lambda raw: selection_errors(raw, cands),
            timeout_label="Tiempo agotado esperando al modelo.",
            nudge="Entrega ahora SOLO el JSON final con `variables`.",
        )
        info = {**outcome.to_dict(), "steps": budget.steps, "croma_calls": dict(budget.croma_calls),
                "firecrawl_calls": state.firecrawl_calls, "croma_por_necesidad": dict(state.croma_outcome),
                "urls_vistas": len(state.seen_urls)}
        if outcome.final is None:
            return None
        active, dropped = validate_selection(outcome.final, cands)
        if not active:
            return None
        cites = _verified_cites(outcome.final, state.seen_urls)
        active = [ActiveVariable(a.id, a.reason, cites.get(a.id, ())) for a in active]
        sel = VariableSelection(active=tuple(active), source="inkling", model=self._model.model_name,
                                selected_at=self._clock())
        return SelectionOutcome(sel, True, dropped, reasoning=info, entorno=entorno_summary(entorno))


def _verified_cites(raw: Any, seen_urls: set[str]) -> dict[str, tuple[str, ...]]:
    """Solo se conserva una cita si la URL apareció en un resultado de herramienta de esta corrida."""
    out: dict[str, tuple[str, ...]] = {}
    for it in raw.get("variables", []) if isinstance(raw, dict) else []:
        if not isinstance(it, dict) or not isinstance(it.get("id"), str):
            continue
        raw_cites = it.get("citas") if isinstance(it.get("citas"), list) else [it.get("cita")]
        urls = [str(c).strip() for c in raw_cites if isinstance(c, str) and str(c).strip() in seen_urls]
        if urls:
            out[it["id"]] = tuple(f"url:{u}" for u in dict.fromkeys(urls))[:MAX_CITES]
    return out
