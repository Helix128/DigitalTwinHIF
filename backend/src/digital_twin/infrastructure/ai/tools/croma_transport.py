"""Transporte HTTP hacia Croma (Bearer, POST). La clave nunca sale de este módulo."""

from __future__ import annotations

import contextlib
from collections.abc import Callable
from typing import Any

import httpx

from digital_twin.application.data_agent import CromaResponse
from digital_twin.domain.errors import ExternalIntegrationError, RateLimitedError


class HttpCromaTransport:
    def __init__(
        self, *, api_key: str, base_url: str = "https://api.croma.run", timeout_seconds: float = 25.0,
        transport: httpx.AsyncBaseTransport | None = None,
        on_headers: Callable[[dict[str, str]], None] | None = None,
    ) -> None:
        self._on_headers = on_headers
        self._api_key = api_key
        self._base = base_url.rstrip("/")
        self._timeout = timeout_seconds
        self._transport = transport

    async def post(self, endpoint: str, params: dict[str, Any]) -> CromaResponse:
        if not self._api_key:
            raise ExternalIntegrationError("CROMA_API_KEY no configurada.")
        headers = {"Authorization": f"Bearer {self._api_key}", "Content-Type": "application/json",
                   "Accept": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                resp = await client.post(f"{self._base}{endpoint}", headers=headers, json=params)
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"red: {type(exc).__name__}") from exc
        if self._on_headers is not None:
            with contextlib.suppress(Exception):  # registrar el saldo nunca debe romper la consulta
                self._on_headers({k.lower(): v for k, v in resp.headers.items()})
        if resp.status_code == 429:
            wait = resp.headers.get("retry-after")
            raise RateLimitedError(
                f"Croma: límite de consultas alcanzado (429){f'; reintenta en {wait} s' if wait else ''}."
            )
        if resp.status_code == 402:
            raise ExternalIntegrationError("Croma: la organización no tiene créditos para este período (402).")
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Croma HTTP {resp.status_code}: {resp.text[:200]}")
        try:
            body = resp.json()
        except ValueError as exc:
            raise ExternalIntegrationError("Croma devolvió una respuesta no JSON.") from exc
        cache_hit = resp.headers.get("x-cache", "").strip().upper() == "HIT"
        if isinstance(body, dict) and isinstance(body.get("data"), dict):
            payload = body["data"]
        else:
            payload = body if isinstance(body, dict) else {"data": body}
        return CromaResponse(data=payload, cache_hit=cache_hit)
