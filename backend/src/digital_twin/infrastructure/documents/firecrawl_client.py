"""Adaptador HTTP para Firecrawl (/v1/search y /v1/scrape) para búsqueda y vista previa de fuentes."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

import httpx

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.infrastructure.ai.tools.croma_cache import FileCromaCache


class FirecrawlAdapter:
    """Cliente asíncrono de Firecrawl; solo se usa sobre URLs/dominios oficiales verificados."""

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://api.firecrawl.dev",
        timeout_s: float = 20.0,
        cache_dir: Path | None = None,
    ) -> None:
        self._api_key = api_key
        self._base = base_url.rstrip("/")
        self._timeout = timeout_s
        self._cache = FileCromaCache(cache_dir) if cache_dir else None
        self._cache_scope = hashlib.sha256(f"{self._base}:{api_key}".encode()).hexdigest()

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "User-Agent": "REMUS-DigitalTwin/1.0",
        }

    async def search(self, query: str, *, limit: int = 20) -> list[dict[str, Any]]:
        payload = {"query": query, "limit": max(1, min(int(limit), 20))}
        key = {"scope": self._cache_scope, **payload}
        cached = self._cache.get("firecrawl/search", key, 3600) if self._cache else None
        if cached is not None:
            return cached["results"]
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(f"{self._base}/v1/search", json=payload, headers=self._headers())
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Firecrawl search error de red: {type(exc).__name__}") from exc
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Firecrawl search HTTP {resp.status_code}")
        body = resp.json()
        data = body.get("data")
        results = [x for x in data if isinstance(x, dict)] if isinstance(data, list) else []
        if self._cache and isinstance(data, list) and body.get("success", True):
            self._cache.put("firecrawl/search", key, {"results": results})
        return results

    async def scrape(self, url: str) -> dict[str, Any]:
        payload = {"url": url, "formats": ["markdown", "links"], "onlyMainContent": True}
        key = {"scope": self._cache_scope, **payload}
        cached = self._cache.get("firecrawl/scrape", key, 86400) if self._cache else None
        if cached is not None:
            return cached
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(f"{self._base}/v1/scrape", json=payload, headers=self._headers())
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Firecrawl scrape error de red: {type(exc).__name__}") from exc
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Firecrawl scrape HTTP {resp.status_code}")
        body = resp.json()
        data = body.get("data")
        if self._cache and isinstance(data, dict) and body.get("success", True):
            self._cache.put("firecrawl/scrape", key, data)
        return data if isinstance(data, dict) else {}
