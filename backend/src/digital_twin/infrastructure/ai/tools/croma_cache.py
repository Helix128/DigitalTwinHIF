"""Caché persistente de respuestas Croma por (endpoint, params) + contador diario por endpoint."""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
import time
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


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

    def _counter_path(self) -> Path:
        day = datetime.fromtimestamp(self._clock(), timezone.utc).strftime("%Y-%m-%d")
        return self._root / "_counters" / f"{day}.json"

    def _counts(self) -> dict[str, int]:
        try:
            raw = json.loads(self._counter_path().read_text(encoding="utf-8"))
            return {str(k): int(v) for k, v in raw.items()}
        except (OSError, ValueError):
            return {}

    def daily_count(self, endpoint: str) -> int:
        return self._counts().get(endpoint, 0)

    def increment(self, endpoint: str) -> int:
        with self._lock:
            counts = self._counts()
            counts[endpoint] = counts.get(endpoint, 0) + 1
            self._write(self._counter_path(), counts)
            return counts[endpoint]
