"""Registros de referencia (comparables, casos cercanos, precios sociales, censo, UF)."""

from __future__ import annotations

from dataclasses import dataclass, field

from digital_twin.domain.models import EvidenceStatus


@dataclass(frozen=True)
class TenderComparable:
    id: str
    typology: str
    title: str
    buyer: str
    comuna: str
    amount: float
    currency: str  # CLP | UF | USD
    amount_kind: str
    amount_date: str  # ISO yyyy-mm-dd
    quantity: float | None
    unit: str
    url: str
    quote: str
    source_date: str
    accessed: str
    status: EvidenceStatus
    notes: str = ""


@dataclass(frozen=True)
class NearbyEvent:
    date: str
    kind: str  # participacion_ciudadana | reclamacion | recurso | mitigacion | ...
    description: str
    count: int | None
    url: str
    quote: str
    status: EvidenceStatus


@dataclass(frozen=True)
class ReportedEffect:
    description: str
    url: str
    quote: str
    status: EvidenceStatus


@dataclass(frozen=True)
class NearbyCase:
    id: str
    name: str
    lat: float | None
    lon: float | None
    comuna: str
    typology: str
    events: tuple[NearbyEvent, ...] = ()
    reported_effects: tuple[ReportedEffect, ...] = ()


@dataclass(frozen=True)
class SocialPrice:
    name: str
    value: float
    unit: str
    year: int | None
    url: str
    quote: str
    status: EvidenceStatus


@dataclass(frozen=True)
class CensusBlock:
    id: str
    personas: int
    viviendas: int
    # Polígonos GeoJSON: cada uno es una tupla de anillos [lon, lat]; anillo [0] exterior, resto huecos
    polygons: tuple[tuple[tuple[tuple[float, float], ...], ...], ...]
    comuna: str = ""


@dataclass(frozen=True)
class UfValue:
    date: str
    clp: float
    source_url: str
    status: EvidenceStatus = EvidenceStatus.PUBLICADO


@dataclass(frozen=True)
class CensusLayer:
    blocks: tuple[CensusBlock, ...]
    source_url: str
    period: str
    status: EvidenceStatus = EvidenceStatus.PUBLICADO
    limit: str = ""
    extra: dict[str, str] = field(default_factory=dict)
