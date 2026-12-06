"""Inkling con tool calling OpenAI-compatible (chat/completions con `tools`)."""

from __future__ import annotations

import json
import re
from typing import Any

import httpx

from digital_twin.application.data_agent import AssistantTurn, ToolCall
from digital_twin.domain.errors import ExternalIntegrationError


class InklingToolModel:
    def __init__(
        self, *, api_key: str, base_url: str = "https://inkling.velum.sh/v1", model: str = "inkling-2-mini",
        timeout_seconds: float = 60.0, transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._base = base_url.rstrip("/")
        self.model_name = model
        self._timeout = timeout_seconds
        self._transport = transport

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> AssistantTurn:
        if not self._api_key:
            raise ExternalIntegrationError("INKLING_API_KEY no configurada en `.env`.")
        payload: dict[str, Any] = {"model": self.model_name, "temperature": 0.1, "messages": messages}
        if tools:
            payload["tools"] = tools
            payload["tool_choice"] = "auto"
        headers = {"Authorization": f"Bearer {self._api_key}", "Content-Type": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                resp = await client.post(f"{self._base}/chat/completions", headers=headers, json=payload)
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Error de red al consultar Inkling: {type(exc).__name__}") from exc
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Inkling devolvió HTTP {resp.status_code}: {resp.text[:200]}")
        try:
            msg = resp.json()["choices"][0]["message"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ExternalIntegrationError("Respuesta de Inkling con formato inesperado.") from exc
        content = msg.get("content") if isinstance(msg.get("content"), str) else ""
        content = re.sub(r"<think>.*?</think>", "", content or "", flags=re.S | re.I).strip()
        calls: list[ToolCall] = []
        for i, tc in enumerate(msg.get("tool_calls") or []):
            fn = (tc or {}).get("function") or {}
            raw_args = fn.get("arguments")
            try:
                args = json.loads(raw_args) if isinstance(raw_args, str) and raw_args.strip() else (raw_args or {})
            except ValueError:
                args = {}
            calls.append(ToolCall(
                id=str(tc.get("id") or f"call_{i}"), name=str(fn.get("name") or ""),
                arguments=args if isinstance(args, dict) else {},
            ))
        return AssistantTurn(content=content, tool_calls=tuple(calls))
