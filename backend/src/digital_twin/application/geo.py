"""Cobertura geográfica de redes simulables y búsqueda de lugares (puro, sin I/O propio)."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Protocol

from datetime import datetime, timezone

from digital_twin.application.areas import AreaStorePort, ChileBoundaryPort
from digital_twin.application.ports import CaseRepositoryPort
from digital_twin.domain.errors import DomainValidationError

BUFFER_M = 300.0
# Chile continental + islas habitadas cercanas (caja gruesa; filtra resultados de otros países).
CHILE_BBOX = (-75.8, -56.2, -66.0, -17.4)  # lon_min, lat_min, lon_max, lat_max
_M_PER_DEG_LAT = 111_320.0


@dataclass(frozen=True)
class Place:
    label: str
    lat: float
    lon: float
    comuna: str = ""
    region: str = ""
    bbox: tuple[float, float, float, float] | None = None  # lon_min, lat_min, lon_max, lat_max


class GeocoderPort(Protocol):
    def search(self, query: str) -> list[Place]: ...


def in_chile(lat: float, lon: float) -> bool:
    lo0, la0, lo1, la1 = CHILE_BBOX
    return la0 <= lat <= la1 and lo0 <= lon <= lo1


def buffered_bbox(
    points: list[tuple[float, float]], buffer_m: float = BUFFER_M
) -> tuple[float, float, float, float]:
    """Caja envolvente (lon, lat) de los puntos ampliada `buffer_m` metros."""
    if not points:
        raise DomainValidationError("Sin puntos para calcular cobertura")
    lons = [p[0] for p in points]
    lats = [p[1] for p in points]
    mid = math.radians((min(lats) + max(lats)) / 2)
    dlat = buffer_m / _M_PER_DEG_LAT
    dlon = buffer_m / (_M_PER_DEG_LAT * max(math.cos(mid), 0.01))
    return (min(lons) - dlon, min(lats) - dlat, max(lons) + dlon, max(lats) + dlat)


def _rect(b: tuple[float, float, float, float]) -> list[list[float]]:
    x0, y0, x1, y1 = b
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]


class CoverageUseCase:
    """FeatureCollection de zonas con red simulable (envolvente de nodos y tramos + buffer)."""

    def __init__(
        self, case_repo: CaseRepositoryPort, area_store: AreaStorePort | None = None
    ) -> None:
        self._cases = case_repo
        self._areas = area_store

    def execute(self) -> dict:
        features = []
        for cid in self._cases.list_case_ids():
            if cid.startswith("area:"):
                continue  # las zonas se agregan abajo, solo las vigentes
            net = self._cases.get_case(cid).network
            pts = [(i.location.lon, i.location.lat) for i in net.intersections]
            pts += [(c.lon, c.lat) for link in net.links for c in link.coordinates]
            if not pts:
                continue
            bbox = buffered_bbox(pts)
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [_rect(bbox)]},
                    "properties": {
                        "name": net.name,
                        "project_id": f"demo:{cid}",
                        "base_case_id": cid,
                        "nivel": "red_simulable",
                        "buffer_m": BUFFER_M,
                        "bbox": list(bbox),
                    },
                }
            )
        if self._areas is not None:
            now = datetime.now(timezone.utc)
            for m in sorted(self._areas.list_meta(), key=lambda m: m.id):
                if m.is_stale(now):
                    continue
                features.append(
                    {
                        "type": "Feature",
                        "geometry": {"type": "Polygon", "coordinates": [_rect(m.bbox)]},
                        "properties": {
                            "name": m.name,
                            "project_id": m.case_id,
                            "base_case_id": m.case_id,
                            "nivel": "zona_preparada",
                            "buffer_m": 0,
                            "bbox": list(m.bbox),
                            "area_id": m.id,
                        },
                    }
                )
        return {"type": "FeatureCollection", "features": features}


class SearchPlaceUseCase:
    def __init__(self, geocoder: GeocoderPort, boundary: ChileBoundaryPort | None = None) -> None:
        self._geocoder = geocoder
        self._boundary = boundary

    def execute(self, query: str) -> list[Place]:
        q = " ".join(query.split())
        if len(q) < 3:
            raise DomainValidationError("Escribe al menos 3 caracteres")
        found = [p for p in self._geocoder.search(q) if in_chile(p.lat, p.lon)]
        if self._boundary is not None:
            found = [p for p in found if self._boundary.contains(p.lat, p.lon)]
        return found
