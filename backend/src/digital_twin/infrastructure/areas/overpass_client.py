"""Cliente mínimo de Overpass API (OpenStreetMap)."""

from __future__ import annotations

from typing import Any

import httpx

from digital_twin.domain.errors import ExternalIntegrationError

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
# Espejos públicos en orden: overpass-api.de solo resuelve por IPv6 en algunas redes.
OVERPASS_MIRRORS = (
    OVERPASS_URL,
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
)
USER_AGENT = "DigitalTwinHIF/0.1 (area builder)"
TIMEOUT_S = 25.0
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
    ) -> None:
        urls = [url] if isinstance(url, str) else list(url)
        self._urls = [u.strip() for u in urls if u and u.strip()] or list(OVERPASS_MIRRORS)
        self._client = client or httpx.Client(timeout=timeout_s)

    def query(self, ql: str) -> list[dict[str, Any]]:
        """Prueba cada espejo; pasa al siguiente ante error de red, 429, 5xx o respuesta no válida."""
        last: ExternalIntegrationError | None = None
        for url in self._urls:
            try:
                resp = self._client.post(url, data={"data": ql}, headers={"User-Agent": USER_AGENT})
            except httpx.HTTPError as exc:
                last = ExternalIntegrationError(FRIENDLY_ERROR)
                last.__cause__ = exc
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                last = ExternalIntegrationError(f"{FRIENDLY_ERROR} (Overpass {resp.status_code})")
                continue
            try:
                return self._parse(resp)
            except ExternalIntegrationError as exc:  # 200 con página de error/no-JSON: siguiente espejo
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
