"""Puertos de la evaluación multicriterio (solo lectura de referencias y series)."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

from digital_twin.domain.references import (
    CensusLayer,
    NearbyCase,
    SocialPrice,
    TenderComparable,
    UfValue,
)


class TenderComparablesSource(Protocol):
    def list_comparables(self) -> tuple[TenderComparable, ...]: ...


class NearbyCasesSource(Protocol):
    def list_cases(self) -> tuple[NearbyCase, ...]: ...


class SocialPricesSource(Protocol):
    def list_prices(self) -> tuple[SocialPrice, ...]: ...


class UfSeriesPort(Protocol):
    def uf_clp(self, iso_date: str) -> UfValue | None:
        """CLP por UF en `iso_date` (o el valor vigente más cercano anterior); None si no hay."""
        ...


class CensusBlocksSource(Protocol):
    def load(self) -> CensusLayer: ...


class CandidatePrioritizerPort(Protocol):
    """Opcional (p. ej. Mistral): solo reordena QUÉ candidatos probar; jamás puntúa ni calcula.

    Recibe pares (id, descripción) y devuelve ids en orden de prioridad. El caso de uso ignora
    ids desconocidos y conserva los omitidos al final.
    """

    def prioritize(self, candidates: Sequence[tuple[str, str]]) -> Sequence[str]: ...
