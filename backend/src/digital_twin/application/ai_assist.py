"""Sugerencias contextuales y borrador de plan inicial. La IA solo redacta; nunca calcula métricas."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
from dataclasses import dataclass
from typing import Any

from digital_twin.application.documents import TextModelPort, numbers_in
from digital_twin.application.ports import CaseRepositoryPort
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import CaseStudy

MAX_SUGGESTIONS = 4
MAX_TEXT_CHARS = 90
LLM_TIMEOUT_S = 8.0
KINDS = ("propuesta", "pregunta")
TIPOS = ("acceso_comercial", "interseccion", "corredor")

_SUGG_SYSTEM = (
    "Eres asistente de ingeniería de tránsito en Chile. Propón hasta 4 ideas cortas para probar en "
    "un simulador, en español chileno, con verbo de acción en infinitivo (Dar, Agregar, Probar, Reducir) "
    "o como pregunta que empiece con ¿. Cada una <90 caracteres. NO inventes cifras ni calles: cita "
    "solo ids de la lista. Responde SOLO JSON: {\"suggestions\":[{\"text\":str,\"kind\":\"propuesta\"|"
    "\"pregunta\",\"refs\":[id,...]}]}"
)


@dataclass(frozen=True)
class Suggestion:
    text: str
    kind: str
    refs: tuple[str, ...]


def _short(name: str, room: int) -> str:
    name = re.sub(r"\s+", " ", name).strip()
    return name if len(name) <= room else name[: max(room - 1, 1)].rstrip() + "…"


def _is_action(text: str, kind: str) -> bool:
    if kind == "pregunta":
        return text.startswith("¿") and text.endswith("?")
    first = re.sub(r"[^\wáéíóúñ]", "", text.split(" ", 1)[0].lower())
    return len(first) >= 3 and first.endswith(("ar", "er", "ir", "ír"))


def _graph_ids(case: CaseStudy) -> dict[str, str]:
    ids = {link.id: link.name for link in case.network.links}
    ids.update({i.id: i.name for i in case.network.intersections})
    return ids


def validate_suggestions(raw: Any, ids: dict[str, str]) -> list[Suggestion]:
    items = raw.get("suggestions") if isinstance(raw, dict) else None
    out: list[Suggestion] = []
    seen: set[str] = set()
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        text = " ".join(str(it.get("text") or "").split())
        kind = str(it.get("kind") or "propuesta").lower()
        refs = it.get("refs")
        if kind not in KINDS or not text or len(text) >= MAX_TEXT_CHARS or text in seen:
            continue
        if not isinstance(refs, list) or not refs or not all(isinstance(r, str) and r in ids for r in refs):
            continue
        if not _is_action(text, kind):
            continue
        seen.add(text)
        out.append(Suggestion(text, kind, tuple(refs)))
        if len(out) == MAX_SUGGESTIONS:
            break
    return out


def graph_suggestions(case: CaseStudy, last_run: dict[str, Any] | None = None) -> list[Suggestion]:
    """Respaldo determinista desde el grafo (y alertas de la última corrida si existen)."""
    links = case.network.links
    by_id = {link.id: link for link in links}
    alerts = [a for a in (last_run or {}).get("alerts") or [] if isinstance(a, dict)]
    def _q(a: dict[str, Any]) -> float:
        v = a.get("proposal_max_queue") or a.get("delta_queue") or 0
        return float(v) if isinstance(v, (int, float)) else 0.0

    worst = sorted((a for a in alerts if a.get("link_id") in by_id), key=lambda a: -_q(a))
    entries = [lk for lk in links if lk.is_external_entry and not lk.is_transversal] or list(links)
    first = by_id[worst[0]["link_id"]] if worst else entries[0]
    second = next(
        (by_id[a["link_id"]] for a in worst[1:] if a["link_id"] != first.id),
        next((lk for lk in sorted(links, key=lambda x: x.lanes) if lk.id != first.id and lk.lanes >= 1), first),
    )
    transv = next((lk for lk in links if lk.is_transversal), None)
    inters = case.network.intersections
    out = [
        Suggestion(f"Dar más verde a {_short(first.name, 60)}", "propuesta", (first.id,)),
        Suggestion(f"Agregar pista en {_short(second.name, 60)}", "propuesta", (second.id,)),
    ]
    if transv is not None:
        out.append(
            Suggestion(f"¿Se traslada la fila a {_short(transv.name, 45)}?", "pregunta", (transv.id,))
        )
    if inters:
        out.append(
            Suggestion(f"Probar otro desfase en {_short(inters[0].name, 55)}", "propuesta", (inters[0].id,))
        )
    return out[:MAX_SUGGESTIONS]


class SuggestionCache:
    """Caché en memoria por case_id + hash(last_run)."""

    def __init__(self) -> None:
        self._data: dict[tuple[str, str], list[Suggestion]] = {}

    @staticmethod
    def key(case_id: str, last_run: dict[str, Any] | None) -> tuple[str, str]:
        blob = json.dumps(last_run or {}, sort_keys=True, default=str, ensure_ascii=False)
        return case_id, hashlib.sha256(blob.encode()).hexdigest()[:16]

    def get(self, key: tuple[str, str]) -> list[Suggestion] | None:
        return self._data.get(key)

    def put(self, key: tuple[str, str], value: list[Suggestion]) -> None:
        if len(self._data) > 256:
            self._data.clear()
        self._data[key] = value


class SuggestUseCase:
    def __init__(
        self,
        case_repo: CaseRepositoryPort,
        text_model: TextModelPort,
        cache: SuggestionCache | None = None,
        timeout_s: float = LLM_TIMEOUT_S,
        system_prompt: str | None = None,
    ) -> None:
        self._system = system_prompt or _SUGG_SYSTEM
        self._repo = case_repo
        self._model = text_model
        self._cache = cache
        self._timeout = timeout_s

    async def execute(
        self, case_id: str, last_run: dict[str, Any] | None = None
    ) -> tuple[list[Suggestion], bool]:
        """Devuelve (sugerencias, usó_modelo). Falla del modelo -> respaldo del grafo."""
        case = self._repo.get_case(case_id)
        key = SuggestionCache.key(case_id, last_run)
        if self._cache is not None and (hit := self._cache.get(key)) is not None:
            return hit, True
        ids = _graph_ids(case)
        listing = "\n".join(f"- {i}: {n}" for i, n in ids.items())
        run = json.dumps(last_run or {}, ensure_ascii=False, default=str)[:2000]
        user = f"Caso: {case.name}\nIds disponibles:\n{listing}\nÚltima corrida (alertas/métricas): {run}"
        try:
            raw = await asyncio.wait_for(self._model.complete_json(self._system, user), self._timeout)
            valid = validate_suggestions(raw, ids)
        except Exception:  # noqa: BLE001 - sin key, red, timeout o JSON inválido: respaldo
            valid = []
        if not valid:
            return graph_suggestions(case, last_run), False
        if self._cache is not None:
            self._cache.put(key, valid)
        return valid, True


_PLAN_SYSTEM = (
    "Eres asistente de ingeniería de tránsito en Chile. Con la ubicación, tipo y objetivo dados, redacta "
    "un plan inicial en español chileno. NO uses cifras que no estén en la entrada ni calcules métricas. "
    "Responde SOLO JSON: {\"nombre\":str,\"resumen\":str,\"preguntas_clave\":[str],"
    "\"medidas_iniciales\":[str],\"datos_faltantes\":[str]}"
)
_PLAN_FALLBACK = {
    "acceso_comercial": ("Acceso comercial", ["¿Cuánta cola genera el acceso en hora punta?", "¿La fila bloquea el tramo previo?"], ["Evaluar más verde al acceso", "Evaluar una pista adicional de ingreso"]),
    "interseccion": ("Intersección semaforizada", ["¿Qué acceso acumula más cola?", "¿Las fases actuales reparten bien el verde?"], ["Evaluar reparto de verde entre fases", "Evaluar coordinación con el cruce vecino"]),
    "corredor": ("Corredor vial", ["¿Dónde se forma la cola principal?", "¿Los paraderos reducen la capacidad?"], ["Evaluar carril o fase dedicada", "Evaluar coordinación de semáforos del corredor"]),
}


def _clean_list(raw: Any, allowed: set[str]) -> list[str]:
    out: list[str] = []
    for x in raw if isinstance(raw, list) else []:
        t = " ".join(str(x).split())
        if t and numbers_in(t) <= allowed:
            out.append(t)
    return out[:8]


class PlanDraftUseCase:
    def __init__(
        self, text_model: TextModelPort, timeout_s: float = 20.0, system_prompt: str | None = None
    ) -> None:
        self._system = system_prompt or _PLAN_SYSTEM
        self._model = text_model
        self._timeout = timeout_s

    async def execute(
        self, *, lat: float, lon: float, address: str, comuna: str, tipo: str, objetivo: str
    ) -> tuple[dict[str, Any], bool]:
        if tipo not in TIPOS:
            raise DomainValidationError(f"tipo inválido: {tipo!r}; usa {', '.join(TIPOS)}")
        if not objetivo.strip():
            raise DomainValidationError("El objetivo no puede estar vacío")
        entrada = f"{address} {comuna} {objetivo} {lat} {lon}"
        allowed = numbers_in(entrada)
        user = (
            f"Ubicación: lat {lat}, lon {lon}, dirección '{address}', comuna '{comuna}'\n"
            f"Tipo: {tipo}\nObjetivo: {objetivo}"
        )
        fb_name, fb_q, fb_m = _PLAN_FALLBACK[tipo]
        raw: dict[str, Any] = {}
        used = True
        try:
            raw = await asyncio.wait_for(self._model.complete_json(self._system, user), self._timeout)
        except Exception:  # noqa: BLE001
            used = False
        if not isinstance(raw, dict):
            raw, used = {}, False

        def _txt(key: str, default: str) -> str:
            v = " ".join(str(raw.get(key) or "").split())
            return v if v and numbers_in(v) <= allowed else default

        draft = {
            "nombre": _txt("nombre", f"{fb_name} {comuna}".strip()),
            "resumen": _txt("resumen", f"Plan inicial ({tipo}): {objetivo.strip()}"),
            "preguntas_clave": _clean_list(raw.get("preguntas_clave"), allowed) or fb_q,
            "medidas_iniciales": _clean_list(raw.get("medidas_iniciales"), allowed) or fb_m,
            "datos_faltantes": _clean_list(raw.get("datos_faltantes"), allowed)
            or ["Aforos de demanda por acceso", "Planes semafóricos vigentes", "Geometría de pistas"],
            "status": "supuesto",
        }
        return draft, used
