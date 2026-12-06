"""Tests del optimizador semafórico acotado (caso de uso, restricciones y endpoint HTTP)."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from digital_twin.application.use_cases import OptimizeSignalPlanUseCase
from digital_twin.domain.models import OptimizationConstraints, OptimizationResult
from digital_twin.infrastructure.optimization.constrained_signal_optimizer import (
    ConstrainedSignalOptimizer,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)
from digital_twin.interfaces.http.app import create_app

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"
MAX_SAT = 0.85


def _use_case() -> OptimizeSignalPlanUseCase:
    return OptimizeSignalPlanUseCase(
        case_repo=JsonCaseRepository(CASES_DIR),
        optimizer=ConstrainedSignalOptimizer(simulator=DiscreteQueueTrafficSimulator()),
    )


def _optimize(
    case_id: str,
    demand_id: str,
    constraints: OptimizationConstraints | None = None,
) -> OptimizationResult:
    return _use_case().execute(
        case_id=case_id,
        demand_id=demand_id,
        constraints=constraints or OptimizationConstraints(max_transversal_saturation=MAX_SAT),
    )


@pytest.mark.parametrize("demand_id", ["dem_low", "dem_mid"])
def test_nueva_tajamar_low_and_mid_are_feasible_and_not_worse(demand_id: str) -> None:
    result = _optimize("costanera_nueva_tajamar", demand_id)
    comp = result.comparison

    assert result.feasible is True
    assert not comp.proposal_rejected_for_spillover
    assert comp.proposal.total_delay_veh_min <= comp.base.total_delay_veh_min
    comp.validate_invariants()
    assert comp.base.demand_fingerprint == comp.proposal.demand_fingerprint
    assert comp.proposal.completed_trips + comp.proposal.pending_trips == comp.proposal.requested_trips
    assert result.elapsed_ms < 2000.0


def test_nueva_tajamar_mid_improves_strictly_and_respects_transversal_saturation() -> None:
    result = _optimize("costanera_nueva_tajamar", "dem_mid")
    comp = result.comparison

    assert comp.proposal.total_delay_veh_min < comp.base.total_delay_veh_min
    base_by_link = {m.link_id: m for m in comp.base.link_metrics}
    transversals = [m for m in comp.proposal.link_metrics if m.is_transversal]
    assert transversals, "el caso debe tener accesos transversales"
    for m in transversals:
        sat = m.max_queue_veh / m.storage_capacity_veh
        assert sat <= MAX_SAT or m.max_queue_veh <= base_by_link[m.link_id].max_queue_veh, m.link_id


def test_nueva_tajamar_high_reports_reason_and_valid_invariants() -> None:
    result = _optimize("costanera_nueva_tajamar", "dem_high")

    result.comparison.validate_invariants()
    assert result.feasible is False
    assert result.reason.strip()
    text = result.reason.lower()
    assert any(
        word in text
        for word in ("cuello", "capacidad", "saturaci", "cola", "spillback", "derrame")
    ), result.reason


def test_holanda_high_is_infeasible_due_to_saturated_transversal() -> None:
    result = _optimize("costanera_holanda_hospital", "dem_high")

    result.comparison.validate_invariants()
    assert result.feasible is False
    assert "100%" in result.reason or "34/34" in result.reason


def test_default_demand_id_none_uses_middle_profile() -> None:
    result = _use_case().execute(case_id="costanera_nueva_tajamar")
    assert result.demand_id == "dem_mid"
    assert result.feasible is True


def test_person_delay_objective_is_used() -> None:
    result = _optimize(
        "costanera_nueva_tajamar",
        "dem_mid",
        OptimizationConstraints(max_transversal_saturation=MAX_SAT, objective="person_delay"),
    )
    assert result.objective_used == "person_delay"
    result.comparison.validate_invariants()


@pytest.mark.parametrize(
    "case_id",
    ["costanera_holanda_hospital", "el_cortijo_patagonica"],
)
def test_optimizer_is_reusable_on_other_cases(case_id: str) -> None:
    result = _optimize(case_id, "dem_mid")

    assert isinstance(result, OptimizationResult)
    assert result.case_id == case_id
    assert result.demand_id == "dem_mid"
    assert result.iterations_evaluated >= 1
    result.comparison.validate_invariants()


def test_http_optimize_ok() -> None:
    client = TestClient(create_app())
    r = client.post(
        "/api/simulate/optimize",
        json={"case_id": "costanera_nueva_tajamar", "demand_id": "dem_mid"},
    )
    assert r.status_code == 200
    body = r.json()
    for key in (
        "feasible",
        "best_proposal",
        "comparison",
        "iterations_evaluated",
        "reason",
        "elapsed_ms",
    ):
        assert key in body, key
    assert isinstance(body["feasible"], bool)
    assert body["iterations_evaluated"] >= 1
    base = body["comparison"]["base"]
    prop = body["comparison"]["proposal"]
    assert base["demand_fingerprint"] == prop["demand_fingerprint"]
    assert prop["completed_trips"] + prop["pending_in_network"] + prop["pending_external"] == (
        prop["requested_trips"]
    )


def test_http_optimize_unknown_case_returns_404() -> None:
    client = TestClient(create_app())
    r = client.post("/api/simulate/optimize", json={"case_id": "caso_inexistente"})
    assert r.status_code == 404


def test_http_optimize_invalid_constraints_return_422() -> None:
    client = TestClient(create_app())

    r_green = client.post(
        "/api/simulate/optimize",
        json={"case_id": "costanera_nueva_tajamar", "min_green_s": 60, "max_green_s": 20},
    )
    assert r_green.status_code == 422

    r_sat = client.post(
        "/api/simulate/optimize",
        json={"case_id": "costanera_nueva_tajamar", "max_transversal_saturation": 1.5},
    )
    assert r_sat.status_code == 422
