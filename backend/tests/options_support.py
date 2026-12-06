"""Utilidades de prueba para la evaluación multicriterio (sin red, sin LLM)."""

from __future__ import annotations

from datetime import date
from pathlib import Path

from digital_twin.application.options import EvaluateOptionsUseCase
from digital_twin.infrastructure.optimization.constrained_signal_optimizer import (
    ConstrainedSignalOptimizer,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.references.json_references import (
    GeojsonCensus,
    JsonNearbyCases,
    JsonSocialPrices,
    JsonTenderComparables,
    JsonUfSeries,
)
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)

ROOT = Path(__file__).resolve().parents[2]
FIX = Path(__file__).resolve().parent / "fixtures" / "options"
CASE_ID = "costanera_holanda_hospital"


def build_use_case(*, simulator=None, prioritizer=None, comparables=None, optimizer="real"):  # type: ignore[no-untyped-def]
    sim = simulator or DiscreteQueueTrafficSimulator()
    opt = ConstrainedSignalOptimizer(simulator=sim) if optimizer == "real" else optimizer
    return EvaluateOptionsUseCase(
        case_repo=JsonCaseRepository(ROOT / "cases"),
        simulator=sim,
        optimizer=opt,
        comparables=comparables or JsonTenderComparables(FIX / "tender_comparables.json"),
        nearby=JsonNearbyCases(FIX / "nearby_cases.json"),
        prices=JsonSocialPrices(FIX / "social_prices.json"),
        uf=JsonUfSeries(FIX / "uf_series.json"),
        census=GeojsonCensus(ROOT / "cases" / "layers" / "censo_2024_costanera.geojson"),
        prioritizer=prioritizer,
        today=lambda: date(2026, 1, 15),
    )
