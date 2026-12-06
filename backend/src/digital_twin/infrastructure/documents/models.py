"""Adaptadores: OCR Mistral (archivos -> texto) y modelos de texto (Inkling / respaldo Mistral)."""

from __future__ import annotations

import asyncio
import base64
import json
import shutil
import subprocess
from typing import Any

import httpx
from mistralai.client import Mistral

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.infrastructure.integrations.inkling_adapter import (
    _extract_json_object,
    _extract_message_text,
)


class MistralOcrAdapter:
    def __init__(self, *, api_key: str, model: str = "mistral-ocr-latest") -> None:
        self._api_key = api_key
        self.model_name = model

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]:
        if not self._api_key:
            raise ExternalIntegrationError("MISTRAL_API_KEY no configurada en `.env` para OCR.")
        b64 = base64.b64encode(content).decode("ascii")
        uri = f"data:{content_type};base64,{b64}"
        doc = (
            {"type": "document_url", "document_url": uri}
            if content_type == "application/pdf"
            else {"type": "image_url", "image_url": uri}
        )
        try:
            resp = await Mistral(api_key=self._api_key).ocr.process_async(model=self.model_name, document=doc)
        except Exception as exc:  # noqa: BLE001 - SDK lanza tipos variados
            raise ExternalIntegrationError(f"Fallo de OCR Mistral: {exc}") from exc
        return [p.markdown for p in resp.pages]


def _extract_native_pdf_pages(content: bytes) -> list[str] | None:
    """Extrae texto nativo de PDFs digitales vía pdftotext; devuelve None si parece escaneado/imagen."""
    if not shutil.which("pdftotext"):
        return None
    try:
        proc = subprocess.run(
            ["pdftotext", "-enc", "UTF-8", "-", "-"],
            input=content,
            capture_output=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    raw = proc.stdout.decode("utf-8", errors="replace")
    pages = raw.split("\x0c")
    if pages and not pages[-1].strip():
        pages.pop()
    if not pages:
        return None
    non_empty = sum(1 for p in pages if len(p.strip()) >= 40)
    if non_empty / len(pages) < 0.6:
        return None
    return [p.strip() for p in pages]


class HybridOcrAdapter:
    """Usa texto nativo en PDFs digitales y reserva Mistral OCR completo para escaneados e imágenes."""

    def __init__(self, mistral: MistralOcrAdapter) -> None:
        self._mistral = mistral
        self.model_name = mistral.model_name

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]:
        if content_type == "application/pdf":
            native = await asyncio.to_thread(_extract_native_pdf_pages, content)
            if native is not None:
                return native
        return await self._mistral.read(content, content_type, filename)


class InklingTextModel:
    def __init__(
        self,
        *,
        api_key: str,
        base_url: str = "https://inkling.velum.sh/v1",
        model: str = "inkling-2-mini",
        timeout_seconds: float = 90.0,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self.model_name = model
        self._timeout = timeout_seconds
        self._transport = transport

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        if not self._api_key:
            raise ExternalIntegrationError("INKLING_API_KEY no configurada en `.env`.")
        payload: dict[str, Any] = {
            "model": self.model_name,
            "temperature": 0.1,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        }
        headers = {"Authorization": f"Bearer {self._api_key}", "Content-Type": "application/json"}
        url = f"{self._base_url}/chat/completions"
        try:
            async with httpx.AsyncClient(timeout=self._timeout, transport=self._transport) as client:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code in (400, 422):
                    payload.pop("response_format")
                    resp = await client.post(url, headers=headers, json=payload)
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Error de red al consultar Inkling: {exc}") from exc
        if resp.status_code >= 400:
            raise ExternalIntegrationError(f"Inkling devolvió HTTP {resp.status_code}: {resp.text[:300]}")
        try:
            body = resp.json()
        except ValueError as exc:
            raise ExternalIntegrationError("Respuesta de Inkling no es JSON.") from exc
        return _extract_json_object(_extract_message_text(body))


class MistralTextModel:
    """Respaldo cuando no hay INKLING_API_KEY."""

    def __init__(self, *, api_key: str, model: str = "mistral-small-latest") -> None:
        self._api_key = api_key
        self.model_name = model

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        if not self._api_key:
            raise ExternalIntegrationError("MISTRAL_API_KEY no configurada en `.env`.")
        try:
            resp = await Mistral(api_key=self._api_key).chat.complete_async(
                model=self.model_name,
                response_format={"type": "json_object"},
                temperature=0.1,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            )
            return _extract_json_object(str(resp.choices[0].message.content))
        except ExternalIntegrationError:
            raise
        except (json.JSONDecodeError, Exception) as exc:  # noqa: BLE001
            raise ExternalIntegrationError(f"Fallo del modelo de texto Mistral: {exc}") from exc
