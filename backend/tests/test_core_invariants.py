"""Tests de invariantes del dominio, motor vial, VPN y guardrail anti-alucinación."""

from __future__ import annotations

from pathlib import Path
import pytest

from digital_twin.application.use_cases import (
    CalculateDelayVpnUseCase,
    CompareScenariosUseCase,
)
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import (
    DemandSet,
    FinancialAssumptions,
    GeoPoint,
    Intersection,
    LaneOverride,
    Link,
    Network,
    ProposalPatch,
    SignalPhase,
    SignalPhaseOverride,
    SignalPlan,
    Trip,
)
from digital_twin.infrastructure.finance.vpn_calculator import DeterministicVpnCalculator
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"


def test_costanera_cases_compare_preserve_trips_and_same_demand() -> None:
    repo = JsonCaseRepository(CASES_DIR)
    sim = DiscreteQueueTrafficSimulator()
    uc = CompareScenariosUseCase(case_repo=repo, simulator=sim)

    for case_id in ("costanera_nueva_tajamar", "costanera_holanda_hospital"):
        results = uc.execute(case_id=case_id)
        assert len(results) == 3  # baja, media, alta
        for comp in results:
            comp.validate_invariants()
            assert comp.base.demand_fingerprint == comp.proposal.demand_fingerprint
            assert comp.base.requested_trips == comp.proposal.requested_trips
            assert comp.base.completed_trips + comp.base.pending_trips == comp.base.requested_trips
            assert (
                comp.proposal.completed_trips + comp.proposal.pending_trips
                == comp.proposal.requested_trips
            )


def test_spillback_blocks_upstream_when_downstream_link_is_full() -> None:
    # Red mínima de 2 tramos en serie donde tramo 2 tiene capacidad 2 y semáforo siempre rojo
    lk1 = Link(
        id="l1",
        name="Tramo 1",
        from_node="ext",
        to_node="n1",
        length_m=50,
        lanes=1,
        storage_capacity_veh=5,
        saturation_flow_vph=3600,
        free_flow_speed_kmh=36,
        allowed_turns=("straight",),
        coordinates=(GeoPoint(0.0, 0.0), GeoPoint(0.0, 0.001)),
        is_external_entry=True,
    )
    lk2 = Link(
        id="l2",
        name="Tramo 2 (cuello)",
        from_node="n1",
        to_node="n2",
        length_m=50,
        lanes=1,
        storage_capacity_veh=2,
        saturation_flow_vph=3600,
        free_flow_speed_kmh=36,
        allowed_turns=("exit",),
        coordinates=(GeoPoint(0.0, 0.001), GeoPoint(0.0, 0.002)),
    )
    net = Network(
        id="net_spill",
        name="Spillback test",
        city="Test",
        center=GeoPoint(0.0, 0.0),
        links=(lk1, lk2),
        intersections=(
            Intersection("n1", "N1", GeoPoint(0.0, 0.001), ("l1",), ("l2",)),
            Intersection("n2", "N2", GeoPoint(0.0, 0.002), ("l2",), ()),
        ),
    )
    # N2 no sirve a l2 -> l2 se llena con 2 vehículos y debe bloquear a l1 + generar cola exterior
    plan_n2 = SignalPlan(
        id="p2",
        name="Bloqueado",
        intersection_id="n2",
        offset_s=0,
        phases=(SignalPhase("ph0", "Rojo a l2", green_s=30, yellow_s=0, all_red_s=0, served_link_ids=()),),
    )
    trips = tuple(Trip(id=f"t{i}", depart_s=0, origin_link_id="l1", path_link_ids=("l1", "l2")) for i in range(10))
    demand = DemandSet(id="d1", label="Test", horizon_s=60, seed=1, scale_factor=1.0, trips=trips)

    res = DiscreteQueueTrafficSimulator().run(
        scenario_label="spill_test",
        network=net,
        signal_plans=(plan_n2,),
        demand=demand,
        dt_s=5,
    )
    res.validate_invariants()
    l1_metrics = next(m for m in res.link_metrics if m.link_id == "l1")
    l2_metrics = next(m for m in res.link_metrics if m.link_id == "l2")
    assert l2_metrics.max_queue_veh == 2
    assert l1_metrics.spillback_steps > 0
    assert res.pending_external > 0
    assert res.completed_trips == 0


def test_proposal_validator_rejects_hallucinated_links_or_phases() -> None:
    repo = JsonCaseRepository(CASES_DIR)
    case = repo.get_case("costanera_nueva_tajamar")

    bad_link_patch = ProposalPatch(
        id="bad_1",
        name="Calle inventada",
        summary="Test",
        lane_overrides=(LaneOverride(link_id="calle_que_no_existe", lanes=1),),
    )
    with pytest.raises(DomainValidationError):
        case.network.validate_proposal_patch(bad_link_patch, case.base_plans)

    bad_phase_patch = ProposalPatch(
        id="bad_2",
        name="Fase inventada",
        summary="Test",
        signal_overrides=(
            SignalPhaseOverride(intersection_id="int_tajamar", phase_id="fase_fantasma", green_s=30),
        ),
    )
    with pytest.raises(DomainValidationError):
        case.network.validate_proposal_patch(bad_phase_patch, case.base_plans)


def test_vpn_calculator_penalizes_delay_and_returns_ordered_range() -> None:
    uc = CalculateDelayVpnUseCase(DeterministicVpnCalculator())
    assumptions = FinancialAssumptions(
        currency="MUSD",
        capex_musd=200.0,
        annual_net_cashflow_musd=32.0,
        operating_years=15,
        discount_rate_annual=0.09,
        delay_months=18,
        monthly_holding_cost_musd=0.45,
        redesign_cost_musd=35.0,
    )
    res = uc.execute(assumptions)
    assert res.delayed_npv_low_musd <= res.delayed_npv_mid_musd <= res.delayed_npv_high_musd
    assert res.delta_npv_mid_musd < 0


@pytest.mark.asyncio
async def test_croma_adapter_falls_back_to_official_cache_without_key() -> None:
    from digital_twin.infrastructure.integrations.croma_adapter import CromaEvidenceAdapter

    adapter = CromaEvidenceAdapter(
        api_key="",
        base_url="https://api.croma.run",
        cache_dir=CASES_DIR / "cache",
        fallback_to_cache=True,
    )
    records = await adapter.fetch_case_evidence(
        case_id="costanera_nueva_tajamar",
        routes=("405",),
        center_lat=-33.4155,
        center_lon=-70.6056,
    )
    assert len(records) >= 3
    assert all(r.cached is True for r in records)


def test_tie_recommendation_reports_no_net_change() -> None:
    repo = JsonCaseRepository(CASES_DIR)
    sim = DiscreteQueueTrafficSimulator()
    uc = CompareScenariosUseCase(case_repo=repo, simulator=sim)
    tie_patch = ProposalPatch(
        id="qa_tie",
        name="Sin cambios",
        summary="Propuesta idéntica al plan base",
        signal_overrides=(),
        lane_overrides=(),
        offset_overrides={},
        confirmed_by_human=True,
    )
    comps = uc.execute(
        case_id="costanera_nueva_tajamar",
        proposal=tie_patch,
        demand_id="dem_mid",
        record_timeline=False,
    )
    assert len(comps) == 1
    comp = comps[0]
    assert comp.delta_delay_veh_min == 0.0
    assert "Sin cambio neto" in comp.recommendation
    assert "aumenta" not in comp.recommendation
