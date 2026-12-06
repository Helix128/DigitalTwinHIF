"""Zonas bajo demanda: preparar, cachear (compartida) y consultar zonas de estudio."""

from __future__ import annotations

import asyncio
import hashlib
import threading
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
from typing import Any, Literal, Protocol

from digital_twin.domain.area import (
    AREA_TAMANOS,
    AREA_TIPOS,
    BASE_RADIUS_M,
    MAX_RADIUS_M,
    MIN_RADIUS_M,
    SIZE_FACTOR,
    AreaMeta,
    BuiltArea,
)
from digital_twin.domain.errors import DomainValidationError, RateLimitedError
from digital_twin.domain.geometry import circle_bbox, haversine_m

OUTSIDE_CHILE_MSG = "Solo se pueden preparar zonas dentro de Chile"
BUSY_MSG = "Ya estoy preparando otra zona; intenta de nuevo en unos segundos"
MAX_CENTER_SHIFT_M = 600.0
PRELIMINARY_RADIUS_M = 2000.0
CACHE_RADIUS_RATIO = 0.8


@dataclass(frozen=True)
class StudyAreaContext:
    lat: float
    lon: float
    tipo: str | None = None
    tamano: str | None = None
    descripcion_proyecto: str | None = None
    objetivo: str | None = None
    extractos_documentos: list[str] = field(default_factory=list)
    # {"jerarquia": {highway: n}, "semaforos": n, "pois_grandes": [{kind,name,lat,lon,dist_m}],
    #  "densidad_vias_km_km2": float, "radio_consultado_m": float}
    resumen_osm_preliminar: dict[str, Any] | None = None


@dataclass(frozen=True)
class StudyAreaAdvice:
    radius_m: int
    center_lat: float
    center_lon: float
    rationale: str
    source: Literal["inkling", "heuristica"]
    confidence: Literal["alta", "media", "baja"]

    def to_dict(self) -> dict[str, Any]:
        return {
            "radius_m": self.radius_m,
            "center": {"lat": self.center_lat, "lon": self.center_lon},
            "rationale": self.rationale,
            "source": self.source,
            "confidence": self.confidence,
        }


class StudyAreaAdvisorPort(Protocol):
    async def advise(self, ctx: StudyAreaContext) -> StudyAreaAdvice: ...


class AreaSourcePort(Protocol):
    def summarize(self, lat: float, lon: float, radius_m: float) -> dict[str, Any]:
        """Consulta preliminar barata y amplia (conteos, jerarquía, POIs grandes)."""
        ...

    def build(
        self, *, area_id: str, lat: float, lon: float, radius_m: float, name: str | None
    ) -> BuiltArea: ...


class AreaStorePort(Protocol):
    def list_meta(self) -> list[AreaMeta]: ...
    def get_meta(self, area_id: str) -> AreaMeta: ...
    def get_layers(self, area_id: str) -> dict[str, Any]: ...
    def save(self, meta: AreaMeta, case_raw: dict[str, Any], layers: dict[str, Any]) -> None: ...


class ChileBoundaryPort(Protocol):
    def contains(self, lat: float, lon: float) -> bool: ...


def nominal_radius(tipo: str | None, tamano: str | None, radius_m: float | None) -> float:
    """Radio de referencia (m) según tipo/tamaño; `radius_m` explícito manda."""
    if radius_m is not None:
        return float(min(MAX_RADIUS_M, max(MIN_RADIUS_M, radius_m)))
    base = BASE_RADIUS_M.get(tipo or "", 700.0) * SIZE_FACTOR.get(tamano or "recomendado", 1.0)
    return float(min(MAX_RADIUS_M, max(MIN_RADIUS_M, base)))


def area_id_for(lat: float, lon: float, radius_m: float) -> str:
    key = f"{lat:.4f}:{lon:.4f}:{radius_m:.0f}"
    return "z" + hashlib.sha1(key.encode()).hexdigest()[:10]


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


@dataclass(frozen=True)
class BuildAreaRequest:
    lat: float
    lon: float
    tipo: str | None = None
    tamano: str | None = None
    radius_m: float | None = None
    name: str | None = None
    descripcion_proyecto: str | None = None
    objetivo: str | None = None
    extractos_documentos: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class BuildAreaResult:
    area: AreaMeta
    cache_hit: bool


class BuildAreaUseCase:
    def __init__(
        self,
        store: AreaStorePort,
        source: AreaSourcePort,
        advisor: StudyAreaAdvisorPort,
        boundary: ChileBoundaryPort,
        ttl_days: int = 30,
        clock: Callable[[], datetime] = _utc_now,
        lock: threading.Lock | None = None,
        retry_after_s: float = 10.0,
    ) -> None:
        self._store = store
        self._source = source
        self._advisor = advisor
        self._boundary = boundary
        self._ttl = timedelta(days=ttl_days)
        self._clock = clock
        self._lock = lock or threading.Lock()
        self._retry_after_s = retry_after_s

    # --- caché ---
    def _find_cached(
        self, lat: float, lon: float, radius_m: float, now: datetime
    ) -> tuple[AreaMeta | None, AreaMeta | None]:
        """(vigente, vencida) que contienen el punto; la más cercana de cada tipo."""
        fresh: list[tuple[float, AreaMeta]] = []
        stale: list[tuple[float, AreaMeta]] = []
        for m in self._store.list_meta():
            d = haversine_m(lat, lon, m.lat, m.lon)
            if d < m.radius_m / 2 and m.radius_m >= CACHE_RADIUS_RATIO * radius_m:
                (stale if m.is_stale(now) else fresh).append((d, m))
        pick = lambda xs: min(xs, key=lambda t: t[0])[1] if xs else None  # noqa: E731
        return pick(fresh), pick(stale)

    def _check_chile(self, lat: float, lon: float) -> None:
        if not self._boundary.contains(lat, lon):
            raise DomainValidationError(OUTSIDE_CHILE_MSG)

    # --- consejo de radio/centro ---
    async def _advise(self, req: BuildAreaRequest) -> StudyAreaAdvice:
        if req.radius_m is not None:
            return StudyAreaAdvice(
                radius_m=int(nominal_radius(None, None, req.radius_m)),
                center_lat=req.lat,
                center_lon=req.lon,
                rationale="Usé el radio que indicaste manualmente.",
                source="heuristica",
                confidence="alta",
            )
        summary: dict[str, Any] | None = None
        try:
            summary = await asyncio.to_thread(
                self._source.summarize, req.lat, req.lon, PRELIMINARY_RADIUS_M
            )
        except RateLimitedError:
            raise
        except Exception:  # noqa: BLE001 - la consulta preliminar es opcional
            summary = None
        ctx = StudyAreaContext(
            lat=req.lat,
            lon=req.lon,
            tipo=req.tipo,
            tamano=req.tamano,
            descripcion_proyecto=req.descripcion_proyecto,
            objetivo=req.objetivo,
            extractos_documentos=list(req.extractos_documentos),
            resumen_osm_preliminar=summary,
        )
        advice = await self._advisor.advise(ctx)
        radius = int(min(MAX_RADIUS_M, max(MIN_RADIUS_M, advice.radius_m)))
        lat, lon = advice.center_lat, advice.center_lon
        if (
            haversine_m(req.lat, req.lon, lat, lon) > MAX_CENTER_SHIFT_M
            or not self._boundary.contains(lat, lon)
        ):
            lat, lon = req.lat, req.lon
        return replace(advice, radius_m=radius, center_lat=lat, center_lon=lon)

    def _persist(
        self,
        area_id: str,
        built: BuiltArea,
        lat: float,
        lon: float,
        requested_radius: float,
        req_tipo: str | None,
        req_tamano: str | None,
        advice: dict[str, Any] | None,
        now: datetime,
    ) -> AreaMeta:
        meta = AreaMeta(
            id=area_id,
            name=built.name,
            lat=lat,
            lon=lon,
            radius_m=built.radius_m,
            bbox=circle_bbox(lat, lon, built.radius_m),
            fetched_at=now.isoformat(timespec="seconds"),
            expires_at=(now + self._ttl).isoformat(timespec="seconds"),
            stats=built.stats,
            requested_radius_m=requested_radius,
            tipo=req_tipo,
            tamano=req_tamano,
            adapted_reason=built.adapted_reason,
            advice=advice,
        )
        self._store.save(meta, built.case_raw, built.layers)
        return meta

    async def _locked(self, fn: Callable[[], Any]) -> Any:
        if not self._lock.acquire(blocking=False):
            raise RateLimitedError(BUSY_MSG, retry_after_s=self._retry_after_s)
        try:
            return await fn()
        finally:
            self._lock.release()

    async def execute(self, req: BuildAreaRequest) -> BuildAreaResult:
        if req.tipo is not None and req.tipo not in AREA_TIPOS:
            raise DomainValidationError(f"tipo inválido: {req.tipo!r}")
        if req.tamano is not None and req.tamano not in AREA_TAMANOS:
            raise DomainValidationError(f"tamano inválido: {req.tamano!r}")
        self._check_chile(req.lat, req.lon)
        now = self._clock()
        wanted = nominal_radius(req.tipo, req.tamano, req.radius_m)
        fresh, stale = self._find_cached(req.lat, req.lon, wanted, now)
        if fresh is not None:
            return BuildAreaResult(fresh, True)

        async def go() -> BuildAreaResult:
            advice = await self._advise(req)
            # ¿el centro/radio aconsejado ya está cubierto por una zona vigente?
            fresh2, stale2 = self._find_cached(
                advice.center_lat, advice.center_lon, float(advice.radius_m), now
            )
            if fresh2 is not None:
                return BuildAreaResult(fresh2, True)
            old = stale2 or stale
            area_id = old.id if old else area_id_for(
                advice.center_lat, advice.center_lon, advice.radius_m
            )
            built = await asyncio.to_thread(
                self._source.build,
                area_id=area_id,
                lat=advice.center_lat,
                lon=advice.center_lon,
                radius_m=float(advice.radius_m),
                name=req.name or (old.name if old else None),
            )
            meta = self._persist(
                area_id, built, advice.center_lat, advice.center_lon, float(advice.radius_m),
                req.tipo, req.tamano, advice.to_dict() | {"radius_m": advice.radius_m}, now,
            )
            return BuildAreaResult(meta, False)

        return await self._locked(go)

    async def refresh(self, area_id: str) -> BuildAreaResult:
        old = self._store.get_meta(area_id)
        now = self._clock()

        async def go() -> BuildAreaResult:
            built = await asyncio.to_thread(
                self._source.build,
                area_id=old.id,
                lat=old.lat,
                lon=old.lon,
                radius_m=old.requested_radius_m or old.radius_m,
                name=old.name,
            )
            meta = self._persist(
                old.id, built, old.lat, old.lon, old.requested_radius_m or old.radius_m,
                old.tipo, old.tamano, old.advice, now,
            )
            return BuildAreaResult(meta, False)

        return await self._locked(go)


class ListAreasUseCase:
    def __init__(self, store: AreaStorePort, clock: Callable[[], datetime] = _utc_now) -> None:
        self._store, self._clock = store, clock

    def execute(self) -> list[dict[str, Any]]:
        now = self._clock()
        return [m.to_dict(now) for m in sorted(self._store.list_meta(), key=lambda m: m.id)]


class GetAreaUseCase:
    def __init__(self, store: AreaStorePort, clock: Callable[[], datetime] = _utc_now) -> None:
        self._store, self._clock = store, clock

    def execute(self, area_id: str) -> dict[str, Any]:
        meta = self._store.get_meta(area_id)
        return meta.to_dict(self._clock()) | {"layers": self._store.get_layers(area_id)}
