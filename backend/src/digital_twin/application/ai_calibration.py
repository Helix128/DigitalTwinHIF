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
    exact_numbers_in,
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
    wanted = exact_numbers_in(_fmt(value))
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
            if not wanted <= exact_numbers_in(found[1].pages[page - 1]):
                continue
            ok.append({"doc_id": doc_id, "page": page})
            publicado = publicado or found[0].status == STATUS_PUBLICADO
        elif isinstance(c.get("osm_tag"), str) and c["osm_tag"] in osm_tags:
            if wanted <= exact_numbers_in(c["osm_tag"]):
                ok.append({"osm_tag": c["osm_tag"]})  # etiqueta enviada por el cliente: no basta para `publicado`
        elif isinstance(c.get("url"), str):
            ev = next((e for e in case.evidence if e.source_url == c["url"]), None)
            if ev is None or not wanted <= exact_numbers_in(f"{ev.value} {ev.notes}"):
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

_EXPLAIN_DISCLAIMER = "Es una simulación, no una medición en la calle: los datos de entrada son supuestos."

# Límites de la explicación (persona no técnica, ~20 s de lectura).
MAX_TITULAR_WORDS = 14
MAX_RESUMEN_WORDS = 60
MAX_RESUMEN_SENTENCES = 3
MAX_PUNTOS = 3
MAX_PUNTO_WORDS = 18
MAX_QUE_HACER_WORDS = 25
MAX_ADVERTENCIAS = 2
MAX_ADVERTENCIA_WORDS = 25

FORBIDDEN_TERMS = (
    "veh-min", "veh/min", "vehmin", "veh min", "spillback", "spillover", "derrame", "transversal",
    "transversales", "link", "links", "fase", "fases", "offset", "traslado de fila", "traslados de fila",
    "total_delay", "delta_",
)
_FORBIDDEN_RE = re.compile(
    r"(?<![\w-])(" + "|".join(re.escape(t) for t in sorted(FORBIDDEN_TERMS, key=len, reverse=True)) + r")(?![\w-])",
    re.IGNORECASE,
)


def forbidden_terms_in(text: str) -> list[str]:
    return sorted({m.group(1).lower() for m in _FORBIDDEN_RE.finditer(text)})


def _add_rounded(out: set[str], v: float) -> None:
    for k in range(3):  # entero, 1 y 2 decimales (mitades hacia arriba y hacia el par)
        trunc = math.floor(v * 10**k + 1e-9) / 10**k  # truncar también es un redondeo trivial: 553,45 -> 553,4
        for r in (round(v, k), round(v + 10 ** -(k + 6), k), trunc):
            s = f"{r:.{k}f}"
            out.update(numbers_in(s))
            if "." in s:
                out.update(numbers_in(s.rstrip("0").rstrip(".")))
    for step in (10, 100, 1000):  # "unos 6.400": solo si el valor es al menos 10 veces el paso
        if v >= step * 10 or (step == 10 and v >= 100):
            out.update(numbers_in(str(int(round(v / step) * step))))


def allowed_numbers(obj: Any) -> set[str]:
    """Dígitos (sin separadores) de todo número de la entrada y sus redondeos triviales
    (entero, 1-2 decimales, decenas/centenas/miles para cifras grandes)."""
    out: set[str] = set()

    def walk(x: Any) -> None:
        if isinstance(x, bool) or x is None:
            return
        if isinstance(x, (int, float)):
            if isinstance(x, float) and not math.isfinite(x):
                return
            out.update(numbers_in(repr(x)))
            _add_rounded(out, abs(float(x)))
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


def _first(comparison: Any) -> Any:
    if isinstance(comparison, dict) and isinstance(comparison.get("comparisons"), list):
        return comparison["comparisons"][0] if comparison["comparisons"] else {}
    if isinstance(comparison, list):
        return comparison[0] if comparison else {}
    return comparison


def _num(x: Any) -> float | None:
    return float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) else None


def _say(v: float) -> str:
    """Cifra como la diría una persona: miles con punto, sin decimales salvo cifras chicas."""
    if abs(v) >= 100:
        return f"{round(v):,}".replace(",", ".")
    r = round(v, 1)
    return str(int(r)) if r == int(r) else str(r).replace(".", ",")


def _briefing(comparison: Any) -> dict[str, Any]:
    """Entrada del modelo sin jerga ni datos de sobra; toda cifra viene tal cual de la comparación."""
    first = _first(comparison)
    base, prop = _find(first, "base"), _find(first, "proposal")
    out: dict[str, Any] = {}
    for key, src in (("demanda", _find(first, "demand_label")),
                     ("cambio_en_minutos_perdidos_pct", _find(first, "delta_delay_pct")),
                     ("propuesta_descartada", _find(first, "proposal_rejected_for_spillover"))):
        if src is not None:
            out[key] = src
    if isinstance(_find(first, "spillover_alerts"), list):
        out["la_fila_llega_a_la_esquina_anterior"] = _severe_spill(first)
    for label, run in (("sin_cambio", base), ("con_propuesta", prop)):
        if isinstance(run, dict):
            r = {k: run.get(k) for k in ("total_delay_veh_min", "completed_trips", "requested_trips",
                                         "pending_in_network", "pending_external") if run.get(k) is not None}
            if "total_delay_veh_min" in r:
                r["minutos_perdidos"] = r.pop("total_delay_veh_min")
            if "completed_trips" in r:
                r["viajes_completados"] = r.pop("completed_trips")
            if "requested_trips" in r:
                r["viajes_solicitados"] = r.pop("requested_trips")
            if "pending_in_network" in r:
                r["viajes_pendientes_en_la_red"] = r.pop("pending_in_network")
            if "pending_external" in r:
                r["viajes_pendientes_fuera_de_la_red"] = r.pop("pending_external")
            out[label] = r
    alerts = _find(first, "spillover_alerts")
    if isinstance(alerts, list):
        out["calles_donde_la_fila_llega_a_la_esquina_anterior"] = [
            {"calle": a.get("link_name"), "es_calle_lateral": a.get("is_transversal"),
             "fila_max_sin_cambio": a.get("base_max_queue"), "fila_max_con_propuesta": a.get("proposal_max_queue")}
            for a in alerts[:4] if isinstance(a, dict)
        ]
    metrics = _find(prop, "link_metrics") if isinstance(prop, dict) else None
    if isinstance(metrics, list):
        top = sorted((m for m in metrics if isinstance(m, dict) and _num(m.get("max_queue_veh"))),
                     key=lambda m: -float(m["max_queue_veh"]))[:3]
        if top:
            out["calles_con_mas_fila_con_propuesta"] = [
                {"calle": m.get("link_name"), "es_calle_lateral": m.get("is_transversal"),
                 "fila_max_vehiculos": m.get("max_queue_veh")} for m in top]
    rec = _find(first, "recommendation")
    if isinstance(rec, str) and rec.strip():
        out["nota_del_simulador"] = " ".join(rec.split())[:300]
    return out


def _severe_spill(first: Any) -> bool:
    """Igual que el simulador: fila que empeora o se devuelve por una calle lateral."""
    alerts = _find(first, "spillover_alerts")
    return isinstance(alerts, list) and any(
        isinstance(a, dict) and (a.get("spillback_worsened") is True or a.get("is_transversal") is True)
        for a in alerts)


def template_explanation(comparison: Any) -> dict[str, Any]:
    """Respaldo determinista, corto y simple: solo valores presentes en la entrada."""
    first = _first(comparison)
    delta = _num(_find(first, "delta_delay_pct"))
    # `proposal_rejected_for_spillover` del simulador también es True si solo sube la demora;
    # decir "la fila llega a la esquina anterior" exige una alerta real.
    rejected = bool(first) and _severe_spill(first)
    base, prop = _find(first, "base"), _find(first, "proposal")
    b_d, p_d = _num(_find(base, "total_delay_veh_min")), _num(_find(prop, "total_delay_veh_min"))
    b_ok, p_ok, req = (_num(_find(base, "completed_trips")), _num(_find(prop, "completed_trips")),
                       _num(_find(base, "requested_trips")))
    alerts = _find(first, "spillover_alerts")
    calles = [str(a.get("link_name")) for a in alerts if isinstance(a, dict) and a.get("link_name")] \
        if isinstance(alerts, list) else []
    puntos: list[str] = []
    resumen: list[str] = []
    if rejected:
        titular = "Con este cambio empeora: la fila llega a la esquina anterior."
        que_hacer = "Prueba otra versión que no bloquee la esquina anterior."
    elif delta is None:
        titular = "No hay cifras suficientes para saber si mejora o empeora."
        que_hacer = "Vuelve a simular para obtener la comparación."
    elif delta < 0:
        titular = f"Mejora: baja un {_say(abs(delta))} % el tiempo perdido en la fila."
        que_hacer = "Si te convence, revisa los supuestos antes de proponerlo."
    elif delta > 0:
        titular = f"Empeora: sube un {_say(delta)} % el tiempo perdido en la fila."
        que_hacer = "Prueba otra versión antes de proponerlo."
    else:
        titular = "No hay diferencia en el tiempo perdido en la fila."
        que_hacer = "Prueba un cambio mayor para ver si hay efecto."
    if b_d is not None and p_d is not None:
        resumen.append(f"Los minutos perdidos pasan de {_say(b_d)} a {_say(p_d)} con los mismos viajes.")
    if rejected:
        resumen.append("Se descartó porque la fila de una calle llegaría a la esquina anterior.")
    if b_ok is not None and p_ok is not None and req is not None:
        puntos.append(f"Completan su viaje {_say(p_ok)} de {_say(req)} (sin cambio: {_say(b_ok)}).")
    if calles:
        puntos.append(f"Fila hasta la esquina anterior en: {', '.join(calles[:2])}.")
    elif isinstance(alerts, list):
        puntos.append("Ninguna fila llega a la esquina anterior.")
    if not resumen:
        resumen.append("Faltan datos para comparar los minutos perdidos.")
    return {"titular": titular, "resumen": " ".join(resumen), "puntos": puntos[:MAX_PUNTOS],
            "que_hacer": que_hacer, "advertencias": [_EXPLAIN_DISCLAIMER]}


def _words(t: str) -> int:
    return len(t.split())


def _sentences(t: str) -> int:
    return len([x for x in re.split(r"(?<=[.!?])\s+", t.strip()) if x.strip(" .!?")])


def _text_list(x: Any) -> list[str]:
    return [" ".join(str(p).split()) for p in x if str(p).strip()] if isinstance(x, list) else []


_GOOD = re.compile(r"^\W*(mejora|conviene|ayuda|baja)", re.I)
_BAD = re.compile(r"^\W*(empeora|no conviene|sube)", re.I)


def direction_errors(titular: str, comparison: Any) -> list[str]:
    """El titular no puede contradecir el signo de la comparación ni una fila que bloquea."""
    first = _first(comparison)
    delta = _num(_find(first, "delta_delay_pct"))
    spill = _severe_spill(first)
    if _GOOD.match(titular) and ((delta is not None and delta > 0) or spill):
        return ["el titular dice que mejora, pero la propuesta empeora o bloquea la esquina anterior"]
    if _BAD.match(titular) and delta is not None and delta < 0 and not spill:
        return ["el titular dice que empeora, pero los minutos perdidos bajan"]
    return []


def validate_explanation(
    raw: Any, allowed: set[str], comparison: Any = None
) -> tuple[dict[str, Any] | None, list[str]]:
    """Devuelve (explicación limpia, errores). Cualquier error rechaza: no se recorta nada."""
    if not isinstance(raw, dict):
        return None, ["la respuesta no es un objeto JSON con titular, resumen, puntos, que_hacer, advertencias"]
    titular = " ".join(str(raw.get("titular") or "").split())
    resumen = " ".join(str(raw.get("resumen") or "").split())
    que_hacer = " ".join(str(raw.get("que_hacer") or "").split())
    puntos, adv = _text_list(raw.get("puntos")), _text_list(raw.get("advertencias"))
    errs: list[str] = []
    if not titular:
        errs.append("falta titular")
    if not resumen:
        errs.append("falta resumen")
    if not que_hacer:
        errs.append("falta que_hacer")
    if _words(titular) > MAX_TITULAR_WORDS:
        errs.append(f"titular de {_words(titular)} palabras (máx {MAX_TITULAR_WORDS})")
    if _words(resumen) > MAX_RESUMEN_WORDS:
        errs.append(f"resumen de {_words(resumen)} palabras (máx {MAX_RESUMEN_WORDS})")
    if _sentences(resumen) > MAX_RESUMEN_SENTENCES:
        errs.append(f"resumen con {_sentences(resumen)} frases (máx {MAX_RESUMEN_SENTENCES})")
    if len(puntos) > MAX_PUNTOS:
        errs.append(f"{len(puntos)} puntos (máx {MAX_PUNTOS})")
    errs += [f"punto de {_words(p)} palabras (máx {MAX_PUNTO_WORDS}): «{p[:40]}»" for p in puntos
             if _words(p) > MAX_PUNTO_WORDS]
    if _words(que_hacer) > MAX_QUE_HACER_WORDS or _sentences(que_hacer) > 1:
        errs.append(f"que_hacer debe ser 1 frase de máx {MAX_QUE_HACER_WORDS} palabras")
    if len(adv) > MAX_ADVERTENCIAS:
        errs.append(f"{len(adv)} advertencias (máx {MAX_ADVERTENCIAS})")
    errs += [f"advertencia de {_words(a)} palabras (máx {MAX_ADVERTENCIA_WORDS})" for a in adv
             if _words(a) > MAX_ADVERTENCIA_WORDS]
    todo = " ".join([titular, resumen, que_hacer, *puntos, *adv])
    if bad := forbidden_terms_in(todo):
        errs.append("usaste términos técnicos prohibidos: " + ", ".join(bad))
    if extra := numbers_in(todo) - allowed:
        errs.append("cifras que no están en la entrada: " + ", ".join(sorted(extra)))
    if comparison is not None:
        errs += direction_errors(titular, comparison)
    if errs:
        return None, errs
    return {"titular": titular, "resumen": resumen, "puntos": puntos, "que_hacer": que_hacer,
            "advertencias": adv}, []


@dataclass(frozen=True)
class ExplainResult:
    titular: str
    resumen: str
    puntos: list[str]
    que_hacer: str
    advertencias: list[str]
    source: str  # modelo | plantilla
    intentos: int

    @property
    def texto(self) -> str:
        return self.resumen


class ExplainResultUseCase:
    def __init__(self, text_model: TextModelPort, prompts: PromptProviderPort, timeout_s: float = 40.0) -> None:
        self._model = text_model
        self._prompts = prompts
        self._timeout = timeout_s

    async def execute(self, comparison: Any) -> ExplainResult:
        if not comparison:
            raise DomainValidationError("Falta el resumen de la comparación")
        allowed = allowed_numbers(comparison)
        base_user = json.dumps(_briefing(comparison), ensure_ascii=False, default=str)[:6000]
        system = self._prompts.get("explain_result")
        user, attempts = base_user, 0
        for _ in range(2):
            attempts += 1
            try:
                raw = await asyncio.wait_for(self._model.complete_json(system, user), self._timeout)
            except Exception:  # noqa: BLE001 - sin key, red o JSON inválido: plantilla
                break
            clean, errs = validate_explanation(raw, allowed, comparison)
            if clean is not None:
                return ExplainResult(clean["titular"], clean["resumen"], clean["puntos"], clean["que_hacer"],
                                     clean["advertencias"], "modelo", attempts)
            user = (
                f"{base_user}\n\nTu respuesta anterior fue rechazada: {'; '.join(errs)}. "
                "Reescríbela corta y simple, usando solo cifras de la entrada (o su redondeo) y sin jerga."
            )
        t = template_explanation(comparison)
        return ExplainResult(t["titular"], t["resumen"], t["puntos"], t["que_hacer"], t["advertencias"],
                             "plantilla", attempts)
