"""Cupo común por IP para endpoints que gastan modelos o APIs externas (Inkling, Mistral, Croma, OSM)."""

from __future__ import annotations

import time
from collections import deque

from fastapi import HTTPException, Request

WINDOW_S = 60.0


def ai_quota(request: Request) -> None:
    """Ventana deslizante por IP; el estado vive en `app.state` (aislado por instancia de app)."""
    from digital_twin.interfaces.http import dependencies

    limit = dependencies.get_settings().ai_rate_limit_per_min
    if limit <= 0:
        return
    hits: dict[str, deque[float]] = request.app.state.__dict__.setdefault("ai_hits", {})
    now = time.monotonic()
    for k in [k for k, q in hits.items() if not q or now - q[-1] > WINDOW_S]:
        del hits[k]  # purga IPs inactivas
    ip = request.client.host if request.client else "?"
    q = hits.setdefault(ip, deque())
    while q and now - q[0] > WINDOW_S:
        q.popleft()
    if len(q) >= limit:
        wait = max(1, int(WINDOW_S - (now - q[0])) + 1)
        raise HTTPException(429, "Demasiadas consultas a la IA seguidas. Espera un momento.",
                            headers={"Retry-After": str(wait)})
    q.append(now)
