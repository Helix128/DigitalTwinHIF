"""Rutas IA de calibración de supuestos y explicación de resultados.

La IA propone ENTRADAS con cita/justificación; el humano confirma; el simulador calcula.
"""

from __future__ import annotations

from dataclasses import asdict
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from digital_twin.application.decision_brief import DecisionBriefUseCase
from digital_twin.application.ai_calibration import (
    AcceptedSuggestion,
    ApplyCalibrationUseCase,
    CalibrateUseCase,
    CalibrationContext,
    DocLookup,
    ExplainResultUseCase,
)
from digital_twin.application.assumptions import OverriddenCaseRepository, apply_overrides, catalog
from digital_twin.application.documents import ReadDocumentUseCase
from digital_twin.application.projects import (
    GetProjectUseCase,
    ProjectNotFoundError,
    RemoveAssumptionOverrideUseCase,
)
from digital_twin.application.use_cases import CompareScenariosUseCase, OptimizeSignalPlanUseCase
from digital_twin.domain.variables import spec_for_param
from digital_twin.domain.errors import (
    AssumptionOverrideNotFoundError,
    CaseNotFoundError,
    DomainValidationError,
)
from digital_twin.infrastructure.ai.prompt_library import PromptLibrary, default_library
from digital_twin.infrastructure.optimization.constrained_signal_optimizer import (
    ConstrainedSignalOptimizer,
)
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)
from digital_twin.interfaces.http import dependencies, routes_documents

router = APIRouter(tags=["ai-calibration"])


def get_prompts() -> PromptLibrary:
    return default_library()


class ContextoDTO(BaseModel):
    descripcion: str = Field(default="", max_length=2000)
    documentos_ids: list[str] = Field(default_factory=list)
    hora: Literal["punta_manana", "punta_tarde", "valle"] | None = None
    dia: str | None = None
    osm_tags: list[str] = Field(default_factory=list)


class CalibrateRequest(BaseModel):
    case_id: str | None = None
    project_id: str | None = None
    contexto: ContextoDTO | None = None
    evidence_pack_id: str | None = None  # si falta, se usa el último paquete del proyecto (si existe)


class AcceptedDTO(BaseModel):
    parametro: str
    valor_sugerido: float | None = None
    valor: float | None = None
    razonamiento: str = ""
    citas: list[dict[str, Any]] = Field(default_factory=list)
    confianza: str = "baja"
    source: Literal["ia", "manual"] = "ia"


class ApplyRequest(BaseModel):
    case_id: str | None = None
    project_id: str | None = None
    aceptadas: list[AcceptedDTO] = Field(default_factory=list)
    confirmed_by_human: bool = False


class ExplainRequest(BaseModel):
    comparison: Any


class DecisionBriefRequest(BaseModel):
    options: Any  # la respuesta de POST /options/evaluate que el cliente ya tiene


def _provider() -> str:
    return "inkling" if dependencies.get_settings().inkling_api_key else "mistral"


def _store_lookup() -> DocLookup:
    store = routes_documents.get_store()

    def lookup(doc_id: str):  # type: ignore[no-untyped-def]
        found, extract = store.get(doc_id), store.get_extract(doc_id)
        return (found[0], extract) if found and extract else None

    return lookup


def _http(exc: Exception) -> HTTPException:
    if isinstance(exc, (CaseNotFoundError, ProjectNotFoundError, AssumptionOverrideNotFoundError)):
        return HTTPException(404, str(exc))
    if isinstance(exc, DomainValidationError):
        return HTTPException(403 if "solo lectura" in str(exc) else 422, str(exc))
    raise exc


def _resolve(case_id: str | None, project_id: str | None):  # type: ignore[no-untyped-def]
    """(case_id base, repositorio de casos con overrides del proyecto si aplica)."""
    inner = dependencies.get_case_repository()
    if project_id:
        project = GetProjectUseCase(dependencies.get_project_repository()).execute(project_id)
        overrides = [(o.parametro, o.valor) for o in project.assumption_overrides]
        return project.base_case_id, OverriddenCaseRepository(inner, overrides)
    if not case_id:
        raise DomainValidationError("Indica case_id o project_id")
    return case_id, inner


def build_project_compare_use_case(project_id: str, case_id: str) -> CompareScenariosUseCase:
    """Comparación sobre el caso derivado del proyecto (base + overrides; no toca cases/**)."""
    base_id, repo = _resolve(None, project_id)
    if case_id != base_id:
        raise DomainValidationError(
            f"case_id '{case_id}' no coincide con el caso base del proyecto ('{base_id}')"
        )
    return CompareScenariosUseCase(case_repo=repo, simulator=DiscreteQueueTrafficSimulator())


def build_project_optimize_use_case(project_id: str, case_id: str) -> OptimizeSignalPlanUseCase:
    """Optimizador sobre el caso derivado del proyecto (base + overrides)."""
    base_id, repo = _resolve(None, project_id)
    if case_id != base_id:
        raise DomainValidationError(
            f"case_id '{case_id}' no coincide con el caso base del proyecto ('{base_id}')"
        )
    return OptimizeSignalPlanUseCase(
        case_repo=repo,
        optimizer=ConstrainedSignalOptimizer(simulator=DiscreteQueueTrafficSimulator()),
    )


def _pack_items(pack_id: str | None, project_id: str | None) -> tuple[dict[str, Any], ...]:
    """Ítems del paquete de evidencia (por id o último del proyecto) como contexto adicional."""
    store = dependencies.get_evidence_pack_store()
    if pack_id:
        pack = store.get(pack_id)
        if pack is None:
            raise DomainValidationError(f"Paquete de evidencia '{pack_id}' no encontrado")
    elif project_id:
        pack = store.latest_for(project_id)
    else:
        pack = None
    if pack is None:
        return ()
    return tuple(
        {k: v for k, v in asdict(i).items() if v not in (None, "")} for i in pack.items
    )


@router.post("/api/ai/calibrate")
async def calibrate(req: CalibrateRequest) -> dict:
    text = routes_documents.get_text_model()
    ctx = req.contexto or ContextoDTO()
    try:
        case_id, repo = _resolve(req.case_id, req.project_id)
        reader = ReadDocumentUseCase(routes_documents.get_store(), routes_documents.get_ocr())
        evidencia = _pack_items(req.evidence_pack_id, req.project_id)
        result = await CalibrateUseCase(repo, text, get_prompts(), reader).execute(
            case_id,
            CalibrationContext(
                descripcion=ctx.descripcion, documentos_ids=tuple(ctx.documentos_ids),
                hora=ctx.hora, dia=ctx.dia, osm_tags=tuple(ctx.osm_tags), evidencia=evidencia,
            ),
        )
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    return {
        "suggestions": [s.to_dict() for s in result.suggestions],
        "descartadas": result.descartadas,
        "warnings": result.warnings,
        "pipeline": {
            "text_model": text.model_name if result.model_used else None,
            "ocr_model": routes_documents.get_ocr().model_name if result.ocr_used else None,
            "provider": _provider() if result.model_used else None,
            "prompt_version": get_prompts().version("calibrate_assumptions"),
        },
    }


@router.post("/api/ai/calibrate/apply")
def calibrate_apply(req: ApplyRequest) -> dict:
    from digital_twin.interfaces.http.routes_projects import _dump

    accepted = [
        AcceptedSuggestion(
            parametro=a.parametro,
            valor=a.valor_sugerido if a.valor_sugerido is not None else (a.valor if a.valor is not None else float("nan")),
            razonamiento=a.razonamiento, citas=tuple(a.citas), confianza=a.confianza, source=a.source,
        )
        for a in req.aceptadas
    ]
    try:
        result = ApplyCalibrationUseCase(
            dependencies.get_project_repository(), dependencies.get_case_repository(), _store_lookup()
        ).execute(
            project_id=req.project_id, case_id=req.case_id, aceptadas=accepted,
            confirmed_by_human=req.confirmed_by_human,
        )
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    return {
        "project": _dump(result.project),
        "created": result.created,
        "aplicadas": result.aplicadas,
        "rechazadas": result.rechazadas,
    }


@router.delete("/api/projects/{project_id}/assumption-overrides/{parametro:path}")
def remove_assumption_override(project_id: str, parametro: str) -> dict:
    """Quita un ajuste aplicado. Devuelve el proyecto; el cliente re-simula con la misma demanda."""
    from digital_twin.interfaces.http.routes_projects import _dump

    try:
        project = RemoveAssumptionOverrideUseCase(dependencies.get_project_repository()).execute(
            project_id, parametro
        )
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    return {"project": _dump(project), "removed": parametro}


@router.get("/api/projects/{project_id}/effective-case")
def effective_case(project_id: str) -> dict:
    """Caso del proyecto con sus overrides aplicados (lo que usa el simulador)."""
    try:
        base_id, repo = _resolve(None, project_id)
        return asdict(repo.get_case(base_id))
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc


@router.get("/api/projects/{project_id}/assumptions")
def project_assumptions(project_id: str) -> dict:
    """Catálogo editable de parámetros del caso efectivo del proyecto (edición manual sin IA)."""
    try:
        base_id, repo = _resolve(None, project_id)
        case = repo.get_case(base_id)
    except (CaseNotFoundError, DomainValidationError) as exc:
        raise _http(exc) from exc
    return {
        "project_id": project_id,
        "case_id": base_id,
        "assumptions": [
            {
                **spec.to_dict(),
                "variable_id": (v.id if (v := spec_for_param(spec.parametro)) else None),
                "etiqueta": spec.descripcion,
                "entero": spec.entero,
            }
            for spec in catalog(case)
        ],
    }


@router.post("/api/ai/explain")
async def explain(req: ExplainRequest) -> dict:
    text = routes_documents.get_text_model()
    try:
        r = await ExplainResultUseCase(text, get_prompts()).execute(req.comparison)
    except DomainValidationError as exc:
        raise _http(exc) from exc
    return {
        "texto": r.texto,
        "titular": r.titular,
        "resumen": r.resumen,
        "puntos": r.puntos,
        "que_hacer": r.que_hacer,
        "advertencias": r.advertencias,
        "source": _provider() if r.source == "modelo" else "plantilla",
        "validated": True,
        "pipeline": {
            "text_model": text.model_name if r.source == "modelo" else None,
            "ocr_model": None,
            "intentos": r.intentos,
        },
    }


@router.post("/api/ai/decision-brief")
async def decision_brief(req: DecisionBriefRequest) -> dict:
    text = routes_documents.get_text_model()
    try:
        r = await DecisionBriefUseCase(text, get_prompts()).execute(req.options)
    except DomainValidationError as exc:
        raise _http(exc) from exc
    return {
        "titular": r.titular, "resumen": r.resumen, "opcion_id": r.opcion_id, "compromisos": r.compromisos,
        "que_falta": r.que_falta, "que_hacer": r.que_hacer, "advertencias": r.advertencias,
        "hechos": r.facts, "source": _provider() if r.source == "modelo" else "plantilla", "validated": True,
        "pipeline": {"text_model": text.model_name if r.source == "modelo" else None, "ocr_model": None,
                     "intentos": r.intentos},
    }
