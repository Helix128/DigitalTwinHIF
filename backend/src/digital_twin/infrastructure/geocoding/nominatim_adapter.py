"""Geocodificador Nominatim (OSM) con caché en memoria y límite de 1 consulta/s."""

from __future__ import annotations

import threading
import time
from typing import Any, Callable

import httpx

from digital_twin.application.geo import Place
from digital_twin.domain.errors import ExternalIntegrationError, RateLimitedError

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "DigitalTwinHIF/0.1 (geocoding proxy)"


def _parse(item: dict[str, Any]) -> Place | None:
    try:
        lat, lon = float(item["lat"]), float(item["lon"])
    except (KeyError, TypeError, ValueError):
        return None
    addr = item.get("address") or {}
    comuna = next(
        (addr[k] for k in ("city", "town", "village", "municipality", "suburb") if addr.get(k)), ""
    )
    bbox = None
    bb = item.get("boundingbox")
    if isinstance(bb, list) and len(bb) == 4:
        try:
            s, n, w, e = (float(x) for x in bb)  # Nominatim: [sur, norte, oeste, este]
            bbox = (w, s, e, n)
        except ValueError:
            bbox = None
    return Place(
        label=str(item.get("display_name", "")),
        lat=lat,
        lon=lon,
        comuna=comuna,
        region=str(addr.get("state", "")),
        bbox=bbox,
    )


class NominatimGeocoder:
    def __init__(
        self,
        *,
        url: str = NOMINATIM_URL,
        timeout_s: float = 6.0,
        min_interval_s: float = 1.0,
        client: httpx.Client | None = None,
        clock: Callable[[], float] = time.monotonic,
        cache_max: int = 256,
    ) -> None:
        self._url = url
        self._timeout = timeout_s
        self._min_interval = min_interval_s
        self._client = client
        self._clock = clock
        self._cache: dict[str, tuple[float, list[Place]]] = {}
        self._cache_max = cache_max
        self._last = -1e9
        self._lock = threading.Lock()

    def search(self, query: str) -> list[Place]:
        key = query.casefold()
        with self._lock:
            cached = self._cache.get(key)
            if cached and self._clock() - cached[0] < 86400:
                return cached[1]
            wait = self._min_interval - (self._clock() - self._last)
            if wait > 0:
                raise RateLimitedError("Demasiadas búsquedas seguidas; espera un segundo.", wait)
            self._last = self._clock()
        params = {
            "q": query,
            "format": "jsonv2",
            "countrycodes": "cl",
            "limit": "5",
            "accept-language": "es",
            "addressdetails": "1",
        }
        headers = {"User-Agent": USER_AGENT}
        try:
            if self._client is not None:
                r = self._client.get(self._url, params=params, headers=headers, timeout=self._timeout)
            else:
                r = httpx.get(self._url, params=params, headers=headers, timeout=self._timeout)
            if r.status_code == 429:
                raise RateLimitedError("El buscador de direcciones está saturado; reintenta en unos segundos.", 5.0)
            r.raise_for_status()
            data = r.json()
        except RateLimitedError:
            raise
        except (httpx.HTTPError, ValueError) as exc:
            raise ExternalIntegrationError("No se pudo consultar el buscador de direcciones.") from exc
        if not isinstance(data, list):
            raise ExternalIntegrationError("Respuesta inesperada del buscador de direcciones.")
        places = [p for p in (_parse(i) for i in data if isinstance(i, dict)) if p is not None]
        with self._lock:
            if len(self._cache) >= self._cache_max:
                self._cache.pop(next(iter(self._cache)))
            self._cache[key] = (self._clock(), places)
        return places
