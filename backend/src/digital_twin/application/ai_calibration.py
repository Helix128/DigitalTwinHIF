"""Calibración de supuestos con IA y explicación de resultados.

Límite duro: la IA propone ENTRADAS (parámetros) con justificación; jamás calcula demoras, colas ni
VPN. Toda salida del modelo se valida (parámetro existente, límites físicos, citas verificables,
cifras presentes en la entrada) y un humano confirma antes de aplicar.
"""

from __future__ import annotations

import asyncio
import json
import math
import re
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Protocol

from digital_twin.application.assumptions import (
    ParamSpec,
    apply_overrides,
    canonicalize,
    catalog,
    validate_value,
)
from digital_twin.application.documents import (
    MAX_CHARS_PER_DOC,
    ReadDocumentUseCase,
    TextModelPort,
    numbers_in,
)
from digital_twin.application.ports import CaseRepositoryPort
from digital_twin.application.projects import ProjectRepository
from digital_twin.domain.documents import STATUS_PUBLICADO, STATUS_SUPUESTO, DocumentExtract, SourceDocument
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import CaseStudy
from digital_twin.domain.project import AssumptionOverride, Project

HORAS = ("punta_manana", "punta_tarde", "valle")
CONFIANZAS = ("alta", "media", "baja")
MAX_SUGGESTIONS = 12
MAX_REASON_CHARS = 240
LLM_TIMEOUT_S = 80.0

DocLookup = Callable[[str], "tuple[SourceDocument, DocumentExtract] | None"]


class PromptProviderPort(Protocol):
    def get(self, name: str) -> str: ...


# --- citas ------------------------------------------------------------------------------------

def citation_key(c: dict[str, Any]) -> str:
    if "doc_id" in c:
        return f"doc:{c['doc_id']}#p{c['page']}"
    if "osm_tag" in c:
        return f"osm:{c['osm_tag']}"
    return f"url:{c['url']}"


def _fmt(v: float) -> str:
    return f"{v:g}"


def verify_citations(
    raw: Any,
    value: float,
    case: CaseStudy,
    lookup: DocLookup,
    osm_tags: tuple[str, ...] = (),
) -> tuple[list[dict[str, Any]], str]:
    """Devuelve (citas verificadas, status). `publicado` solo si alguna cita verificada lo respalda."""
    if not isinstance(raw, list):
        return [], STATUS_SUPUESTO
    wanted = numbers_in(_fmt(value))
    ok: list[dict[str, Any]] = []
    publicado = False
    for c in raw:
        if not isinstance(c, dict):
            continue
        doc_id, page = c.get("doc_id"), c.get("page")
        if isinstance(doc_id, str) and isinstance(page, int) and not isinstance(page, bool):
            found = lookup(doc_id)
            if found is None or not 1 <= page <= len(found[1].pages):
                continue
            if not wanted <= numbers_in(found[1].pages[page - 1]):
                continue
            ok.append({"doc_id": doc_id, "page": page})
            publicado = publicado or found[0].status == STATUS_PUBLICADO
        elif isinstance(c.get("osm_tag"), str) and c["osm_tag"] in osm_tags:
            if wanted <= numbers_in(c["osm_tag"]):
                ok.append({"osm_tag": c["osm_tag"]})
                publicado = True
        elif isinstance(c.get("url"), str):
            ev = next((e for e in case.evidence if e.source_url == c["url"]), None)
            if ev is None or not wanted <= numbers_in(f"{ev.value} {ev.notes}"):
                continue
            ok.append({"url": c["url"]})
            publicado = publicado or ev.status.value in ("publicado", "observado")
    return ok, STATUS_PUBLICADO if ok and publicado else STATUS_SUPUESTO


# --- validación de sugerencias ---------------------------------------------------------------

@dataclass(frozen=True)
class CalibrationSuggestion:
    parametro: str
    valor_actual: float
    valor_sugerido: float
    rango: tuple[float, float]
    unidad: str
    status: str
    citas: tuple[dict[str, Any], ...]
    razonamiento: str
    confianza: str
    limites: tuple[float, float]

    def to_dict(self) -> dict[str, Any]:
        return {
            "parametro": self.parametro,
            "valor_actual": self.valor_actual,
            "valor_sugerido": self.valor_sugerido,
            "rango": list(self.rango),
            "unidad": self.unidad,
            "status": self.status,
            "citas": list(self.citas),
            "razonamiento": self.razonamiento,
            "confianza": self.confianza,
            "limites": list(self.limites),
            "informado_por_ia": self.status == STATUS_SUPUESTO,
        }


_METRIC_NUM = re.compile(r"(?i)\b(vpn|demora\w*|cola\w*)\b.*\d|\d.*\b(vpn|demora\w*|cola\w*)\b")


def _clean_reason(text: Any) -> str | None:
    t = " ".join(str(text or "").split())
    if not t or _METRIC_NUM.search(t):
        return None
    return t if len(t) <= MAX_REASON_CHARS else t[: MAX_REASON_CHARS - 1].rstrip() + "…"


def _num(x: Any) -> float | None:
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x):
        return None
    return float(x)


def validate_suggestions(
    raw: Any,
    case: CaseStudy,
    lookup: DocLookup,
    osm_tags: tuple[str, ...] = (),
) -> tuple[list[CalibrationSuggestion], list[dict[str, str]]]:
    items = raw.get("suggestions") if isinstance(raw, dict) else None
    known = {s.parametro: s for s in catalog(case)}
    out: list[CalibrationSuggestion] = []
    dropped: list[dict[str, str]] = []
    seen: set[str] = set()
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        name = str(it.get("parametro") or "")

        def drop(why: str, name: str = name) -> None:
            dropped.append({"parametro": name, "motivo": why})

        canon = canonicalize(case, name, known)
        if canon is None:
            drop("parámetro inexistente en el caso")
            continue
        if canon in seen:
            drop("duplicado")
            continue
        spec: ParamSpec = known[canon]
        try:
            value = validate_value(spec, it.get("valor_sugerido"))
            apply_overrides(case, [(canon, value)])  # ciclo, verdes y flujos coherentes
        except DomainValidationError as exc:
            drop(str(exc))
            continue
        reason = _clean_reason(it.get("razonamiento"))
        if reason is None:
            drop("razonamiento vacío o con métricas de resultado")
            continue
        lo, hi = value, value
        rg = it.get("rango")
        if isinstance(rg, list) and len(rg) == 2 and all(_num(x) is not None for x in rg):
            lo, hi = min(float(rg[0]), value), max(float(rg[1]), value)
        lo, hi = max(lo, spec.minimo), min(hi, spec.maximo)
        conf = str(it.get("confianza") or "").lower()
        citas, status = verify_citations(it.get("citas"), value, case, lookup, osm_tags)
        seen.add(canon)
        out.append(CalibrationSuggestion(
            parametro=canon, valor_actual=spec.valor_actual, valor_sugerido=value, rango=(lo, hi),
            unidad=spec.unidad, status=status, citas=tuple(citas), razonamiento=reason,
            confianza=conf if conf in CONFIANZAS else "baja", limites=(spec.minimo, spec.maximo),
        ))
        if len(out) == MAX_SUGGESTIONS:
            break
    return out, dropped


# --- calibrar ---------------------------------------------------------------------------------

@dataclass(frozen=True)
class CalibrationContext:
    descripcion: str = ""
    documentos_ids: tuple[str, ...] = ()
    hora: str | None = None
    dia: str | None = None
    osm_tags: tuple[str, ...] = ()
    evidencia: tuple[dict[str, Any], ...] = ()  # ítems de un EvidencePack (solo contexto adicional)


@dataclass(frozen=True)
class CalibrationResult:
    suggestions: list[CalibrationSuggestion]
    descartadas: list[dict[str, str]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    model_used: bool = False
    ocr_used: bool = False


def case_digest(case: CaseStudy) -> dict[str, Any]:
    """Resumen de ENTRADAS del caso para el prompt (nada de resultados simulados)."""
    return {
        "id": case.id,
        "nombre": case.name,
        "resumen": case.summary,
        "centro": {"lat": case.network.center.lat, "lon": case.network.center.lon},
        "tramos": [
            {"id": lk.id, "nombre": lk.name, "pistas": lk.lanes, "largo_m": lk.length_m,
             "flujo_saturacion_vph": lk.saturation_flow_vph, "vel_libre_kmh": lk.free_flow_speed_kmh,
             "entrada_externa": lk.is_external_entry, "transversal": lk.is_transversal,
             "estado": lk.data_status.value}
            for lk in case.network.links
        ],
        "intersecciones": [{"id": i.id, "nombre": i.name} for i in case.network.intersections],
        "planes": [
            {"id": p.id, "interseccion": p.intersection_id, "ciclo_s": p.cycle_s,
             "estado": p.data_status.value,
             "fases": [{"id": f.id, "nombre": f.name, "peatonal": f.pedestrian_phase} for f in p.phases]}
            for p in case.base_plans
        ],
        "demanda": [{"id": d.id, "etiqueta": d.label, "horizonte_s": d.horizon_s,
                     "estado": d.data_status.value, "notas": d.notes} for d in case.demand_profiles],
        "evidencia": [
            {"metric": e.metric, "value": e.value, "unit": e.unit, "period": e.period,
             "source_url": e.source_url, "status": e.status.value}
            for e in case.evidence
        ],
        "brechas_de_datos": list(case.data_gaps),
    }


class CalibrateUseCase:
    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        text_model: TextModelPort,
        prompts: PromptProviderPort,
        reader: ReadDocumentUseCase | None = None,
        timeout_s: float = LLM_TIMEOUT_S,
    ) -> None:
        self._repo = case_repo
        self._model = text_model
        self._prompts = prompts
        self._reader = reader
        self._timeout = timeout_s

    async def execute(self, case_id: str, ctx: CalibrationContext) -> CalibrationResult:
        if ctx.hora is not None and ctx.hora not in HORAS:
            raise DomainValidationError(f"hora inválida: {ctx.hora!r}; usa {', '.join(HORAS)}")
        case = self._repo.get_case(case_id)
        warnings: list[str] = []
        loaded: dict[str, tuple[SourceDocument, DocumentExtract]] = {}
        for doc_id in ctx.documentos_ids:
            if self._reader is None:
                warnings.append("Lectura de documentos no disponible")
                break
            try:
                loaded[doc_id] = await self._reader.execute(doc_id)
            except Exception as exc:  # noqa: BLE001 - OCR/red/no encontrado: se informa y se sigue
                warnings.append(f"Documento {doc_id} omitido: {exc}")
        docs_blob = [
            {"doc_id": d, "titulo": doc.title, "estado": doc.status, "url": doc.url,
             "paginas": [{"page": i, "texto": t} for i, t in enumerate(ex.pages, start=1)]}
            for d, (doc, ex) in loaded.items()
        ]
        for blob in docs_blob:  # tope de caracteres por documento (igual que el borrador de proyecto)
            budget = MAX_CHARS_PER_DOC
            for p in blob["paginas"]:
                p["texto"] = p["texto"][: max(budget, 0)]
                budget -= len(p["texto"])
        payload = {
            "contexto": {"descripcion": ctx.descripcion, "hora": ctx.hora, "dia": ctx.dia,
                         "osm_tags": list(ctx.osm_tags)},
            "caso": case_digest(case),
            "catalogo_parametros": [s.to_dict() for s in catalog(case)],
            "documentos": docs_blob,
        }
        if ctx.evidencia:
            payload["evidencia_publica"] = list(ctx.evidencia)[:30]
        user = json.dumps(payload, ensure_ascii=False, default=str)
        system = self._prompts.get("calibrate_assumptions")
        try:
            raw = await asyncio.wait_for(self._model.complete_json(system, user), self._timeout)
        except Exception as exc:  # noqa: BLE001
            warnings.append(f"Modelo no disponible: {exc}")
            return CalibrationResult([], [], warnings, False, bool(loaded))
        valid, dropped = validate_suggestions(
            raw, case, lambda i: loaded.get(i), ctx.osm_tags
        )
        if isinstance(raw, dict) and isinstance(raw.get("notas"), str) and raw["notas"].strip():
            warnings.append(" ".join(raw["notas"].split())[:300])
        return CalibrationResult(valid, dropped, warnings, True, bool(loaded))


# --- aplicar ----------------------------------------------------------------------------------

@dataclass(frozen=True)
class AcceptedSuggestion:
    parametro: str
    valor: float
    razonamiento: str = ""
    citas: tuple[dict[str, Any], ...] = ()
    confianza: str = "baja"
    source: str = "ia"


@dataclass(frozen=True)
class ApplyResult:
    project: Project
    created: bool
    aplicadas: list[str]
    rechazadas: list[dict[str, str]]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class ApplyCalibrationUseCase:
    """Guarda overrides en un proyecto de usuario (si el origen es demo/plantilla, deriva uno nuevo)."""

    def __init__(
        self,
        project_repo: ProjectRepository,
        case_repo: CaseRepositoryPort,
        lookup: DocLookup,
        clock: Callable[[], str] = _utc_now,
    ) -> None:
        self._projects = project_repo
        self._cases = case_repo
        self._lookup = lookup
        self._clock = clock

    def execute(
        self,
        *,
        project_id: str | None,
        case_id: str | None,
        aceptadas: list[AcceptedSuggestion],
        confirmed_by_human: bool,
    ) -> ApplyResult:
        if confirmed_by_human is not True:
            raise DomainValidationError("Se requiere confirmación humana (confirmed_by_human=true)")
        if not aceptadas:
            raise DomainValidationError("No hay supuestos aceptados para aplicar")
        now = self._clock()
        created = False
        if project_id:
            project = self._projects.get(project_id)
            base_id = project.base_case_id
        elif case_id:
            project, base_id = None, case_id
        else:
            raise DomainValidationError("Indica project_id o case_id")
        if project is None or not project.editable:
            src = project
            project = Project(
                id=f"p-{uuid.uuid4().hex[:12]}",
                name=f"{(src.name if src else self._cases.get_case(base_id).name)} (calibrado)",
                kind="user", base_case_id=base_id, created_at=now, updated_at=now,
                description=src.description if src else "",
                location=src.location if src else None,
                mode=src.mode if src else "existente",
            )
            created = True
        base = self._cases.get_case(base_id)
        effective = apply_overrides(base, [(o.parametro, o.valor) for o in project.assumption_overrides])
        known = {s.parametro: s for s in catalog(effective)}
        new: list[AssumptionOverride] = []
        rejected: list[dict[str, str]] = []
        for a in aceptadas:
            canon = canonicalize(effective, a.parametro, known)
            if canon is None:
                rejected.append({"parametro": a.parametro, "motivo": "parámetro inexistente en el caso"})
                continue
            try:
                value = validate_value(known[canon], a.valor)
                apply_overrides(effective, [(canon, value)])
            except DomainValidationError as exc:
                rejected.append({"parametro": a.parametro, "motivo": str(exc)})
                continue
            citas, status = verify_citations(list(a.citas), value, effective, self._lookup)
            new.append(AssumptionOverride(
                parametro=canon, valor=value, unidad=known[canon].unidad, status=status,
                razonamiento=(_clean_reason(a.razonamiento) or "")[:MAX_REASON_CHARS],
                citas=tuple(citation_key(c) for c in citas),
                confianza=a.confianza if a.confianza in CONFIANZAS else "baja",
                source=a.source if a.source in ("ia", "manual") else "ia", applied_at=now,
            ))
        if not new:
            raise DomainValidationError(
                "Ningún supuesto aceptado es válido: "
                + "; ".join(f"{r['parametro']}: {r['motivo']}" for r in rejected)
            )
        merged = project.with_assumption_overrides(tuple(new), now)
        # combinación completa debe ser coherente (ciclos, verdes, flujos)
        apply_overrides(base, [(o.parametro, o.valor) for o in merged.assumption_overrides])
        self._projects.save(merged)
        return ApplyResult(merged, created, [o.parametro for o in new], rejected)


# --- explicar resultado -----------------------------------------------------------------------

_EXPLAIN_DISCLAIMER = (
    "Es una proyección de simulación, no un resultado observado; la demanda, los semáforos y la "
    "ocupación de entrada son supuestos hasta verificarlos."
)


def allowed_numbers(obj: Any) -> set[str]:
    """Dígitos (sin separadores) de todo número de la entrada, también redondeado a 0-2 decimales."""
    out: set[str] = set()

    def walk(x: Any) -> None:
        if isinstance(x, bool) or x is None:
            return
        if isinstance(x, (int, float)):
            if isinstance(x, float) and not math.isfinite(x):
                return
            v = abs(float(x))
            out.update(numbers_in(repr(x)))
            for k in range(3):
                s = f"{round(v, k):.{k}f}"
                out.update(numbers_in(s))
                if "." in s:
                    out.update(numbers_in(s.rstrip("0").rstrip(".")))
        elif isinstance(x, str):
            out.update(numbers_in(x))
        elif isinstance(x, dict):
            for k, val in x.items():
                out.update(numbers_in(str(k)))
                walk(val)
        elif isinstance(x, (list, tuple)):
            for val in x:
                walk(val)

    walk(obj)
    return out


def _find(d: Any, key: str) -> Any:
    if isinstance(d, dict):
        if key in d:
            return d[key]
        for v in d.values():
            if (r := _find(v, key)) is not None:
                return r
    elif isinstance(d, list):
        for v in d:
            if (r := _find(v, key)) is not None:
                return r
    return None


def _n(x: Any) -> str | None:
    return _fmt(float(x)) if isinstance(x, (int, float)) and not isinstance(x, bool) else None


def template_explanation(comparison: Any) -> dict[str, Any]:
    """Respaldo determinista: usa solo valores presentes en la entrada, sin cifras derivadas."""
    first = comparison
    if isinstance(comparison, dict) and isinstance(comparison.get("comparisons"), list):
        first = comparison["comparisons"][0] if comparison["comparisons"] else {}
    elif isinstance(comparison, list):
        first = comparison[0] if comparison else {}
    pct, delta = _n(_find(first, "delta_delay_pct")), _find(first, "delta_delay_pct")
    puntos: list[str] = []
    if first and _find(first, "proposal_rejected_for_spillover") is True:
        veredicto = "La propuesta fue rechazada porque traslada la fila a otro tramo."
    elif pct and isinstance(delta, (int, float)):
        word = "baja" if delta < 0 else "sube" if delta > 0 else "no cambia"
        veredicto = (
            f"En la simulación la propuesta {word} la demora total en {_fmt(abs(float(delta)))} % "
            "respecto de la base, con los mismos viajes."
            if delta
            else "En la simulación la propuesta no cambia la demora total respecto de la base."
        )
    else:
        veredicto = "No hay cifras de comparación suficientes para resumir el resultado."
    base, prop = _find(first, "base"), _find(first, "proposal")
    b_delay, p_delay = _n(_find(base, "total_delay_veh_min")), _n(_find(prop, "total_delay_veh_min"))
    if b_delay and p_delay:
        puntos.append(f"Demora total: {b_delay} veh-min en la base y {p_delay} veh-min con la propuesta.")
    b_ok, p_ok, req = (_n(_find(base, "completed_trips")), _n(_find(prop, "completed_trips")),
                       _n(_find(base, "requested_trips")))
    if b_ok and p_ok and req:
        puntos.append(f"Viajes completados: {b_ok} en la base y {p_ok} con la propuesta, de {req} solicitados.")
    alerts = _find(first, "spillover_alerts")
    if isinstance(alerts, list):
        puntos.append(
            "El simulador detectó traslado de fila hacia otros tramos." if alerts
            else "No se detectan traslados de fila a otros tramos."
        )
    rec = _find(first, "recommendation")
    if isinstance(rec, str) and rec.strip():
        puntos.append(" ".join(rec.split())[:200])
    return {"veredicto": veredicto, "puntos": puntos[:5], "advertencias": [_EXPLAIN_DISCLAIMER]}


def _clean_explanation(raw: Any, allowed: set[str]) -> tuple[dict[str, Any] | None, set[str]]:
    if not isinstance(raw, dict):
        return None, set()
    ver = " ".join(str(raw.get("veredicto") or "").split())
    if not ver:
        return None, set()
    puntos = [" ".join(str(p).split()) for p in raw.get("puntos") or [] if str(p).strip()][:5]
    adv = [" ".join(str(p).split()) for p in raw.get("advertencias") or [] if str(p).strip()][:4]
    extra = numbers_in(" ".join([ver, *puntos, *adv])) - allowed
    if extra:
        return None, extra
    return {"veredicto": ver[:400], "puntos": puntos, "advertencias": adv or [_EXPLAIN_DISCLAIMER]}, set()


@dataclass(frozen=True)
class ExplainResult:
    veredicto: str
    puntos: list[str]
    advertencias: list[str]
    source: str  # modelo | plantilla
    intentos: int

    @property
    def texto(self) -> str:
        return " ".join([self.veredicto, *self.puntos])


class ExplainResultUseCase:
    def __init__(self, text_model: TextModelPort, prompts: PromptProviderPort, timeout_s: float = 40.0) -> None:
        self._model = text_model
        self._prompts = prompts
        self._timeout = timeout_s

    async def execute(self, comparison: Any) -> ExplainResult:
        if not comparison:
            raise DomainValidationError("Falta el resumen de la comparación")
        allowed = allowed_numbers(comparison)
        base_user = json.dumps(comparison, ensure_ascii=False, default=str)[:12000]
        system = self._prompts.get("explain_result")
        user, attempts = base_user, 0
        for _ in range(2):
            attempts += 1
            try:
                raw = await asyncio.wait_for(self._model.complete_json(system, user), self._timeout)
            except Exception:  # noqa: BLE001 - sin key, red o JSON inválido: plantilla
                break
            clean, extra = _clean_explanation(raw, allowed)
            if clean is not None:
                return ExplainResult(clean["veredicto"], clean["puntos"], clean["advertencias"], "modelo", attempts)
            user = (
                f"{base_user}\n\nTu respuesta anterior usó cifras que no están en la entrada"
                f"{': ' + ', '.join(sorted(extra)) if extra else ' o tenía formato inválido'}. "
                "Reescribe usando SOLO cifras de la entrada (tal cual o redondeadas) o palabras."
            )
        t = template_explanation(comparison)
        return ExplainResult(t["veredicto"], t["puntos"], t["advertencias"], "plantilla", attempts)
