"""Límite de Chile (Natural Earth, dominio público) cargado de un GeoJSON local."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from digital_twin.domain.geometry import point_in_multipolygon

DEFAULT_CHILE_GEOJSON = Path(__file__).resolve().parents[4] / "data" / "chile.geojson"

COAST_TOLERANCE_DEG = 0.02
_OFFSETS = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1))


class ChileBoundary:
    def __init__(self, path: Path = DEFAULT_CHILE_GEOJSON) -> None:
        self._geojson: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        polys: list[Any] = []
        for f in self._geojson["features"]:
            g = f["geometry"]
            if g["type"] == "Polygon":
                polys.append(g["coordinates"])
            elif g["type"] == "MultiPolygon":
                polys.extend(g["coordinates"])
        self._polys = polys

    @property
    def geojson(self) -> dict[str, Any]:
        return self._geojson

    def contains(self, lat: float, lon: float) -> bool:
        """Punto dentro de Chile, con tolerancia costera (~2 km) por la simplificación."""
        if point_in_multipolygon(lat, lon, self._polys):
            return True
        t = COAST_TOLERANCE_DEG
        return any(
            point_in_multipolygon(lat + a * t, lon + b * t, self._polys)
            for a, b in _OFFSETS
        )
