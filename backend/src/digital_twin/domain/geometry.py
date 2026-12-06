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


def _xy_m(lat: float, lon: float, lat0: float) -> tuple[float, float]:
    """Proyección equirectangular local (metros) alrededor de lat0."""
    return (
        lon * _M_PER_DEG_LAT * math.cos(math.radians(lat0)),
        lat * _M_PER_DEG_LAT,
    )


def point_segment_distance_m(
    lat: float, lon: float, a: Sequence[float], b: Sequence[float]
) -> float:
    """Distancia (m) de un punto al segmento a-b, ambos [lon, lat]."""
    px, py = _xy_m(lat, lon, lat)
    ax, ay = _xy_m(a[1], a[0], lat)
    bx, by = _xy_m(b[1], b[0], lat)
    dx, dy = bx - ax, by - ay
    seg2 = dx * dx + dy * dy
    t = 0.0 if seg2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg2))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def point_ring_distance_m(lat: float, lon: float, ring: Ring) -> float:
    """Distancia mínima (m) del punto al borde de un anillo."""
    n = len(ring)
    if n == 0:
        return math.inf
    if n == 1:
        return haversine_m(lat, lon, ring[0][1], ring[0][0])
    return min(point_segment_distance_m(lat, lon, ring[i], ring[(i + 1) % n]) for i in range(n))


def point_polygon_distance_m(lat: float, lon: float, rings: Sequence[Ring]) -> float:
    """0 si el punto cae dentro del polígono; si no, distancia al borde exterior."""
    if not rings:
        return math.inf
    if point_in_polygon(lat, lon, rings):
        return 0.0
    return point_ring_distance_m(lat, lon, rings[0])


def densify_polyline(
    points: Sequence[Sequence[float]], step_m: float = 20.0
) -> list[tuple[float, float]]:
    """Puntos (lon, lat) a lo largo de una polilínea con separación <= step_m."""
    out: list[tuple[float, float]] = []
    for i, p in enumerate(points):
        out.append((p[0], p[1]))
        if i + 1 < len(points):
            q = points[i + 1]
            d = haversine_m(p[1], p[0], q[1], q[0])
            n = int(d // step_m)
            for k in range(1, n + 1):
                f = k / (n + 1)
                out.append((p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
    return out
