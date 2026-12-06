"""Descarga HTTP con lista blanca (también en redirecciones) y límite de tamaño."""

from __future__ import annotations

import hashlib
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin

import httpx

from digital_twin.application.documents import DownloadedFile, validate_document_url
from digital_twin.domain.errors import DomainValidationError, ExternalIntegrationError


class HttpDocumentFetcher:
    def __init__(
        self, *, timeout_seconds: float = 30.0, transport: httpx.AsyncBaseTransport | None = None,
        cache_dir: Path | None = None,
    ) -> None:
        self._timeout = timeout_seconds
        self._transport = transport
        self._cache_dir = cache_dir

    async def download(self, url: str, *, max_bytes: int) -> DownloadedFile:
        validate_document_url(url)
        cached = self._cache_get(url)
        if cached:
            content, ctype, final_url, expires, etag, modified, stored = cached
            validate_document_url(final_url)
            if len(content) > max_bytes:
                raise DomainValidationError("El documento supera el límite de 25 MB.")
            if time.time() < expires:
                fetched_at = datetime.fromtimestamp(stored, timezone.utc).isoformat(timespec="seconds")
                return DownloadedFile(content, ctype, final_url, fetched_at)
        current = url
        try:
            async with httpx.AsyncClient(
                timeout=self._timeout, transport=self._transport, follow_redirects=False
            ) as client:
                for _ in range(4):
                    validate_document_url(current)
                    headers = {}
                    if cached and current == cached[2]:
                        if cached[4]:
                            headers["If-None-Match"] = cached[4]
                        if cached[5]:
                            headers["If-Modified-Since"] = cached[5]
                    async with client.stream("GET", current, headers=headers) as resp:
                        if resp.status_code == 304 and cached and headers:
                            refresh_headers = httpx.Headers(resp.headers)
                            if not refresh_headers.get("cache-control") and not refresh_headers.get("expires"):
                                refresh_headers["cache-control"] = "no-cache"
                            self._cache_put(url, cached[0], cached[1], current, refresh_headers,
                                            cached[4], cached[5])
                            return DownloadedFile(cached[0], cached[1], current)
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
                        ctype = resp.headers.get("content-type", "")
                        if buf and ctype.split(";")[0].strip().lower() in (
                            "application/pdf", "image/png", "image/jpeg", "image/webp", "image/tiff"
                        ):
                            self._cache_put(url, bytes(buf), ctype, current, resp.headers)
                        return DownloadedFile(
                            content=bytes(buf),
                            content_type=resp.headers.get("content-type", ""),
                            final_url=current,
                        )
        except httpx.HTTPError as exc:
            raise ExternalIntegrationError(f"Error de red al descargar el documento: {exc}") from exc
        raise ExternalIntegrationError("Demasiadas redirecciones al descargar el documento.")

    def _connect(self) -> sqlite3.Connection:
        assert self._cache_dir is not None
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self._cache_dir / "downloads.sqlite3", timeout=5)
        db.execute("CREATE TABLE IF NOT EXISTS downloads (key TEXT PRIMARY KEY, content BLOB, ctype TEXT, final_url TEXT, expires REAL, etag TEXT, modified TEXT, stored REAL)")
        return db

    def _cache_get(self, url: str):
        if self._cache_dir is None:
            return None
        try:
            with closing(self._connect()) as db:
                return db.execute("SELECT content, ctype, final_url, expires, etag, modified, stored FROM downloads WHERE key = ?", (hashlib.sha256(url.encode()).hexdigest(),)).fetchone()
        except (OSError, sqlite3.Error):
            return None

    def _cache_put(self, url, content, ctype, final_url, headers, etag="", modified=""):
        if self._cache_dir is None:
            return
        directives = {part.strip().lower() for part in headers.get("cache-control", "").split(",")}
        key = hashlib.sha256(url.encode()).hexdigest()
        try:
            with closing(self._connect()) as db, db:
                vary = {v.strip().lower() for v in headers.get("vary", "").split(",") if v.strip()}
                if "no-store" in directives or "private" in directives or vary - {"accept-encoding"}:
                    db.execute("DELETE FROM downloads WHERE key = ?", (key,))
                    return
                ttl = 86400
                for directive in directives:
                    if directive.startswith("max-age="):
                        try:
                            ttl = min(ttl, max(0, int(directive.split("=", 1)[1].strip('"'))))
                        except ValueError:
                            ttl = 0
                if not any(d.startswith("max-age=") for d in directives) and headers.get("expires"):
                    try:
                        ttl = min(ttl, max(0, parsedate_to_datetime(headers["expires"]).timestamp() - time.time()))
                    except (TypeError, ValueError, OverflowError):
                        ttl = 0
                try:
                    ttl = max(0, ttl - int(headers.get("age", "0")))
                except ValueError:
                    ttl = 0
                if "no-cache" in directives:
                    ttl = 0
                now = time.time()
                db.execute("INSERT OR REPLACE INTO downloads VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                           (key, content, ctype, final_url, now + ttl,
                            headers.get("etag", etag), headers.get("last-modified", modified), now))
                db.execute("DELETE FROM downloads WHERE key IN (SELECT key FROM downloads ORDER BY stored DESC LIMIT -1 OFFSET 100)")
        except (OSError, sqlite3.Error):
            pass


class HttpUrlHealthChecker:
    """Verifica en paralelo si un PDF oficial responde HTTP < 400 sin descargar el archivo completo."""

    def __init__(self, *, timeout_seconds: float = 6.0) -> None:
        self._timeout = timeout_seconds

    async def is_alive(self, url: str) -> bool:
        try:
            async with httpx.AsyncClient(timeout=self._timeout, follow_redirects=True) as client:
                async with client.stream("GET", url, headers={"Range": "bytes=0-0"}) as resp:
                    if resp.status_code >= 400:
                        return False
                    ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
                    if url.lower().endswith(".pdf") and ctype == "text/html":
                        return False
                    return True
        except httpx.HTTPError:
            return False
