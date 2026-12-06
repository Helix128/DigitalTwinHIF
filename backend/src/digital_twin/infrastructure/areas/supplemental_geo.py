"""Fuentes geográficas complementarias (enchufables) para enriquecer zonas con datos OSM escasos.

Reglas de evidencia:
- Distingue siempre `publicado` (geometría/atributos explícitos de fuente pública) vs `supuesto`
  (jerarquía o parámetros completados por defecto).
- Timeout estricto y fallo silencioso: nunca bloquea ni tumba la fuente principal si está caída.
"""

from __future__ import annotations

import logging
import math
import zlib
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any, Protocol, runtime_checkable

import httpx

from digital_twin.domain.geometry import haversine_m
from digital_twin.infrastructure.areas.osm_network_builder import RANK

logger = logging.getLogger(__name__)

DEFAULT_SPARSE_WAYS_THRESHOLD = 8
DEFAULT_DEDUP_RADIUS_M = 6.0
DEFAULT_SUPPLEMENTAL_TIMEOUT_S = 4.0

_M_LAT = 110540.0
_M_LON = 111320.0

_ROAD_CLASS_MAP: dict[str, str] = {
    "trunk": "trunk",
    "motorway": "trunk",
    "autopista": "trunk",
    "primary": "primary",
    "primaria": "primary",
    "troncal": "primary",
    "secondary": "secondary",
    "secundaria": "secondary",
    "colectora": "secondary",
    "tertiary": "tertiary",
    "terciaria": "tertiary",
    "local": "residential",
    "residential": "residential",
    "residencial": "residential",
    "unclassified": "unclassified",
    "servicio": "unclassified",
    "service": "unclassified",
}


@runtime_checkable
class SupplementalGeoSource(Protocol):
    """Puerto enchufable de infraestructura para aportar vías/nodos en zonas OSM escasas."""

    @property
    def source_id(self) -> str: ...

    @property
    def provenance(self) -> str: ...  # "publicado" | "supuesto"

    def fetch_elements(
        self, lat: float, lon: float, radius_m: float, *, summary: bool = False
    ) -> list[dict[str, Any]]: ...


@dataclass(frozen=True)
class EnrichmentResult:
    elements: list[dict[str, Any]]
    added_count: int = 0
    deduplicated_count: int = 0
    sources_used: list[str] = field(default_factory=list)
    provenance_counts: dict[str, int] = field(default_factory=lambda: {"publicado": 0, "supuesto": 0})


def count_road_ways(elements: Sequence[dict[str, Any]], *, summary: bool = False) -> int:
    """Cuenta vías válidas según jerarquía vial (`RANK`)."""
    count = 0
    for el in elements:
        if el.get("type") != "way":
            continue
        tags = el.get("tags") or {}
        if tags.get("highway") not in RANK or tags.get("area") == "yes":
            continue
        if summary:
            count += 1
            continue
        geom = el.get("geometry")
        nodes = el.get("nodes")
        if geom and nodes and len(geom) == len(nodes) >= 2:
            count += 1
    return count


def element_centroid(el: dict[str, Any]) -> tuple[float, float] | None:
    """Centroide aproximado `(lat, lon)` de un nodo, centro o vía Overpass."""
    if el.get("type") == "node":
        lat, lon = el.get("lat"), el.get("lon")
        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            return (float(lat), float(lon))
        return None
    center = el.get("center")
    if isinstance(center, dict):
        lat, lon = center.get("lat"), center.get("lon")
        if isinstance(lat, (int, float)) and isinstance(lon, (int, float)):
            return (float(lat), float(lon))
    geom = el.get("geometry")
    if isinstance(geom, list) and geom:
        pts = [
            (float(p["lat"]), float(p["lon"]))
            for p in geom
            if isinstance(p, dict)
            and isinstance(p.get("lat"), (int, float))
            and isinstance(p.get("lon"), (int, float))
        ]
        if pts:
            return pts[len(pts) // 2]
    return None


def _is_duplicate_centroid(
    lat: float, lon: float, existing: Sequence[tuple[float, float]], radius_m: float
) -> bool:
    for ex_lat, ex_lon in existing:
        if haversine_m(lat, lon, ex_lat, ex_lon) <= radius_m:
            return True
    return False


def _normalize_provenance(value: str | None) -> str:
    return "supuesto" if value == "supuesto" else "publicado"


def tag_provenance(
    elements: Sequence[dict[str, Any]], *, source_id: str, provenance: str = "publicado"
) -> list[dict[str, Any]]:
    """Devuelve copias con etiquetas de procedencia (`publicado`/`supuesto`) y origen."""
    prov = _normalize_provenance(provenance)
    out: list[dict[str, Any]] = []
    for el in elements:
        copy = dict(el)
        tags = dict(el.get("tags") or {})
        tags["provenance"] = _normalize_provenance(tags.get("provenance") or prov)
        tags.setdefault("supplemental_source", source_id)
        copy["tags"] = tags
        out.append(copy)
    return out


def deduplicate_elements(
    primary: Sequence[dict[str, Any]],
    supplemental: Sequence[dict[str, Any]],
    *,
    radius_m: float = DEFAULT_DEDUP_RADIUS_M,
) -> tuple[list[dict[str, Any]], int]:
    """Filtra elementos complementarios cuyo centroide cae dentro de `radius_m` de alguno existente."""
    centroids: list[tuple[float, float]] = []
    seen_ids: set[tuple[str, Any]] = set()
    for el in primary:
        eid = el.get("id")
        etype = str(el.get("type") or "")
        if eid is not None:
            seen_ids.add((etype, eid))
        c = element_centroid(el)
        if c is not None:
            centroids.append(c)

    kept: list[dict[str, Any]] = []
    skipped = 0
    for el in supplemental:
        eid = el.get("id")
        etype = str(el.get("type") or "")
        if eid is not None and (etype, eid) in seen_ids:
            skipped += 1
            continue
        c = element_centroid(el)
        if c is not None and _is_duplicate_centroid(c[0], c[1], centroids, radius_m):
            skipped += 1
            continue
        if eid is not None:
            seen_ids.add((etype, eid))
        if c is not None:
            centroids.append(c)
        kept.append(el)
    return kept, skipped


def enrich_sparse_elements(
    primary_elements: Sequence[dict[str, Any]],
    *,
    lat: float,
    lon: float,
    radius_m: float,
    sources: Sequence[SupplementalGeoSource],
    min_road_ways: int = DEFAULT_SPARSE_WAYS_THRESHOLD,
    summary: bool = False,
    dedup_radius_m: float = DEFAULT_DEDUP_RADIUS_M,
) -> EnrichmentResult:
    """Enriquece elementos OSM cuando hay pocas vías (`< min_road_ways`)."""
    merged = list(primary_elements)
    prov_counts = {"publicado": 0, "supuesto": 0}
    for el in merged:
        p = _normalize_provenance((el.get("tags") or {}).get("provenance"))
        prov_counts[p] += 1

    if not sources or count_road_ways(merged, summary=summary) >= min_road_ways:
        return EnrichmentResult(elements=merged, provenance_counts=prov_counts)

    added_total = 0
    dedup_total = 0
    sources_used: list[str] = []

    for src in sources:
        try:
            raw = src.fetch_elements(lat, lon, radius_m, summary=summary)
        except (httpx.HTTPError, RuntimeError, ValueError, OSError) as exc:
            logger.warning("Supplemental geo source %s failed: %s", getattr(src, "source_id", src), exc)
            continue
        if not raw:
            continue
        tagged = tag_provenance(raw, source_id=src.source_id, provenance=src.provenance)
        unique, skipped = deduplicate_elements(merged, tagged, radius_m=dedup_radius_m)
        dedup_total += skipped
        if unique:
            merged.extend(unique)
            added_total += len(unique)
            sources_used.append(src.source_id)
            for el in unique:
                p = _normalize_provenance((el.get("tags") or {}).get("provenance"))
                prov_counts[p] += 1

    return EnrichmentResult(
        elements=merged,
        added_count=added_total,
        deduplicated_count=dedup_total,
        sources_used=sources_used,
        provenance_counts=prov_counts,
    )


def _coord_node_id(lon: float, lat: float) -> int:
    """ID entero negativo determinístico por coordenada (~1 m) para conectar intersecciones."""
    key = f"{lon:.5f},{lat:.5f}".encode("ascii")
    return -(100_000_000 + (zlib.crc32(key) & 0x3FFFFFFF))


def _way_id(source_id: str, raw_id: Any, idx: int) -> int:
    key = f"{source_id}:{raw_id}:{idx}".encode()
    return -(1_000_000 + (zlib.crc32(key) & 0x3FFFFFFF))


def _bbox_around(lat: float, lon: float, radius_m: float) -> tuple[float, float, float, float]:
    d_lat = radius_m / _M_LAT
    d_lon = radius_m / (_M_LON * max(0.2, math.cos(math.radians(lat))))
    return (lon - d_lon, lat - d_lat, lon + d_lon, lat + d_lat)


def _resolve_highway(props: dict[str, Any]) -> tuple[str, str]:
    for k in ("highway", "clase", "class", "tipo", "road_class", "fclass", "jerarquia"):
        v = props.get(k)
        if isinstance(v, str):
            mapped = _ROAD_CLASS_MAP.get(v.strip().lower())
            if mapped:
                return mapped, "publicado"
    return "unclassified", "supuesto"


class ArcGisSupplementalGeoSource:
    """Fuente complementaria para endpoints ArcGIS REST / GeoJSON con timeout estricto."""

    def __init__(
        self,
        url: str,
        *,
        source_id: str = "chile_open_data",
        kind: str = "arcgis",
        provenance: str = "publicado",
        timeout_s: float = DEFAULT_SUPPLEMENTAL_TIMEOUT_S,
        client: httpx.Client | None = None,
    ) -> None:
        self._url = url.strip()
        self._source_id = source_id
        self._kind = kind
        self._provenance = _normalize_provenance(provenance)
        self._timeout_s = max(0.5, min(DEFAULT_SUPPLEMENTAL_TIMEOUT_S, float(timeout_s)))
        self._client = client or httpx.Client(timeout=self._timeout_s)

    @property
    def source_id(self) -> str:
        return self._source_id

    @property
    def provenance(self) -> str:
        return self._provenance

    def _build_request(self, lat: float, lon: float, radius_m: float) -> tuple[str, dict[str, str]]:
        w, s, e, n = _bbox_around(lat, lon, radius_m)
        bbox_str = f"{w:.6f},{s:.6f},{e:.6f},{n:.6f}"
        if self._kind == "geojson":
            return self._url, {"bbox": bbox_str}
        base = self._url if self._url.endswith("/query") else f"{self._url.rstrip('/')}/query"
        return base, {
            "where": "1=1",
            "geometry": bbox_str,
            "geometryType": "esriGeometryEnvelope",
            "inSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "*",
            "returnGeometry": "true",
            "outSR": "4326",
            "f": "geojson",
        }

    def fetch_elements(
        self, lat: float, lon: float, radius_m: float, *, summary: bool = False
    ) -> list[dict[str, Any]]:
        if not self._url:
            return []
        url, params = self._build_request(lat, lon, radius_m)
        try:
            resp = self._client.get(url, params=params, timeout=self._timeout_s)
        except httpx.HTTPError:
            return []
        if resp.status_code != 200:
            return []
        try:
            payload = resp.json()
        except ValueError:
            return []
        if not isinstance(payload, dict):
            return []
        features = payload.get("features")
        if not isinstance(features, list):
            return []

        out: list[dict[str, Any]] = []
        for idx, feat in enumerate(features):
            if not isinstance(feat, dict):
                continue
            geom = feat.get("geometry")
            if not isinstance(geom, dict):
                continue
            props = dict(feat.get("properties") or feat.get("attributes") or {})
            raw_id = feat.get("id") or props.get("OBJECTID") or props.get("id") or idx

            gtype = geom.get("type")
            lines: list[list[Any]] = []
            if gtype == "LineString" and isinstance(geom.get("coordinates"), list):
                lines = [geom["coordinates"]]
            elif gtype == "MultiLineString" and isinstance(geom.get("coordinates"), list):
                lines = [ln for ln in geom["coordinates"] if isinstance(ln, list)]
            elif isinstance(geom.get("paths"), list):
                lines = [ln for ln in geom["paths"] if isinstance(ln, list)]

            if not lines:
                continue

            hw, hw_prov = _resolve_highway(props)
            prov = "supuesto" if (self._provenance == "supuesto" or hw_prov == "supuesto") else "publicado"
            name = props.get("name") or props.get("nombre") or props.get("NOMBRE") or ""

            for li, line in enumerate(lines):
                pts: list[tuple[float, float]] = []
                for pt in line:
                    if isinstance(pt, (list, tuple)) and len(pt) >= 2:
                        try:
                            plon, plat = float(pt[0]), float(pt[1])
                        except (TypeError, ValueError):
                            continue
                        if math.isfinite(plon) and math.isfinite(plat):
                            pts.append((plon, plat))
                if len(pts) < 2:
                    continue

                tags: dict[str, Any] = {
                    "highway": hw,
                    "provenance": prov,
                    "supplemental_source": self._source_id,
                }
                if name:
                    tags["name"] = str(name)
                if props.get("oneway") is not None:
                    tags["oneway"] = str(props["oneway"])

                way: dict[str, Any] = {
                    "type": "way",
                    "id": _way_id(self._source_id, raw_id, li),
                    "tags": tags,
                }
                if not summary:
                    way["nodes"] = [_coord_node_id(plon, plat) for plon, plat in pts]
                    way["geometry"] = [{"lat": plat, "lon": plon} for plon, plat in pts]
                out.append(way)
        return out
