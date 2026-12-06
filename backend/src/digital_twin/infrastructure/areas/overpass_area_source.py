"""Fuente de zonas: índice OSM local (Geofabrik) o, si falta o no cubre el punto, Overpass.

Genera la red borrador y la valida con el parser de casos.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from digital_twin.domain.area import MAX_RADIUS_M, BuiltArea
from digital_twin.domain.errors import DomainValidationError
from digital_twin.infrastructure.areas import osm_network_builder as ob
from digital_twin.infrastructure.areas.local_osm_index import LocalOsmIndex
from digital_twin.infrastructure.areas.overpass_client import (
    OverpassClient,
    build_query,
    summary_query,
)
from digital_twin.infrastructure.persistence.json_case_repository import parse_case

GROW = 1.6
MAX_RETRIES = 2


class OverpassAreaSource:
    def __init__(self, client: OverpassClient | None = None, local: LocalOsmIndex | None = None) -> None:
        self._client = client or OverpassClient()
        self._local = local

    def _use_local(self, lat: float, lon: float) -> bool:
        return self._local is not None and self._local.covers(lat, lon)

    def _elements(self, lat: float, lon: float, r: float, *, summary: bool) -> tuple[list[dict[str, Any]], str]:
        """Elementos OSM y fecha de los datos (extracto local o descarga en vivo)."""
        if self._use_local(lat, lon):
            assert self._local is not None
            try:
                els = (self._local.summary_elements if summary else self._local.build_elements)(lat, lon, r)
                return els, self._local.data_date() or _now()
            except Exception:  # índice dañado: se intenta en vivo
                pass
        return self._client.query((summary_query if summary else build_query)(lat, lon, r)), _now()

    def summarize(self, lat: float, lon: float, radius_m: float) -> dict[str, Any]:
        els, _ = self._elements(lat, lon, radius_m, summary=True)
        return ob.summarize_elements(els, lat, lon, radius_m)

    def build(
        self, *, area_id: str, lat: float, lon: float, radius_m: float, name: str | None
    ) -> BuiltArea:
        radii = [radius_m]
        for _ in range(MAX_RETRIES):
            radii.append(min(MAX_RADIUS_M, radii[-1] * GROW))
        radii = [r for i, r in enumerate(radii) if i == 0 or r > radii[i - 1] + 1]
        fetch_r = radii[-1]  # una sola descarga con el radio máximo; se recorta localmente
        elements, fetched_at = self._elements(lat, lon, fetch_r, summary=False)
        best: tuple[float, dict[str, Any]] | None = None
        last_err: DomainValidationError | None = None
        for r in radii:
            try:
                res = ob.generate(
                    elements, area_id=area_id, name=name, lat=lat, lon=lon,
                    radius_m=r, fetched_at=fetched_at,
                )
            except DomainValidationError as exc:
                last_err = exc
                continue
            best = (r, res)
            if res["useful_intersections"] >= ob.MIN_USEFUL_INTERSECTIONS:
                break
        if best is None:
            raise last_err or DomainValidationError(ob.INSUFFICIENT_MSG)
        r, res = best
        parse_case(res["case_raw"])  # valida contra el parser/dominio actual
        reason = None
        if r > radius_m + 1:
            reason = "Agrandé la zona porque había pocas calles en el radio inicial."
        elif res["useful_intersections"] < ob.MIN_USEFUL_INTERSECTIONS:
            reason = "Hay pocas intersecciones incluso con la zona más grande permitida."
        return BuiltArea(
            name=res["name"], radius_m=r, case_raw=res["case_raw"], layers=res["layers"],
            stats=res["stats"], adapted_reason=reason,
        )


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")
