"""Fuente de zonas: índice OSM local (Geofabrik), Overpass (con espejos) y fuentes complementarias.

Genera la red borrador y la valida con el parser de casos.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from digital_twin.domain.area import MAX_RADIUS_M, BuiltArea
from digital_twin.domain.errors import DomainValidationError, ExternalIntegrationError
from digital_twin.infrastructure.areas import osm_network_builder as ob
from digital_twin.infrastructure.areas.local_osm_index import LocalOsmIndex
from digital_twin.infrastructure.areas.overpass_client import (
    OverpassClient,
    build_query,
    summary_query,
)
from digital_twin.infrastructure.areas.supplemental_geo import (
    DEFAULT_DEDUP_RADIUS_M,
    DEFAULT_SPARSE_WAYS_THRESHOLD,
    EnrichmentResult,
    SupplementalGeoSource,
    enrich_sparse_elements,
)
from digital_twin.infrastructure.persistence.json_case_repository import parse_case

GROW = 1.6
MAX_RETRIES = 2
logger = logging.getLogger(__name__)


class OverpassAreaSource:
    def __init__(
        self,
        client: OverpassClient | None = None,
        local: LocalOsmIndex | None = None,
        supplemental: Sequence[SupplementalGeoSource] | SupplementalGeoSource | None = None,
        *,
        sparse_ways_threshold: int = DEFAULT_SPARSE_WAYS_THRESHOLD,
        dedup_radius_m: float = DEFAULT_DEDUP_RADIUS_M,
    ) -> None:
        self._client = client or OverpassClient()
        self._local = local
        if supplemental is None:
            self._supplemental: tuple[SupplementalGeoSource, ...] = ()
        elif isinstance(supplemental, Sequence):
            self._supplemental = tuple(supplemental)
        else:
            self._supplemental = (supplemental,)
        self._sparse_ways_threshold = max(1, int(sparse_ways_threshold))
        self._dedup_radius_m = float(dedup_radius_m)

    def _use_local(self, lat: float, lon: float) -> bool:
        return self._local is not None and self._local.covers(lat, lon)

    def _primary_elements(self, lat: float, lon: float, r: float, *, summary: bool) -> tuple[list[dict[str, Any]], str]:
        if self._use_local(lat, lon):
            assert self._local is not None
            try:
                els = (self._local.summary_elements if summary else self._local.build_elements)(lat, lon, r)
                return els, self._local.data_date() or _now()
            except (OSError, RuntimeError, ValueError) as exc:  # índice dañado: se intenta en vivo
                logger.warning("Local OSM index fallback to Overpass: %s", exc)
        return self._client.query((summary_query if summary else build_query)(lat, lon, r)), _now()

    def _elements_with_enrichment(
        self, lat: float, lon: float, r: float, *, summary: bool
    ) -> tuple[list[dict[str, Any]], str, EnrichmentResult]:
        """Obtiene elementos OSM y, si faltan o son escasos (< umbral), enriquece con fuentes complementarias."""
        primary_err: ExternalIntegrationError | None = None
        try:
            primary, fetched_at = self._primary_elements(lat, lon, r, summary=summary)
        except ExternalIntegrationError as exc:
            if not self._supplemental:
                raise
            primary_err = exc
            primary = []
            fetched_at = _now()

        enrichment = enrich_sparse_elements(
            primary,
            lat=lat,
            lon=lon,
            radius_m=r,
            sources=self._supplemental,
            min_road_ways=self._sparse_ways_threshold,
            summary=summary,
            dedup_radius_m=self._dedup_radius_m,
        )
        if primary_err is not None and enrichment.added_count == 0:
            raise primary_err
        return enrichment.elements, fetched_at, enrichment

    def _elements(self, lat: float, lon: float, r: float, *, summary: bool) -> tuple[list[dict[str, Any]], str]:
        """Elementos OSM y fecha de los datos (extracto local, Overpass o respaldo complementario)."""
        els, fetched_at, _ = self._elements_with_enrichment(lat, lon, r, summary=summary)
        return els, fetched_at

    def summarize(self, lat: float, lon: float, radius_m: float) -> dict[str, Any]:
        els, _, enrichment = self._elements_with_enrichment(lat, lon, radius_m, summary=True)
        res = ob.summarize_elements(els, lat, lon, radius_m)
        if enrichment.sources_used:
            res["supplemental_sources"] = enrichment.sources_used
            res["provenance_counts"] = enrichment.provenance_counts
        return res

    def build(
        self, *, area_id: str, lat: float, lon: float, radius_m: float, name: str | None
    ) -> BuiltArea:
        radii = [radius_m]
        for _ in range(MAX_RETRIES):
            radii.append(min(MAX_RADIUS_M, radii[-1] * GROW))
        radii = [r for i, r in enumerate(radii) if i == 0 or r > radii[i - 1] + 1]
        fetch_r = radii[-1]  # una sola descarga con el radio máximo; se recorta localmente
        elements, fetched_at, enrichment = self._elements_with_enrichment(lat, lon, fetch_r, summary=False)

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

        # Si Overpass trajo vías pero no bastaron para intersecciones útiles, intenta enriquecer forzosamente.
        if best is None and self._supplemental and not enrichment.sources_used:
            forced = enrich_sparse_elements(
                elements,
                lat=lat,
                lon=lon,
                radius_m=fetch_r,
                sources=self._supplemental,
                min_road_ways=10**9,
                summary=False,
                dedup_radius_m=self._dedup_radius_m,
            )
            if forced.added_count > 0:
                enrichment = forced
                elements = forced.elements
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
        elif enrichment.sources_used:
            reason = f"Complementé OSM con fuentes geográficas ({', '.join(enrichment.sources_used)}) por baja densidad."

        extra: dict[str, Any] = {}
        if self._client.last_mirror_used:
            extra["overpass_mirror"] = self._client.last_mirror_used
        if enrichment.sources_used:
            extra["supplemental_sources"] = enrichment.sources_used
            extra["supplemental_added"] = enrichment.added_count
            extra["deduplicated_count"] = enrichment.deduplicated_count
            extra["provenance_counts"] = enrichment.provenance_counts

        return BuiltArea(
            name=res["name"], radius_m=r, case_raw=res["case_raw"], layers=res["layers"],
            stats=res["stats"], adapted_reason=reason, extra=extra,
        )


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")
