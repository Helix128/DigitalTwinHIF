"""Geometría esférica/plana mínima (pura)."""

from __future__ import annotations

import math
from collections.abc import Sequence

_M_PER_DEG_LAT = 111_320.0
Ring = Sequence[Sequence[float]]  # [[lon, lat], ...]


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def circle_bbox(lat: float, lon: float, radius_m: float) -> tuple[float, float, float, float]:
    """(lon_min, lat_min, lon_max, lat_max) que contiene el círculo."""
    dlat = radius_m / _M_PER_DEG_LAT
    dlon = radius_m / (_M_PER_DEG_LAT * max(math.cos(math.radians(lat)), 0.01))
    return (lon - dlon, lat - dlat, lon + dlon, lat + dlat)


def point_in_ring(lat: float, lon: float, ring: Ring) -> bool:
    """Ray casting sobre un anillo [[lon, lat], ...]."""
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def point_in_polygon(lat: float, lon: float, rings: Sequence[Ring]) -> bool:
    """Polígono GeoJSON: rings[0] exterior, resto huecos."""
    if not rings or not point_in_ring(lat, lon, rings[0]):
        return False
    return not any(point_in_ring(lat, lon, hole) for hole in rings[1:])


def point_in_multipolygon(lat: float, lon: float, polygons: Sequence[Sequence[Ring]]) -> bool:
    return any(point_in_polygon(lat, lon, rings) for rings in polygons)
