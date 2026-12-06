"""Descarga HTTP con lista blanca (también en redirecciones) y límite de tamaño."""

from __future__ import annotations

from urllib.parse import urljoin

import httpx

from digital_twin.application.documents import DownloadedFile, validate_document_url
from digital_twin.domain.errors import DomainValidationError, ExternalIntegrationError


class HttpDocumentFetcher:
    def __init__(
        self, *, timeout_seconds: float = 30.0, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._timeout = timeout_seconds
        self._transport = transport

    async def download(self, url: str, *, max_bytes: int) -> DownloadedFile:
        current = url
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport, follow_redirects=False
            ) as client:
                for _ in range(4):
                    validate_document_url(current)
                    async with client.stream("GET", current) as resp:
                        if resp.status_code in (301, 302, 303, 307, 308):
                            loc = resp.headers.get("location")
                            if not loc:
                                raise ExternalIntegrationError("Redirección sin destino.")
                            current = urljoin(current, loc)
                            continue
                        if resp.status_code >= 400:
                            raise ExternalIntegrationError(
                                f"La fuente respondió HTTP {resp.status_code} para {current}."
                            )
                        declared = resp.headers.get("content-length")
                        if declared and declared.isdigit() and int(declared) > max_bytes:
                            raise DomainValidationError("El documento supera el límite de 25 MB.")
                        buf = bytearray()
                        async for chunk in resp.aiter_bytes():
                            buf.extend(chunk)
                            if len(buf) > max_bytes:
                                raise DomainValidationError("El documento supera el límite de 25 MB.")
                        return DownloadedFile(
                            content=bytes(buf),
                            content_type=resp.headers.get("content-type", ""),
                            final_url=current,
                        )
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Error de red al descargar el documento: {exc}") from exc
        raise ExternalIntegrationError("Demasiadas redirecciones al descargar el documento.")


class HttpUrlHealthChecker:
    """Verifica en paralelo si un PDF oficial responde HTTP < 400 sin descargar el archivo completo."""

    def __init__(self, *, timeout_seconds: float = 3.5) -> None:
        self._timeout = timeout_seconds

    async def is_alive(self, url: str) -> bool:
        try:
            async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=True) as client:
                resp = await client.head(url)
                if resp.status_code == 405:
                    resp = await client.get(url, headers={"Range": "bytes=0-0"})
                if resp.status_code >= 400:
                    return False
                ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                if url.lower().endswith(".pdf") and ctype == "text/html":
                    return False
                return True
        except httpx.HTTPError:
            return False
