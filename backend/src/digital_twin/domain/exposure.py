"""Exposición de población: manzanas censales a <= buffer_m de tramos con cola o derrame."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from digital_twin.domain.geometry import densify_polyline, point_polygon_distance_m
from digital_twin.domain.references import CensusBlock


@dataclass(frozen=True)
class ExposureResult:
    block_ids: tuple[str, ...]
    personas: int
    viviendas: int
    by_link: Mapping[str, int]  # personas por tramo (una manzana puede contarse en varios tramos)


def block_within_buffer(
    block: CensusBlock, polyline: Sequence[Sequence[float]], buffer_m: float, step_m: float = 20.0
) -> bool:
    """True si algún punto de la polilínea [lon, lat] está a <= buffer_m del polígono."""
    if not block.polygons:
        return False
    step = max(5.0, min(step_m, buffer_m))
    return any(
        point_polygon_distance_m(lat, lon, rings) <= buffer_m
        for lon, lat in densify_polyline(polyline, step)
        for rings in block.polygons
    )


def exposed_population(
    links: Mapping[str, Sequence[Sequence[float]]],
    blocks: Iterable[CensusBlock],
    buffer_m: float,
) -> ExposureResult:
    """Suma personas y viviendas únicas (sin doble conteo entre tramos) dentro del buffer."""
    if buffer_m < 0:
        raise ValueError("buffer_m debe ser >= 0")
    blocks = tuple(blocks)
    seen: dict[str, CensusBlock] = {}
    by_link: dict[str, int] = {}
    for link_id in sorted(links):
        poly = links[link_id]
        total = 0
        for b in blocks:
            if block_within_buffer(b, poly, buffer_m):
                seen.setdefault(b.id, b)
                total += b.personas
        by_link[link_id] = total
    return ExposureResult(
        block_ids=tuple(sorted(seen)),
        personas=sum(b.personas for b in seen.values()),
        viviendas=sum(b.viviendas for b in seen.values()),
        by_link=by_link,
    )
