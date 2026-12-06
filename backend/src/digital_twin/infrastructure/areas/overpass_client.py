"""Cliente de Overpass API (OpenStreetMap) con rotación por salud de espejos y timeouts estrictos."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

import httpx

from digital_twin.domain.errors import ExternalIntegrationError

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Espejos públicos en orden: rotación y enfriamiento ante 429/5xx/timeouts.
OVERPASS_MIRRORS = (
    OVERPASS_URL,
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)
USER_AGENT = "DigitalTwinHIF/0.1 (area builder)"
TIMEOUT_S = 25.0
DEFAULT_COOLDOWN_S = 60.0
ROAD_RE = "^(trunk|primary|secondary|tertiary|residential|unclassified)$"
AMENITY_RE = "^(hospital|clinic|school|college|university|marketplace|bus_station)$"
FRIENDLY_ERROR = "No pude descargar las calles de OpenStreetMap ahora; intenta de nuevo en un momento"


def build_query(lat: float, lon: float, radius_m: float) -> str:
    a = f"(around:{radius_m:.0f},{lat:.6f},{lon:.6f})"
    return (
        f"[out:json][timeout:{int(TIMEOUT_S)}];\n"
        "(\n"
        f'  way["highway"~"{ROAD_RE}"]{a};\n'
        f'  node["highway"="traffic_signals"]{a};\n'
        f'  node["highway"="bus_stop"]{a};\n'
        f'  node["public_transport"="platform"]{a};\n'
        ");\nout body geom;\n"
        "(\n"
        f'  node["amenity"~"{AMENITY_RE}"]{a};\n'
        f'  way["amenity"~"{AMENITY_RE}"]{a};\n'
        f'  way["shop"="mall"]{a};\n'
        ");\nout center tags;\n"
    )


def summary_query(lat: float, lon: float, radius_m: float) -> str:
    """Preliminar barata: etiquetas de vías (sin geometría), semáforos y POIs grandes."""
    a = f"(around:{radius_m:.0f},{lat:.6f},{lon:.6f})"
    return (
        f"[out:json][timeout:{int(TIMEOUT_S)}];\n"
        f'way["highway"~"{ROAD_RE}"]{a};\nout tags qt;\n'
        f'node["highway"="traffic_signals"]{a};\nout tags qt;\n'
        "(\n"
        f'  node["amenity"~"{AMENITY_RE}"]{a};\n'
        f'  way["amenity"~"{AMENITY_RE}"]{a};\n'
        f'  way["shop"="mall"]{a};\n'
        ");\nout center tags qt;\n"
    )


class OverpassClient:
    def __init__(
        self,
        url: str | tuple[str, ...] | list[str] = OVERPASS_MIRRORS,
        client: httpx.Client | None = None,
        timeout_s: float = TIMEOUT_S,
        cooldown_s: float = DEFAULT_COOLDOWN_S,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        urls = [url] if isinstance(url, str) else list(url)
        self._urls = [u.strip() for u in urls if u and u.strip()] or list(OVERPASS_MIRRORS)
        self._timeout_s = max(0.5, float(timeout_s))
        self._client = client or httpx.Client(timeout=self._timeout_s)
        self._cooldown_s = max(0.0, float(cooldown_s))
        self._clock = clock
        self._failures: dict[str, int] = {}
        self._cooldown_until: dict[str, float] = {}
        self._last_mirror_used: str | None = None

    @property
    def urls(self) -> tuple[str, ...]:
        return tuple(self._urls)

    @property
    def last_mirror_used(self) -> str | None:
        return self._last_mirror_used

    def _ordered_urls(self) -> list[str]:
        now = self._clock()
        healthy = [u for u in self._urls if self._cooldown_until.get(u, 0.0) <= now]
        degraded = [u for u in self._urls if self._cooldown_until.get(u, 0.0) > now]
        degraded.sort(key=lambda u: (self._failures.get(u, 0), self._cooldown_until.get(u, 0.0)))
        return healthy + degraded

    def _mark_failure(self, url: str) -> None:
        n = self._failures.get(url, 0) + 1
        self._failures[url] = n
        if self._cooldown_s > 0:
            backoff = min(300.0, self._cooldown_s * (2 ** (n - 1)))
            self._cooldown_until[url] = self._clock() + backoff

    def _mark_success(self, url: str) -> None:
        self._failures.pop(url, None)
        self._cooldown_until.pop(url, None)
        self._last_mirror_used = url

    def query(self, ql: str) -> list[dict[str, Any]]:
        """Prueba espejos sanos primero; pasa al siguiente ante error de red, 429, 5xx o respuesta no válida."""
        last: ExternalIntegrationError | None = None
        for url in self._ordered_urls():
            try:
                resp = self._client.post(url, data={"data": ql}, headers={"User-Agent": USER_AGENT})
            except httpx.HTTPError as exc:
                self._mark_failure(url)
                last = ExternalIntegrationError(FRIENDLY_ERROR)
                last.__cause__ = exc
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                self._mark_failure(url)
                last = ExternalIntegrationError(f"{FRIENDLY_ERROR} (Overpass {resp.status_code})")
                continue
            try:
                elements = self._parse(resp)
                self._mark_success(url)
                return elements
            except ExternalIntegrationError as exc:  # 200 con página de error/no-JSON/timeout: siguiente espejo
                self._mark_failure(url)
                last = exc
                continue
        raise last or ExternalIntegrationError(FRIENDLY_ERROR)

    @staticmethod
    def _parse(resp: httpx.Response) -> list[dict[str, Any]]:
        if resp.status_code != 200:
            raise ExternalIntegrationError(f"{FRIENDLY_ERROR} (Overpass {resp.status_code})")
        try:
            payload = resp.json()
        except ValueError as exc:
            raise ExternalIntegrationError(FRIENDLY_ERROR) from exc
        if not isinstance(payload, dict) or "elements" not in payload:
            raise ExternalIntegrationError(FRIENDLY_ERROR)
        if payload.get("remark") and not payload["elements"]:
            raise ExternalIntegrationError(f"{FRIENDLY_ERROR} (tiempo agotado)")
        return list(payload["elements"])
