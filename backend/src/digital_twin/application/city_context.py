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
from collections.abc import Sequence
from typing import Any
from urllib.parse import urlparse

from digital_twin.application.documents import validate_document_url
from digital_twin.application.organismos import host_matches
from digital_twin.domain.errors import DomainError
from digital_twin.domain.fuentes import FuenteWeb

FIRECRAWL_MAX_PER_RUN = 2
FIRECRAWL_SCRAPE_CHARS = 3000
FIRECRAWL_SEARCH_LIMIT = 5

# Estados de un intento de Croma por necesidad.
OK, VACIO, ERROR = "ok", "vacio", "error"


class CityToolError(DomainError):
    """Rechazo de la herramienta de respaldo (orden, dominio o tope)."""


def outcome_of(data: Any) -> str:
    """`ok` si la respuesta trae al menos un resultado; `vacio` si no."""
    if isinstance(data, dict):
        lists = [v for v in data.values() if isinstance(v, list)]
        if lists:
            return OK if any(lists) else VACIO
        return OK if data else VACIO
    return OK if data else VACIO


class FuentesCatalog:
    """Fuentes de Firecrawl por necesidad. Las reglas del servidor (dominios, orden con Croma) salen de aquí."""

    def __init__(self, fuentes: Sequence[FuenteWeb]) -> None:
        self._fuentes = tuple(fuentes)
        self._domains: dict[str, tuple[str, ...]] = {}
        for need in dict.fromkeys(f.necesidad for f in self._fuentes):
            self._domains[need] = tuple(dict.fromkeys(d for f in self._fuentes if f.necesidad == need for d in f.dominios))
        self._prefixes: tuple[tuple[str, str], ...] = tuple(
            (p, f.necesidad) for f in self._fuentes for p in f.croma_prefijos)

    def __bool__(self) -> bool:
        return bool(self._fuentes)

    @property
    def needs(self) -> tuple[str, ...]:
        return tuple(self._domains)

    @property
    def croma_needs(self) -> frozenset[str]:
        return frozenset(n for _, n in self._prefixes)

    def domains(self, need: str) -> tuple[str, ...]:
        return self._domains[need]

    def need_of_endpoint(self, endpoint: str) -> str | None:
        ep = endpoint.strip()
        return next((need for prefix, need in self._prefixes if ep.startswith(prefix)), None)

    def on_domains(self, url: str, need: str) -> bool:
        host = (urlparse(str(url).strip()).hostname or "").lower()
        return bool(host) and any(host_matches(host, d) for d in self._domains[need])

    def check_order(self, need: str, croma_outcome: dict[str, str]) -> None:
        """Croma primero para lo que Croma cubre. Lanza CityToolError si no corresponde usar Firecrawl todavía."""
        if need not in self._domains:
            raise CityToolError(f"Necesidad desconocida: {need!r}. Válidas: {', '.join(self._domains)}.")
        if need not in self.croma_needs:
            return
        outcome = croma_outcome.get(need)
        if outcome is None:
            raise CityToolError(f"Consulta Croma primero para «{need}» (croma_call); Firecrawl es solo respaldo.")
        if outcome == OK:
            raise CityToolError(f"Croma ya respondió para «{need}»: usa esos datos, no hace falta Firecrawl.")

    def public(self) -> list[dict[str, Any]]:
        """Lo que ve el modelo: fuentes a la mano con sus páginas semilla (solo lectura)."""
        return [{"necesidad": f.necesidad, "fuente": f.nombre, "datos": f.datos,
                 "cobertura_croma": bool(f.croma_prefijos), "semillas": [s.url for s in f.semillas]}
                for f in self._fuentes]


_SITE = re.compile(r"\bsite:\S+", re.I)


class FirecrawlFallback:
    """Herramienta `firecrawl_fallback`: buscar o leer una página, solo en dominios de la necesidad declarada."""

    def __init__(self, search: Any | None, scrape: Any | None, catalog: FuentesCatalog,
                 *, max_calls: int = FIRECRAWL_MAX_PER_RUN) -> None:
        self._search, self._scrape, self._cat, self._max = search, scrape, catalog, max_calls

    @property
    def available(self) -> bool:
        return bool(self._cat) and (self._search is not None or self._scrape is not None)

    async def run(self, args: dict[str, Any], state: Any) -> tuple[dict[str, Any], str]:
        need = str(args.get("necesidad") or "").strip()
        self._cat.check_order(need, state.croma_outcome)
        query, url = str(args.get("query") or "").strip(), str(args.get("url") or "").strip()
        if bool(query) == bool(url):
            raise CityToolError("Pasa solo `query` (buscar) o solo `url` (leer una página).")
        if state.firecrawl_calls >= self._max:
            raise CityToolError(f"Presupuesto agotado: máximo {self._max} llamadas a Firecrawl por corrida.")
        if url:
            if self._scrape is None:
                raise CityToolError("Lectura de páginas no disponible.")
            validate_document_url(url)  # https y organismo verificado
            if not self._cat.on_domains(url, need):
                raise CityToolError(f"La URL no pertenece a los dominios de «{need}»: {', '.join(self._cat.domains(need))}.")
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
        sites = " OR ".join(f"site:{d}" for d in self._cat.domains(need))
        state.firecrawl_calls += 1
        raw = await self._search.search(f"{_SITE.sub('', query).strip()} ({sites})", limit=FIRECRAWL_SEARCH_LIMIT)
        kept: list[dict[str, str]] = []
        for r in raw:
            u = str(r.get("url") or "")
            try:
                validate_document_url(u)
            except DomainError:
                continue
            if self._cat.on_domains(u, need):
                kept.append({"url": u, "titulo": " ".join(str(r.get("title") or "").split())[:140],
                             "extracto": " ".join(str(r.get("description") or r.get("snippet") or "").split())[:240]})
        for k in kept:
            state.seen_urls.add(k["url"])
        return {"fuente": "Firecrawl (respaldo; Croma no cubre esto)", "necesidad": need, "resultados": kept,
                "descartados_fuera_de_dominio": len(raw) - len(kept)}, f"{len(kept)} resultados de {len(raw)}"


def firecrawl_tool_schema(catalog: FuentesCatalog) -> dict[str, Any]:
    return {"type": "function", "function": {
        "name": "firecrawl_fallback",
        "description": (
            "Respaldo cuando Croma no sirve el dato: busca (`query`) o lee (`url`) en las fuentes oficiales de la "
            "`necesidad` (las fuentes y sus páginas semilla vienen en `fuentes_firecrawl`). Croma no tiene censo, "
            "salud, educación ni aire: esas van directo aquí. Transporte y normativa solo después de que Croma "
            "respondió vacío o con error. Máx. 2 llamadas por corrida; solo dominios de la lista: "
            + "; ".join(f"{n}: {', '.join(catalog.domains(n))}" for n in catalog.needs)),
        "parameters": {"type": "object", "properties": {
            "necesidad": {"type": "string", "enum": list(catalog.needs)},
            "query": {"type": "string", "description": "Texto a buscar (no incluyas site:)."},
            "url": {"type": "string", "description": "Página https de una fuente de la lista (idealmente una semilla)."},
        }, "required": ["necesidad"], "additionalProperties": False}}}
