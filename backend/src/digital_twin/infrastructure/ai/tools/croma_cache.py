"""Caché persistente de respuestas Croma por (endpoint, params) + cupos de ventana móvil (1 h / 24 h)."""

from __future__ import annotations

try:
    import fcntl
except ImportError:  # Windows
    fcntl = None  # type: ignore[assignment]
    import msvcrt
else:
    msvcrt = None  # type: ignore[assignment]
import hashlib
import json
import os
import re
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

HOUR_S = 3600.0
DAY_S = 86400.0


class FileCromaCache:
    def __init__(self, root: Path, clock: Callable[[], float] = time.time) -> None:
        self._root = root
        self._clock = clock
        self._lock = threading.Lock()

    def _entry(self, endpoint: str, params: dict[str, Any]) -> Path:
        slug = re.sub(r"[^a-z0-9]+", "_", endpoint.lower()).strip("_")
        digest = hashlib.sha256(
            json.dumps([endpoint, params], sort_keys=True, ensure_ascii=False).encode()
        ).hexdigest()[:24]
        return self._root / slug / f"{digest}.json"

    def _write(self, path: Path, obj: Any) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(obj, fh, ensure_ascii=False)
            os.replace(tmp, path)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def get(self, endpoint: str, params: dict[str, Any], max_age_s: float) -> dict[str, Any] | None:
        path = self._entry(endpoint, params)
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if self._clock() - float(raw.get("fetched_at", 0)) > max_age_s:
            return None
        resp = raw.get("response")
        return resp if isinstance(resp, dict) else None

    def put(self, endpoint: str, params: dict[str, Any], response: dict[str, Any]) -> None:
        with self._lock:
            self._write(self._entry(endpoint, params), {
                "endpoint": endpoint, "params": params, "fetched_at": self._clock(), "response": response,
            })

    # --- cupos: ventana móvil, atómica entre hilos y procesos --------------------------------------

    def _usage_path(self) -> Path:
        return self._root / "_counters" / "usage.json"

    def _legacy_path(self) -> Path:
        day = datetime.fromtimestamp(self._clock(), timezone.utc).strftime("%Y-%m-%d")
        return self._root / "_counters" / f"{day}.json"

    def _load_usage(self, now: float) -> dict[str, list[float]]:
        """Lee usage.json podado a 24 h; si no existe, siembra desde el contador diario antiguo."""
        path = self._usage_path()
        raw: Any
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            raw = self._seed_from_legacy(now)
        except (OSError, ValueError):
            raw = {}
        out: dict[str, list[float]] = {}
        if isinstance(raw, dict):
            for ep, stamps in raw.items():
                if isinstance(stamps, list):
                    kept = [float(t) for t in stamps if isinstance(t, (int, float)) and now - float(t) < DAY_S]
                    if kept:
                        out[str(ep)] = kept
        return out

    def _seed_from_legacy(self, now: float) -> dict[str, list[float]]:
        try:
            legacy = json.loads(self._legacy_path().read_text(encoding="utf-8"))
            return {str(k): [now] * max(0, int(v)) for k, v in legacy.items()}
        except (OSError, ValueError, TypeError, AttributeError):
            return {}

    @contextmanager
    def _locked(self) -> Iterator[None]:
        """Candado de hilo + lock entre procesos sobre `_counters/usage.lock` (fcntl en POSIX, msvcrt en Windows)."""
        with self._lock:
            lock_path = self._root / "_counters" / "usage.lock"
            lock_path.parent.mkdir(parents=True, exist_ok=True)
            with open(lock_path, "a+b") as fh:
                if fcntl is not None:
                    fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
                    try:
                        yield
                    finally:
                        fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                else:
                    assert msvcrt is not None
                    fh.seek(0, os.SEEK_END)
                    if fh.tell() == 0:
                        fh.write(b"\0")
                        fh.flush()
                    fh.seek(0)
                    msvcrt.locking(fh.fileno(), msvcrt.LK_LOCK, 1)
                    try:
                        yield
                    finally:
                        fh.seek(0)
                        msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, 1)

    def try_reserve(self, endpoint: str, per_hour: int | None, per_day: int | None) -> str | None:
        """Reserva un cupo si cabe en ambas ventanas. None = reservado; str = motivo del rechazo."""
        with self._locked():
            now = self._clock()
            usage = self._load_usage(now)
            stamps = usage.get(endpoint, [])
            if per_day is not None and len(stamps) >= per_day:
                return f"Cupo diario de Croma agotado para {endpoint} ({per_day} por 24 h); reintenta más tarde."
            if per_hour is not None and sum(1 for t in stamps if now - t < HOUR_S) >= per_hour:
                return f"Cupo por hora de Croma agotado para {endpoint} ({per_hour} por hora); reintenta en unos minutos."
            usage[endpoint] = [*stamps, now]
            self._write(self._usage_path(), usage)
            return None

    def release(self, endpoint: str) -> None:
        """Libera la reserva más reciente del endpoint (p. ej. respuesta Croma con X-Cache: HIT)."""
        with self._locked():
            now = self._clock()
            usage = self._load_usage(now)
            stamps = usage.get(endpoint)
            if not stamps:
                return
            stamps.pop()
            if stamps:
                usage[endpoint] = stamps
            else:
                usage.pop(endpoint, None)
            self._write(self._usage_path(), usage)

    def usage_all(self) -> dict[str, tuple[int, int]]:
        """endpoint -> (últimos 60 min, últimas 24 h)."""
        with self._locked():
            now = self._clock()
            return {
                ep: (sum(1 for t in st if now - t < HOUR_S), len(st))
                for ep, st in self._load_usage(now).items()
            }

    def usage(self, endpoint: str) -> tuple[int, int]:
        return self.usage_all().get(endpoint, (0, 0))

    # --- créditos: último saldo informado por Croma en los headers X-RateLimit-* ---------------------

    def _credits_path(self) -> Path:
        return self._root / "_counters" / "credits.json"

    def record_credits(self, headers: dict[str, str]) -> None:
        """Guarda el saldo de créditos que Croma informa en cada respuesta (si viene)."""
        policy = headers.get("ratelimit-policy", "")
        if "credits" not in policy:
            return  # ventana horaria u otro bucket: no es el saldo de créditos
        try:
            limite = int(headers["x-ratelimit-limit"])
            restantes = int(headers["x-ratelimit-remaining"])
        except (KeyError, ValueError):
            return
        with self._lock:
            self._write(self._credits_path(), {
                "limite": limite, "restantes": restantes,
                "reinicio": headers.get("x-ratelimit-reset"), "visto": self._clock(),
            })

    def credits(self) -> dict[str, Any] | None:
        try:
            raw = json.loads(self._credits_path().read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        return raw if isinstance(raw, dict) else None
