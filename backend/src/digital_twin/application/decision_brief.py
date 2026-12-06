"""Ayuda a decidir sobre la evaluación de opciones: el código decide qué se puede afirmar, Inkling solo lo redacta.

Entrada: la respuesta de `/options/evaluate` que el cliente ya tiene (no se vuelve a simular).
El código calcula, sin modelo: quién está en el frente, en qué eje gana cada uno, quién queda dominado y por quién,
si hay ranking (solo con pesos, siempre `supuesto`) y las advertencias obligatorias. El modelo recibe esos hechos y
devuelve texto; un validador rechaza cifras ajenas, opciones dominadas o descartadas como mejores, y lenguaje de
aprobación. Si el modelo falla o es rechazado, sale una plantilla determinista armada con los mismos hechos.
"""

from __future__ import annotations

import asyncio
import json
import re
from dataclasses import dataclass
from typing import Any

from digital_twin.application.ai_calibration import (
    PromptProviderPort,
    _sentences,
    _text_list,
    _words,
    allowed_numbers,
    forbidden_terms_in,
    numbers_in,
)
from digital_twin.application.documents import TextModelPort
from digital_twin.domain.errors import DomainValidationError

# Ejes del evaluador (menor es mejor) con su nombre para una persona.
AXIS_LABELS = {
    "mobility": "minutos perdidos en fila",
    "mobility_pending": "viajes sin completar",
    "hospital_access": "fila junto a hospitales y centros de salud",
    "exposed_population": "personas expuestas a la fila",
    "capex": "costo de obra",
}
BASE_ID = "base"
MAX_TITULAR_WORDS, MAX_RESUMEN_WORDS, MAX_RESUMEN_SENTENCES = 14, 60, 3
MAX_ITEMS, MAX_ITEM_WORDS, MAX_QUE_HACER_WORDS = 3, 22, 25
_APPROVAL = re.compile(
    r"aprobad|aprobaci|aprueb|autoriz|oficial|garantiz|certificad|avalad|luz verde|validad[ao] por|confirmad[ao] por",
    re.IGNORECASE)
# Frases que declaran una opción como la mejor: solo pueden coincidir con la ganadora que fija el código.
_SUPERLATIVE = re.compile(r"\b(la mejor|mejor opci|ganadora|ganador|lidera|encabeza|conviene elegir|se impone|supera a las dem)",
                          re.IGNORECASE)
MAX_INPUT_CHARS = 300_000
MAX_LABEL, MAX_LISTED = 120, 12


def _num(x: Any) -> float | None:
    return float(x) if isinstance(x, (int, float)) and not isinstance(x, bool) else None


def _requested(cand: dict[str, Any]) -> float | None:
    return _num((((cand.get("criteria") or {}).get("mobility") or {}).get("detail") or {}).get("requested_trips"))


_AXIS_CRITERION = {"mobility": "mobility", "mobility_pending": "mobility", "hospital_access": "hospital_access",
                   "exposed_population": "exposed_population", "capex": "capex"}
_UNIT_WORDS = {"veh·min": "minutos de vehículos en fila", "veh-min": "minutos de vehículos en fila"}


def _criterion_info(base: dict[str, Any], axis: str) -> dict[str, str]:
    if axis == "mobility_pending":
        return {"unidad": "viajes", "estatus": "estimado"}
    c = (base.get("criteria") or {}).get(_AXIS_CRITERION[axis]) or {}
    unit = str(c.get("unit") or "")
    return {"unidad": _UNIT_WORDS.get(unit, unit), "estatus": str(c.get("status") or "")}


def _clean_label(text: Any, fallback: str) -> str:
    """Nombre que viene del cliente: corto y sin lenguaje de aprobación (iría tal cual a la plantilla y al modelo)."""
    t = " ".join(str(text or "").split())[:MAX_LABEL]
    return fallback if not t or _APPROVAL.search(t) else t


def build_facts(options: Any) -> dict[str, Any]:
    """Hechos de decisión calculados por código. Cualquier entrada malformada es DomainValidationError (422)."""
    try:
        if len(json.dumps(options, default=str)) > MAX_INPUT_CHARS:
            raise DomainValidationError("La evaluación es demasiado grande para resumirla")
        return _build_facts(options)
    except DomainValidationError:
        raise
    except (KeyError, TypeError, AttributeError, ValueError, StopIteration) as exc:
        raise DomainValidationError(f"La evaluación de opciones está mal formada ({type(exc).__name__})") from exc


def _build_facts(options: Any) -> dict[str, Any]:  # noqa: C901
    if not isinstance(options, dict) or not isinstance(options.get("baseline"), dict):
        raise DomainValidationError("Falta la evaluación de opciones (baseline y candidatos)")
    base = options["baseline"]
    cands = [c for c in options.get("candidates") or [] if isinstance(c, dict) and c.get("id")]
    pool = {BASE_ID: base, **{c["id"]: c for c in cands}}
    if len(pool) != len(cands) + 1:
        raise DomainValidationError("Hay opciones con el mismo id")
    trips = {_requested(c) for c in pool.values()}
    if len(trips) != 1 or None in trips or not options.get("demand_fingerprint"):
        raise DomainValidationError(
            "Las opciones no comparten los mismos viajes solicitados: no se puede decidir entre ellas")
    discarded = [d for d in options.get("discarded") or [] if isinstance(d, dict)]
    discarded_ids = {str(d.get("id")) for d in discarded}
    dominated = {str(k): [str(x) for x in v if str(x) in pool] for k, v in (options.get("dominated") or {}).items()
                 if str(k) in pool}
    if not options.get("front"):
        raise DomainValidationError("La evaluación no trae el frente de opciones: no se inventa uno")
    front = [f for f in dict.fromkeys(options["front"]) if f in pool and f not in dominated and f not in discarded_ids]
    if not front:
        raise DomainValidationError("Ninguna opción del frente es válida")
    axes = [a for a in options.get("axes_used") or [] if a in AXIS_LABELS]

    def label(cid: str) -> str:
        return "Plan base sin intervención" if cid == BASE_ID else _clean_label(pool[cid].get("label"), str(cid))

    def value(cid: str, axis: str) -> float | None:
        return _num((pool[cid].get("axes") or {}).get(axis))

    best_on: dict[str, list[str]] = {cid: [] for cid in front}
    for axis in axes:
        vals = {cid: value(cid, axis) for cid in front if value(cid, axis) is not None}
        if len(vals) > 1:
            lo = min(vals.values())
            holders = [cid for cid, v in vals.items() if v == lo]
            if len(holders) == 1:  # un empate no es «ganar»: nadie lo reclama
                best_on[holders[0]].append(AXIS_LABELS[axis])

    weights = options.get("weights") or None
    if weights and not (isinstance(weights, dict) and sum(v for v in weights.values() if isinstance(v, (int, float))) > 0):
        weights = None  # pesos en cero no ordenan nada: no hay ranking que presentar
    ranking = [r for r in options.get("ranking") or [] if r in pool] if weights else []
    facts: dict[str, Any] = {
        "viajes_solicitados": next(iter(trips)),
        "ejes_comparados": [AXIS_LABELS[a] for a in axes],
        "unidad_y_estatus_por_eje": {AXIS_LABELS[a]: _criterion_info(base, a) for a in axes},
        "plan_base": {a: value(BASE_ID, a) for a in axes},
        "opciones_en_el_frente": [
            {"id": cid, "nombre": label(cid), "valores": {AXIS_LABELS[a]: value(cid, a) for a in axes},
             "gana_en": best_on[cid]}
            for cid in front
        ],
        "dominadas": [
            {"id": cid, "nombre": label(cid), "la_supera": [label(x) for x in by]}
            for cid, by in list(dominated.items())[:MAX_LISTED]
        ],
        "descartadas": [{"id": str(d.get("id")), "nombre": _clean_label(d.get("label"), str(d.get("id"))),
                         "motivo": " ".join(str(d.get("reason") or "").split())[:200]}
                        for d in discarded[:MAX_LISTED]],
        "orden_por_pesos": (
            {"estatus": "supuesto", "pesos": weights, "orden": [{"id": r, "nombre": label(r)} for r in ranking]}
            if ranking else None),
        "hay_un_solo_ganador": False,
        "opciones_comparadas": len(pool),
        "opciones_en_el_frente_n": len(front),
    }
    winner = front[0] if len(front) == 1 else next((r for r in ranking if r in front), None)
    facts["hay_un_solo_ganador"] = winner is not None
    facts["advertencias_obligatorias"] = _mandatory(options, discarded, dominated, pool, label)
    facts["_ids"] = {"frente": front, "dominadas": sorted(dominated), "descartadas": sorted(discarded_ids),
                     "todas": sorted(pool), "ganadora": winner}
    return facts


def _mandatory(options: dict[str, Any], discarded: list[dict[str, Any]], dominated: dict[str, list[str]],
               pool: dict[str, Any], label: Any) -> list[str]:
    out: list[str] = []
    if discarded:
        out.append(f"{len(discarded)} opciones se descartaron por no cumplir las reglas del simulador.")
    if options.get("truncated"):
        out.append("Se agotó el tiempo: no se probaron todas las opciones del conjunto.")
    for axis, why in (options.get("axes_dropped") or {}).items():
        if axis in AXIS_LABELS:
            out.append(f"Sin dato para «{AXIS_LABELS[axis]}»: ese criterio no entra en la comparación.")
    if any(note for note in options.get("notes") or [] if "CAPEX" in str(note)):
        out.append("Hay opciones sin costo de obra estimable: no se comparan por costo.")
    if options.get("complements"):
        out.append("Hay medidas que el simulador no representa; no tienen cifras de tránsito.")
    out.append("Es una simulación con demanda supuesta, no una medición ni una medida aprobada.")
    return out


def briefing(facts: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in facts.items() if not k.startswith("_")}


# ---------------------------------------------------------------------------------------------- plantilla
def template_brief(facts: dict[str, Any]) -> dict[str, Any]:
    front = facts["opciones_en_el_frente"]
    order = (facts["orden_por_pesos"] or {}).get("orden") or []
    if len(front) == 1:
        only = front[0]
        titular = ("Mantener el plan base: ninguna opción lo supera." if only["id"] == BASE_ID
                   else f"{only['nombre']} supera a las demás opciones.")
        opcion = only["id"]
    elif order and facts["_ids"]["ganadora"] is not None:
        top = next(o for o in order if o["id"] == facts["_ids"]["ganadora"])
        titular = f"Con los pesos supuestos, la mejor es {top['nombre']}."
        opcion = top["id"]
    else:
        titular = "No hay una opción mejor en todo: depende de qué priorices."
        opcion = None
    compromisos = [
        f"{o['nombre']}: gana en {', '.join(o['gana_en'])}." for o in front if o["gana_en"]
    ][:MAX_ITEMS]
    resumen = (f"Se compararon {facts['opciones_comparadas']} opciones con los mismos "
               f"{facts['viajes_solicitados']:g} viajes. "
               f"Quedan {facts['opciones_en_el_frente_n']} sin ser superadas en todos los criterios.")
    return {
        "titular": titular, "resumen": resumen, "opcion_id": opcion, "compromisos": compromisos,
        "que_falta": [], "que_hacer": "Elige qué criterio priorizar y vuelve a simular esa opción con datos reales.",
    }


# ---------------------------------------------------------------------------------------------- validación
def _sentences_of(text: str) -> list[str]:
    return [p for p in re.split(r"(?<=[.!?;])\s+", text) if p.strip()]


def _claim_errors(texts: list[str], facts: dict[str, Any]) -> list[str]:
    """Una frase que declara «la mejor» solo puede nombrar a la ganadora del código; si no hay, ninguna frase la declara."""
    front = {o["id"]: o["nombre"] for o in facts["opciones_en_el_frente"]}
    winner = facts["_ids"]["ganadora"]
    losers = [n["nombre"] for n in (*facts["dominadas"], *facts["descartadas"])]
    errs: list[str] = []
    for text in texts:
        for sent in _sentences_of(text):
            if not _SUPERLATIVE.search(sent):
                continue
            low = sent.lower()
            if winner is None:
                errs.append("no hay ganadora única: no declares una mejor opción")
            elif front[winner].lower() not in low:
                errs.append("la frase que declara la mejor opción no nombra a la ganadora que fija el sistema")
            else:
                rest = low
                for name in sorted(front.values(), key=len, reverse=True):  # «Más verde» dentro de «Más verde a X» no cuenta
                    rest = rest.replace(name.lower(), " ")
                if any(re.search(r"(?<!\w)" + re.escape(n.lower()) + r"(?!\w)", rest) for n in losers):
                    errs.append("declaras como mejor una opción dominada o descartada")
    return list(dict.fromkeys(errs))


def validate_brief(raw: Any, facts: dict[str, Any]) -> tuple[dict[str, Any] | None, list[str]]:  # noqa: C901
    if not isinstance(raw, dict):
        return None, ["la respuesta no es un objeto JSON con titular, resumen, opcion_id, compromisos, que_falta, que_hacer"]
    clean = lambda k: " ".join(str(raw.get(k) or "").split())  # noqa: E731
    titular, resumen, que_hacer = clean("titular"), clean("resumen"), clean("que_hacer")
    compromisos, que_falta = _text_list(raw.get("compromisos")), _text_list(raw.get("que_falta"))
    opcion = raw.get("opcion_id")
    ids = facts["_ids"]
    errs: list[str] = []
    for name, val in (("titular", titular), ("resumen", resumen), ("que_hacer", que_hacer)):
        if not val:
            errs.append(f"falta {name}")
    if _words(titular) > MAX_TITULAR_WORDS:
        errs.append(f"titular de {_words(titular)} palabras (máx {MAX_TITULAR_WORDS})")
    if _words(resumen) > MAX_RESUMEN_WORDS or _sentences(resumen) > MAX_RESUMEN_SENTENCES:
        errs.append(f"resumen de máx {MAX_RESUMEN_WORDS} palabras y {MAX_RESUMEN_SENTENCES} frases")
    if _words(que_hacer) > MAX_QUE_HACER_WORDS or _sentences(que_hacer) > 1:
        errs.append(f"que_hacer debe ser 1 frase de máx {MAX_QUE_HACER_WORDS} palabras")
    for name, items in (("compromisos", compromisos), ("que_falta", que_falta)):
        if len(items) > MAX_ITEMS or any(_words(i) > MAX_ITEM_WORDS for i in items):
            errs.append(f"{name}: máx {MAX_ITEMS} ítems de {MAX_ITEM_WORDS} palabras")
    # Quién puede ser «la mejor»: solo el frente; sin ganador único, ninguna.
    if opcion is not None and opcion not in ids["frente"]:
        errs.append("opcion_id debe ser null o una opción del frente (no dominada ni descartada)")
    elif opcion != ids["ganadora"]:
        errs.append("opcion_id debe ser la ganadora que fija el sistema"
                    if ids["ganadora"] else "no hay un ganador único: opcion_id debe ser null")
    todo = " ".join([titular, resumen, que_hacer, *compromisos, *que_falta])
    errs += _claim_errors([titular, resumen, *compromisos], facts)
    if _APPROVAL.search(todo):
        errs.append("no afirmes aprobación, autorización ni garantías: es una simulación")
    if bad := forbidden_terms_in(todo):
        errs.append("usaste términos técnicos prohibidos: " + ", ".join(bad))
    if extra := numbers_in(todo) - allowed_numbers(briefing(facts)):
        errs.append("cifras que no están en la entrada: " + ", ".join(sorted(extra)))
    if errs:
        return None, errs
    return {"titular": titular, "resumen": resumen, "opcion_id": opcion, "compromisos": compromisos,
            "que_falta": que_falta, "que_hacer": que_hacer}, []


@dataclass(frozen=True)
class DecisionBrief:
    titular: str
    resumen: str
    opcion_id: str | None
    compromisos: list[str]
    que_falta: list[str]
    que_hacer: str
    advertencias: list[str]  # las pone el código, no el modelo
    facts: dict[str, Any]
    source: str  # modelo | plantilla
    intentos: int


class DecisionBriefUseCase:
    def __init__(self, text_model: TextModelPort, prompts: PromptProviderPort, timeout_s: float = 40.0) -> None:
        self._model, self._prompts, self._timeout = text_model, prompts, timeout_s

    async def execute(self, options: Any) -> DecisionBrief:
        facts = build_facts(options)
        base_user = json.dumps(briefing(facts), ensure_ascii=False, default=str)
        system = self._prompts.get("decision_brief")
        user, attempts, chosen, source = base_user, 0, None, "plantilla"
        for _ in range(2):
            attempts += 1
            try:
                raw = await asyncio.wait_for(self._model.complete_json(system, user), self._timeout)
            except Exception:  # noqa: BLE001 - sin clave, red o JSON inválido: plantilla
                break
            chosen, errs = validate_brief(raw, facts)
            if chosen is not None:
                source = "modelo"
                break
            user = (f"{base_user}\n\nTu respuesta anterior fue rechazada: {'; '.join(errs)}. "
                    "Reescríbela usando solo opciones y cifras de la entrada.")
        chosen = chosen or template_brief(facts)
        return DecisionBrief(
            chosen["titular"], chosen["resumen"], chosen["opcion_id"], chosen["compromisos"], chosen["que_falta"],
            chosen["que_hacer"], list(facts["advertencias_obligatorias"]), briefing(facts), source, attempts)
