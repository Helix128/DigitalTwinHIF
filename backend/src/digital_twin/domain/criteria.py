"""Criterios multicriterio, percentiles y dominancia de Pareto (puro, determinista)."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from digital_twin.domain.models import EvidenceStatus


@dataclass(frozen=True)
class RangeValue:
    low: float
    mid: float
    high: float


@dataclass(frozen=True)
class Criterion:
    """Un criterio con valor, unidad, rango opcional, estado de evidencia, fuentes y método.

    `value` puede ser None cuando el dato no existe (nunca se inventa uno).
    """

    key: str
    label: str
    value: float | None
    unit: str
    status: EvidenceStatus
    method: str
    range: RangeValue | None = None
    sources: tuple[str, ...] = ()
    notes: tuple[str, ...] = ()
    detail: Mapping[str, Any] = field(default_factory=dict)


def percentile(values: Sequence[float], q: float) -> float:
    """Percentil q en [0, 100] por interpolación lineal (método 'linear' de numpy)."""
    if not values:
        raise ValueError("percentile: serie vacía")
    if not 0.0 <= q <= 100.0:
        raise ValueError("percentile: q fuera de [0, 100]")
    xs = sorted(values)
    if len(xs) == 1:
        return xs[0]
    pos = (len(xs) - 1) * q / 100.0
    lo = math.floor(pos)
    hi = math.ceil(pos)
    return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)


def quartile_range(values: Sequence[float]) -> RangeValue:
    return RangeValue(percentile(values, 25), percentile(values, 50), percentile(values, 75))


def dominates(a: Sequence[float], b: Sequence[float]) -> bool:
    """a domina a b (minimización): a <= b en todo y a < b en al menos un eje."""
    if len(a) != len(b):
        raise ValueError("dominates: dimensiones distintas")
    return all(x <= y for x, y in zip(a, b, strict=True)) and any(
        x < y for x, y in zip(a, b, strict=True)
    )


def pareto_partition(
    vectors: Mapping[str, Sequence[float]],
) -> tuple[list[str], dict[str, list[str]]]:
    """Devuelve (frente, {dominado: [ids que lo dominan]}), ordenado por id de entrada.

    Determinista: respeta el orden de inserción del mapa. Vectores idénticos no se dominan.
    """
    ids = list(vectors)
    dominated_by: dict[str, list[str]] = {}
    for i in ids:
        doms = [j for j in ids if j != i and dominates(vectors[j], vectors[i])]
        if doms:
            dominated_by[i] = doms
    front = [i for i in ids if i not in dominated_by]
    return front, dominated_by
