"""Zonas bajo demanda: metadatos y resultado de construcción (puro)."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

AREA_SOURCE = "OpenStreetMap vía Overpass"
AREA_ATTRIBUTION = "© OpenStreetMap contributors (ODbL)"
AREA_TIPOS = ("cruce", "acceso", "corredor", "barrio")
AREA_TAMANOS = ("inmediato", "recomendado", "amplio")
BASE_RADIUS_M = {"cruce": 400.0, "acceso": 700.0, "corredor": 900.0, "barrio": 1200.0}
SIZE_FACTOR = {"inmediato": 0.6, "recomendado": 1.0, "amplio": 1.6}
MIN_RADIUS_M = 250.0
MAX_RADIUS_M = 2000.0


@dataclass(frozen=True)
class AreaMeta:
    id: str
    name: str
    lat: float
    lon: float
    radius_m: float  # radio final usado
    bbox: tuple[float, float, float, float]  # lon_min, lat_min, lon_max, lat_max
    fetched_at: str  # ISO-8601 UTC
    expires_at: str
    stats: dict[str, int]
    requested_radius_m: float = 0.0
    tipo: str | None = None
    tamano: str | None = None
    adapted_reason: str | None = None
    advice: dict[str, Any] | None = None
    source: str = AREA_SOURCE
    attribution: str = AREA_ATTRIBUTION

    @property
    def case_id(self) -> str:
        return f"area:{self.id}"

    def is_stale(self, now: datetime) -> bool:
        return datetime.fromisoformat(self.expires_at) <= now

    def to_dict(self, now: datetime | None = None) -> dict[str, Any]:
        d: dict[str, Any] = {
            "id": self.id,
            "case_id": self.case_id,
            "name": self.name,
            "center": {"lat": self.lat, "lon": self.lon},
            "radius_m": round(self.radius_m, 1),
            "requested_radius_m": round(self.requested_radius_m or self.radius_m, 1),
            "tipo": self.tipo,
            "tamano": self.tamano,
            "adapted_reason": self.adapted_reason,
            "advice": self.advice,
            "bbox": list(self.bbox),
            "fetched_at": self.fetched_at,
            "expires_at": self.expires_at,
            "source": self.source,
            "attribution": self.attribution,
            "data_status": "supuesto",
            "stats": dict(self.stats),
        }
        if now is not None:
            d["stale"] = self.is_stale(now)
        return d


@dataclass(frozen=True)
class BuiltArea:
    """Resultado de la fuente de datos: caso en formato JSON crudo + capas GeoJSON."""

    name: str
    radius_m: float
    case_raw: dict[str, Any]
    layers: dict[str, Any]
    stats: dict[str, int]
    adapted_reason: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)
