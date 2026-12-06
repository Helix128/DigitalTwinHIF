"""Contexto de ciudad para Inkling: Croma primero, Firecrawl de respaldo (docs/decisiones/variables-por-tipo.md).

Croma solo sirve transporte (Red Movilidad) y normas (LeyChile, Contraloría) de Chile; no sirve censo, salud,
educación ni aire. Esas necesidades pasan por Firecrawl, solo en dominios del organismo que corresponde. El orden
se hace cumplir aquí, en el servidor: una necesidad que Croma cubre rechaza Firecrawl hasta que Croma respondió
vacío o con error. El modelo no puede saltarse la regla cambiando la etiqueta, porque cada necesidad tiene sus
propios dominios y se filtran tanto los resultados como la URL a leer.

Sin I/O propio: usa puertos inyectados (búsqueda y lectura web) y solo importa `domain/` y `application/`.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

from digital_twin.application.documents import validate_document_url
from digital_twin.application.organismos import host_matches
from digital_twin.domain.errors import DomainError

# Necesidad -> dominios del organismo que la publica (subdominios incluidos). Todos están en el registro verificado.
NEED_DOMAINS: dict[str, tuple[str, ...]] = {
    "transporte": ("red.cl", "dtpm.cl", "metro.cl"),
    "normativa": ("bcn.cl", "contraloria.cl"),
    "censo": ("ine.gob.cl",),
    "salud": ("minsal.cl",),
    "educacion": ("datosabiertos.mineduc.cl",),
    "aire": ("mma.gob.cl",),
}
# Necesidades que Croma sí cubre (prefijos de endpoint). El resto no tiene endpoint en el catálogo de Croma.
CROMA_PREFIX_NEED: tuple[tuple[str, str], ...] = (
    ("/cl/red-movilidad/", "transporte"),
    ("/cl/leychile/", "normativa"),
    ("/cl/contraloria-cl/", "normativa"),
)
CROMA_NEEDS = frozenset(n for _, n in CROMA_PREFIX_NEED)

FIRECRAWL_MAX_PER_RUN = 2
FIRECRAWL_SCRAPE_CHARS = 3000
FIRECRAWL_SEARCH_LIMIT = 5

# Estados de un intento de Croma por necesidad.
OK, VACIO, ERROR = "ok", "vacio", "error"


class CityToolError(DomainError):
    """Rechazo de la herramienta de respaldo (orden, dominio o tope)."""


def need_of_endpoint(endpoint: str) -> str | None:
    ep = endpoint.strip()
    return next((need for prefix, need in CROMA_PREFIX_NEED if ep.startswith(prefix)), None)


def outcome_of(data: Any) -> str:
    """`ok` si la respuesta trae al menos un resultado; `vacio` si no."""
    if isinstance(data, dict):
        lists = [v for v in data.values() if isinstance(v, list)]
        if lists:
            return OK if any(lists) else VACIO
        return OK if data else VACIO
    return OK if data else VACIO


def on_domains(url: str, need: str) -> bool:
    host = (urlparse(str(url).strip()).hostname or "").lower()
    return bool(host) and any(host_matches(host, d) for d in NEED_DOMAINS[need])


def check_order(need: str, croma_outcome: dict[str, str]) -> None:
    """Croma primero para lo que Croma cubre. Lanza CityToolError si no corresponde usar Firecrawl todavía."""
    if need not in NEED_DOMAINS:
        raise CityToolError(f"Necesidad desconocida: {need!r}. Válidas: {', '.join(NEED_DOMAINS)}.")
    if need not in CROMA_NEEDS:
        return
    outcome = croma_outcome.get(need)
    if outcome is None:
        raise CityToolError(f"Consulta Croma primero para «{need}» (croma_call); Firecrawl es solo respaldo.")
    if outcome == OK:
        raise CityToolError(f"Croma ya respondió para «{need}»: usa esos datos, no hace falta Firecrawl.")


_SITE = re.compile(r"\bsite:\S+", re.I)


class FirecrawlFallback:
    """Herramienta `firecrawl_fallback`: buscar o leer una página, solo en dominios de la necesidad declarada."""

    def __init__(self, search: Any | None, scrape: Any | None, *, max_calls: int = FIRECRAWL_MAX_PER_RUN) -> None:
        self._search, self._scrape, self._max = search, scrape, max_calls

    @property
    def available(self) -> bool:
        return self._search is not None or self._scrape is not None

    async def run(self, args: dict[str, Any], state: Any) -> tuple[dict[str, Any], str]:
        need = str(args.get("necesidad") or "").strip()
        check_order(need, state.croma_outcome)
        query, url = str(args.get("query") or "").strip(), str(args.get("url") or "").strip()
        if bool(query) == bool(url):
            raise CityToolError("Pasa solo `query` (buscar) o solo `url` (leer una página).")
        if state.firecrawl_calls >= self._max:
            raise CityToolError(f"Presupuesto agotado: máximo {self._max} llamadas a Firecrawl por corrida.")
        if url:
            if self._scrape is None:
                raise CityToolError("Lectura de páginas no disponible.")
            validate_document_url(url)  # https y organismo verificado
            if not on_domains(url, need):
                raise CityToolError(f"La URL no pertenece a los dominios de «{need}»: {', '.join(NEED_DOMAINS[need])}.")
            state.firecrawl_calls += 1
            page = await self._scrape.scrape(url)
            text = " ".join(str(page.get("markdown") or "").split())[:FIRECRAWL_SCRAPE_CHARS]
            state.seen_urls.add(url)
            state.observed_urls.add(url)
            return {"fuente": "Firecrawl (respaldo; Croma no cubre esto)", "necesidad": need, "url": url,
                    "texto": text}, f"página leída, {len(text)} caracteres"
        if self._search is None:
            raise CityToolError("Búsqueda no disponible.")
        if len(query) > 200:
            raise CityToolError("`query` demasiado larga (máx. 200 caracteres).")
        sites = " OR ".join(f"site:{d}" for d in NEED_DOMAINS[need])
        state.firecrawl_calls += 1
        raw = await self._search.search(f"{_SITE.sub('', query).strip()} ({sites})", limit=FIRECRAWL_SEARCH_LIMIT)
        kept: list[dict[str, str]] = []
        for r in raw:
            u = str(r.get("url") or "")
            try:
                validate_document_url(u)
            except DomainError:
                continue
            if on_domains(u, need):
                kept.append({"url": u, "titulo": " ".join(str(r.get("title") or "").split())[:140],
                             "extracto": " ".join(str(r.get("description") or r.get("snippet") or "").split())[:240]})
        for k in kept:
            state.seen_urls.add(k["url"])
        return {"fuente": "Firecrawl (respaldo; Croma no cubre esto)", "necesidad": need, "resultados": kept,
                "descartados_fuera_de_dominio": len(raw) - len(kept)}, f"{len(kept)} resultados de {len(raw)}"


def firecrawl_tool_schema() -> dict[str, Any]:
    needs = list(NEED_DOMAINS)
    return {"type": "function", "function": {
        "name": "firecrawl_fallback",
        "description": (
            "Respaldo cuando Croma no sirve el dato: busca (`query`) o lee (`url`) en el organismo oficial de la "
            "`necesidad`. Croma no tiene censo, salud, educación ni aire: esas van directo aquí. Transporte y "
            "normativa solo después de que Croma respondió vacío o con error. Máx. 2 llamadas por corrida; solo "
            "dominios oficiales: " + "; ".join(f"{n}: {', '.join(d)}" for n, d in NEED_DOMAINS.items())),
        "parameters": {"type": "object", "properties": {
            "necesidad": {"type": "string", "enum": needs},
            "query": {"type": "string", "description": "Texto a buscar (no incluyas site:)."},
            "url": {"type": "string", "description": "Página https del organismo a leer."},
        }, "required": ["necesidad"], "additionalProperties": False}}}
