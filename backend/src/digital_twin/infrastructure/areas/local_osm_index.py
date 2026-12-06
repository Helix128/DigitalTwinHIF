"""Índice OSM local (SQLite + R*Tree) construido desde el extracto Geofabrik de Chile.

Devuelve elementos con la misma forma que Overpass (`out body geom` / `out center tags`) para que
`osm_network_builder` no distinga el origen. Solo usa la biblioteca estándar; la construcción del
índice (que requiere `osmium`) vive en `osm_index_builder.py`.
"""

from __future__ import annotations

import json
import math
import sqlite3
import threading
from pathlib import Path
from typing import Any

M_PER_DEG = 111_320.0


def _bbox(lat: float, lon: float, r: float) -> tuple[float, float, float, float]:
    dlat = r / M_PER_DEG
    dlon = r / (M_PER_DEG * max(0.05, math.cos(math.radians(lat))))
    return lat - dlat, lat + dlat, lon - dlon, lon + dlon


def _polyline_dist_m(lat: float, lon: float, pts: list[list[float]]) -> float:
    """Distancia mínima (m) del centro a la polilínea [[lat, lon], ...] en plano local."""
    kx = M_PER_DEG * math.cos(math.radians(lat))
    xy = [((p[1] - lon) * kx, (p[0] - lat) * M_PER_DEG) for p in pts]
    if len(xy) == 1:
        return math.hypot(*xy[0])
    best = math.inf
    for (x1, y1), (x2, y2) in zip(xy, xy[1:]):
        dx, dy = x2 - x1, y2 - y1
        L2 = dx * dx + dy * dy
        t = 0.0 if L2 == 0 else max(0.0, min(1.0, -(x1 * dx + y1 * dy) / L2))
        best = min(best, math.hypot(x1 + t * dx, y1 + t * dy))
    return best


def _hav_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * 6_371_000 * math.asin(math.sqrt(a))


class LocalOsmIndex:
    """Lectura del índice. `available()` es falso si el archivo no existe o está incompleto."""

    def __init__(self, path: str | Path) -> None:
        self._path = Path(path)
        self._lock = threading.Lock()
        self._meta: dict[str, str] | None = None
        self._meta_mtime: float | None = None

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(f"file:{self._path}?mode=ro", uri=True, check_same_thread=False)

    def meta(self) -> dict[str, str]:
        try:
            mtime = self._path.stat().st_mtime_ns
        except OSError:
            mtime = None
        if self._meta is None or mtime != self._meta_mtime:  # el índice se reemplaza al reconstruir
            with self._lock, self._connect() as c:
                self._meta = dict(c.execute("SELECT k, v FROM meta").fetchall())
            self._meta_mtime = mtime
        return self._meta

    def available(self) -> bool:
        if not self._path.is_file():
            return False
        try:
            return self.meta().get("complete") == "1"
        except sqlite3.Error:
            return False

    def covers(self, lat: float, lon: float) -> bool:
        if not self.available():
            return False
        m = self.meta()
        try:
            return (float(m["minlat"]) <= lat <= float(m["maxlat"])
                    and float(m["minlon"]) <= lon <= float(m["maxlon"]))
        except (KeyError, ValueError):
            return False

    def data_date(self) -> str | None:
        """Fecha del extracto (timestamp de replicación OSM), ISO-8601."""
        return self.meta().get("data_timestamp") or None

    def _ways(self, c: sqlite3.Connection, lat: float, lon: float, r: float, geom: bool) -> list[dict[str, Any]]:
        a, b, cc, d = _bbox(lat, lon, r)
        rows = c.execute(
            "SELECT w.id, w.tags, w.nodes, w.geom FROM ways_rt r JOIN ways w ON w.id = r.id "
            "WHERE r.maxlat >= ? AND r.minlat <= ? AND r.maxlon >= ? AND r.minlon <= ?",
            (a, b, cc, d),
        ).fetchall()
        out: list[dict[str, Any]] = []
        for wid, tags, nodes, g in rows:
            pts = json.loads(g)
            if _polyline_dist_m(lat, lon, pts) > r:
                continue
            e: dict[str, Any] = {"type": "way", "id": wid, "tags": json.loads(tags)}
            if geom:
                e["nodes"] = json.loads(nodes)
                e["geometry"] = [{"lat": p[0], "lon": p[1]} for p in pts]
            out.append(e)
        return out

    def _pois(self, c: sqlite3.Connection, lat: float, lon: float, r: float, kinds: tuple[str, ...]) -> list[dict[str, Any]]:
        a, b, cc, d = _bbox(lat, lon, r)
        marks = ",".join("?" * len(kinds))
        rows = c.execute(
            "SELECT p.osm_type, p.osm_id, p.tags, p.lat, p.lon, p.kind FROM pois_rt r "
            f"JOIN pois p ON p.rowid = r.id WHERE r.maxlat >= ? AND r.minlat <= ? AND r.maxlon >= ? "
            f"AND r.minlon <= ? AND p.kind IN ({marks})",
            (a, b, cc, d, *kinds),
        ).fetchall()
        out: list[dict[str, Any]] = []
        for typ, oid, tags, plat, plon, _kind in rows:
            if _hav_m(lat, lon, plat, plon) > r:
                continue
            e: dict[str, Any] = {"type": typ, "id": oid, "tags": json.loads(tags)}
            if typ == "node":
                e["lat"], e["lon"] = plat, plon
            else:
                e["center"] = {"lat": plat, "lon": plon}
            out.append(e)
        return out

    def build_elements(self, lat: float, lon: float, radius_m: float) -> list[dict[str, Any]]:
        """Equivalente a `overpass_client.build_query`."""
        with self._lock, self._connect() as c:
            return [
                *self._ways(c, lat, lon, radius_m, geom=True),
                *self._pois(c, lat, lon, radius_m, ("signal", "stop", "amenity")),
            ]

    def summary_elements(self, lat: float, lon: float, radius_m: float) -> list[dict[str, Any]]:
        """Equivalente a `overpass_client.summary_query` (vías sin geometría)."""
        with self._lock, self._connect() as c:
            return [
                *self._ways(c, lat, lon, radius_m, geom=False),
                *self._pois(c, lat, lon, radius_m, ("signal", "amenity")),
            ]
