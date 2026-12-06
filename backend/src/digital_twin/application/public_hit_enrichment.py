"""Enriquecimiento de hits públicos con Inkling: prioriza por título/keywords, lee el PDF y redacta título + descripción.

Solo usa puertos (`TextModelPort`, `DocumentFetcherPort`, `OcrPort`). El texto generado es un
borrador `estimado`: no reemplaza el título oficial ni aporta cifras que no estén en el PDF.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

from digital_twin.application.documents import (
    MAX_DOCUMENT_BYTES,
    DocumentFetcherPort,
    OcrPort,
    TextModelPort,
    numbers_in,
    validate_content,
    validate_document_url,
)
from digital_twin.application.project_search import PublicProjectHit, _norm
from digital_twin.domain.errors import DomainError

log = logging.getLogger(__name__)

PRIORITY_KEYWORDS: dict[str, int] = {
    "eistu": 4, "imiv": 4, "impacto vial": 4, "mitigacion": 3, "costanera": 3, "tajamar": 3,
    "andres bello": 3, "holanda": 3, "hospital metropolitano": 3, "concesion": 2, "enlace": 2,
    "ampliacion": 2, "mejoramiento": 2, "acceso": 2, "bases de licitacion": 2, "licitacion": 1,
    "paso desnivel": 2, "tercera pista": 2, "intersección": 1, "interseccion": 1, "semaforo": 2,
    "estacionamiento": 1, "centro comercial": 2, "proyecto inmobiliario": 2, "calzada": 1,
    "manual": -3, "decreto": -1, "multa": -3, "designa": -3,
}
_PAGES_TO_READ = 6
_CHARS_TO_READ = 9000
_CACHE_MAX = 256
_cache: OrderedDict[str, "HitEnrichment"] = OrderedDict()


@dataclass(frozen=True)
class HitEnrichment:
    url: str
    priority: float
    read: bool
    ai_title: str = ""
    ai_summary: str = ""
    pages_read: int = 0
    model: str = ""
    status: str = "estimado"
    note: str = ""


def keyword_score(hit: PublicProjectHit, query: str) -> float:
    text = _norm(f"{hit.title} {hit.snippet} {hit.url}")
    score = float(sum(w for k, w in PRIORITY_KEYWORDS.items() if _norm(k) in text))
    score += sum(1.0 for t in _norm(query).split() if len(t) >= 3 and t in text)
    if hit.simulability == "parcial":
        score += 2
    elif hit.simulability == "solo_referencia":
        score -= 3
    return max(-5.0, min(score, 12.0))


_RANK_SYSTEM = (
    "Eres analista de proyectos viales y urbanos en Chile. Recibes títulos y extractos de documentos PDF oficiales. "
    "Puntúa de 0 a 10 cuánto sirve cada documento para modelar una obra concreta (tramo, acceso, enlace, "
    "intersección, estudio de impacto vial) y no una norma, manual o trámite administrativo. "
    'Responde SOLO JSON: {"scores": [{"i": <índice>, "score": <0-10>}]}.'
)
_READ_SYSTEM = (
    "Eres analista de proyectos viales en Chile. Lees extractos de un PDF oficial y entregas un título y una "
    "descripción breve de la obra o proyecto. Usa SOLO lo que dice el texto; no inventes cifras, fechas ni "
    "ubicaciones. Si el texto no permite saber de qué obra trata, deja ambos campos vacíos. "
    'Responde SOLO JSON: {"titulo": "<máx. 110 caracteres>", "descripcion": "<máx. 300 caracteres, 1-2 frases>"}.'
)


def _cache_put(e: HitEnrichment) -> None:
    _cache[e.url] = e
    _cache.move_to_end(e.url)
    while len(_cache) > _CACHE_MAX:
        _cache.popitem(last=False)


class EnrichPublicHitsUseCase:
    def __init__(
        self,
        text_model: TextModelPort,
        fetcher: DocumentFetcherPort,
        ocr: OcrPort,
        *,
        top_k: int = 8,
        max_concurrency: int = 6,
    ) -> None:
        self._text, self._fetcher, self._ocr = text_model, fetcher, ocr
        self._top_k = max(1, top_k)
        self._sem = asyncio.Semaphore(max(1, max_concurrency))

    async def _llm_scores(self, hits: list[PublicProjectHit]) -> dict[int, float]:
        payload = [{"i": i, "titulo": h.title[:200], "extracto": h.snippet[:240]} for i, h in enumerate(hits)]
        try:
            async with self._sem:
                data = await self._text.complete_json(_RANK_SYSTEM, json.dumps(payload, ensure_ascii=False))
        except DomainError as exc:
            log.warning("Inkling no pudo priorizar hits: %s", exc)
            return {}
        out: dict[int, float] = {}
        for row in data.get("scores") or ():
            try:
                out[int(row["i"])] = max(0.0, min(10.0, float(row["score"])))
            except (KeyError, TypeError, ValueError):
                continue
        return out

    async def _read_one(self, hit: PublicProjectHit, priority: float) -> HitEnrichment:
        async with self._sem:
            try:
                validate_document_url(hit.url)
                file = await self._fetcher.download(hit.url, max_bytes=MAX_DOCUMENT_BYTES)
                validate_document_url(file.final_url)
                ctype = validate_content(file.content, file.content_type)
                pages = await self._ocr.read(file.content, ctype, hit.title)
                chosen = [p for p in pages[:_PAGES_TO_READ] if p.strip()]
                text = "\n\n".join(f"[Página {i}]\n{p}" for i, p in enumerate(chosen, 1))[:_CHARS_TO_READ]
                if not text.strip():
                    return HitEnrichment(hit.url, priority, False, note="El PDF no tiene texto legible.")
                data = await self._text.complete_json(
                    _READ_SYSTEM, f"Título oficial del archivo: {hit.title}\n\nTexto:\n{text}"
                )
            except DomainError as exc:
                return HitEnrichment(hit.url, priority, False, note=str(exc)[:200])
            except Exception as exc:  # noqa: BLE001 - un PDF dañado no debe tumbar el lote
                log.warning("Fallo leyendo %s: %s", hit.url, exc)
                return HitEnrichment(hit.url, priority, False, note="No se pudo leer el PDF.")
        title = str(data.get("titulo") or "").strip()[:140]
        summary = str(data.get("descripcion") or "").strip()[:400]
        known = numbers_in(text) | numbers_in(hit.title)
        if numbers_in(f"{title} {summary}") - known:  # cifras que no están en el PDF
            summary = ""
            if numbers_in(title) - known:
                title = ""
        return HitEnrichment(
            hit.url, priority, True, title, summary, len(chosen), self._text.model_name,
            note="" if (title or summary) else "Inkling no encontró una obra identificable.",
        )

    async def execute(self, hits: list[PublicProjectHit], query: str = "") -> list[HitEnrichment]:
        pdfs = [h for h in hits if h.is_pdf]
        if not pdfs:
            return []
        kw = [keyword_score(h, query) for h in pdfs]
        llm = await self._llm_scores(pdfs)
        priority = [kw[i] + llm.get(i, 0.0) for i in range(len(pdfs))]
        order = sorted(range(len(pdfs)), key=lambda i: -priority[i])
        selected = set(order[: self._top_k])

        async def one(i: int) -> HitEnrichment:
            cached = _cache.get(pdfs[i].url)
            if cached is not None and cached.read:
                return cached
            res = await self._read_one(pdfs[i], priority[i]) if i in selected else HitEnrichment(
                pdfs[i].url, priority[i], False, note="Fuera de los documentos priorizados."
            )
            if res.read:
                _cache_put(res)
            return res

        return list(await asyncio.gather(*(one(i) for i in range(len(pdfs)))))


def enrichment_to_dict(e: HitEnrichment) -> dict[str, Any]:
    return {
        "url": e.url, "priority": round(e.priority, 1), "read": e.read, "ai_title": e.ai_title,
        "ai_summary": e.ai_summary, "pages_read": e.pages_read, "model": e.model,
        "status": e.status, "note": e.note,
    }
