"""Adaptador HTTP para Firecrawl (/v1/search y /v1/scrape) para búsqueda y vista previa de fuentes."""

from __future__ import annotations

from typing import Any

import httpx

from digital_twin.domain.errors import ExternalIntegrationError


class FirecrawlAdapter:
    """Cliente asíncrono de Firecrawl; solo se usa sobre URLs/dominios oficiales verificados."""

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://api.firecrawl.dev",
        timeout_s: float = 20.0,
    ) -> None:
        self._api_key = api_key
        self._base = base_url.rstrip("/")
        self._timeout = timeout_s

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "User-Agent": "REMUS-DigitalTwin/1.0",
        }

    async def search(self, query: str, *, limit: int = 20) -> list[dict[str, Any]]:
        payload = {"query": query, "limit": max(1, min(int(limit), 20))}
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(f"{self._base}/v1/search", json=payload, headers=self._headers())
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Firecrawl search error de red: {type(exc).__name__}") from exc
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Firecrawl search HTTP {resp.status_code}")
        body = resp.json()
        data = body.get("data")
        return [x for x in data if isinstance(x, dict)] if isinstance(data, list) else []

    async def scrape(self, url: str) -> dict[str, Any]:
        payload = {"url": url, "formats": ["markdown", "links"], "onlyMainContent": True}
        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                resp = await client.post(f"{self._base}/v1/scrape", json=payload, headers=self._headers())
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Firecrawl scrape error de red: {type(exc).__name__}") from exc
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Firecrawl scrape HTTP {resp.status_code}")
        body = resp.json()
        data = body.get("data")
        return data if isinstance(data, dict) else {}
