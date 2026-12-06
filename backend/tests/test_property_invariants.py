"""Fuzz determinista de invariantes del simulador y VPN."""

from __future__ import annotations

import random

from digital_twin.domain.models import (
    DemandSet,
    FinancialAssumptions,
    GeoPoint,
    Intersection,
    Link,
    Network,
    SignalPhase,
    SignalPlan,
    Trip,
)
from digital_twin.infrastructure.finance.vpn_calculator import DeterministicVpnCalculator
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)


DT_VALUES = (1, 3, 5, 7, 11, 13)


def _scenario(rng: random.Random, index: int, *, cover_edges: bool = False):
    """Red lineal conectada: n cruces controlan los links de entrada a cada cruce."""
    intersection_count = rng.randint(2, 6)
    link_count = intersection_count + 1
    links = tuple(
        Link(
            id=f"s{index}_l{i}",
            name=f"Tramo {i}",
            from_node=f"n{i}",
            to_node=f"n{i + 1}",
            length_m=rng.randint(30, 300),
            lanes=1,
            storage_capacity_veh=(1 if index % 2 == 0 else 50) if cover_edges else rng.randint(1, 50),
            saturation_flow_vph=float(rng.randint(0, 2400)),
            free_flow_speed_kmh=float(rng.randint(10, 60)),
            allowed_turns=("straight",),
            coordinates=(GeoPoint(-70.6, -33.4), GeoPoint(-70.599, -33.4)),
            is_external_entry=(i == 0),
            is_transversal=(i > 0 and rng.choice((True, False))),
        )
        for i in range(link_count)
    )
    intersections = tuple(
        Intersection(
            id=f"n{i + 1}",
            name=f"Cruce {i + 1}",
            location=GeoPoint(-70.6 + i * 0.001, -33.4),
            incoming_link_ids=(links[i].id,),
            outgoing_link_ids=(links[i + 1].id,) if i + 1 < link_count else (),
        )
        for i in range(intersection_count)
    )
    network = Network(
        id=f"net_{index}", name=f"Red {index}", city="Santiago",
        center=GeoPoint(-70.6, -33.4), links=links, intersections=intersections,
    )

    plans = []
    for i, intersection in enumerate(intersections):
        # Yellow=1 mantiene ciclo válido incluso cuando green_s=0.
        green = (0 if index % 2 == 0 else 180) if cover_edges else rng.randint(0, 180)
        phase = SignalPhase(
            id=f"s{index}_ph{i}", name="Fase", green_s=green, yellow_s=1,
            all_red_s=0, served_link_ids=(links[i].id,),
        )
        plans.append(SignalPlan(
            id=f"s{index}_plan{i}", name="Plan", intersection_id=intersection.id,
            offset_s=rng.randint(0, 180), phases=(phase,),
        ))

    dt_s = DT_VALUES[index % len(DT_VALUES)] if cover_edges else rng.choice(DT_VALUES)
    load_factor = index % 5 if cover_edges else rng.randint(0, 4)
    trip_count = round(rng.randint(1, 12) * load_factor)
    horizon_s = 60
    trips = tuple(
        Trip(
            id=f"s{index}_t{j}",
            depart_s=rng.randint(0, horizon_s - 1),
            origin_link_id=links[0].id,
            path_link_ids=tuple(link.id for link in links),
            occupancy=float(rng.randint(1, 5)),
        )
        for j in range(trip_count)
    )
    demand = DemandSet(
        id=f"d{index}", label="Fuzz", horizon_s=horizon_s, seed=index,
        scale_factor=float(load_factor), trips=trips,
    )
    return network, tuple(plans), demand, dt_s


def test_simulator_invariants_across_160_deterministic_networks() -> None:
    rng = random.Random(20261205)
    simulator = DiscreteQueueTrafficSimulator()

    for index in range(160):
        # Los primeros 10 fijan extremos; el resto conserva variedad aleatoria.
        network, plans, demand, dt_s = _scenario(rng, index, cover_edges=index < 10)
        first = simulator.run(
            scenario_label="property", network=network, signal_plans=plans,
            demand=demand, dt_s=dt_s, record_timeline=True,
        )
        second = simulator.run(
            scenario_label="property", network=network, signal_plans=plans,
            demand=demand, dt_s=dt_s, record_timeline=True,
        )

        assert first == second
        assert first.completed_trips + first.pending_in_network + first.pending_external == len(demand.trips)
        assert first.total_delay_veh_min >= 0
        assert first.total_person_delay_hours >= 0
        capacity_by_id = {link.id: link.storage_capacity_veh for link in network.links}
        assert all(0 <= metric.max_queue_veh <= capacity_by_id[metric.link_id] for metric in first.link_metrics)


def test_vpn_range_order_for_extreme_delay_and_cancellation_combinations() -> None:
    calculator = DeterministicVpnCalculator()
    for delay_months in range(61):
        for is_cancelled in (False, True):
            assumptions = FinancialAssumptions(
                currency="MUSD", capex_musd=200.0, annual_net_cashflow_musd=32.0,
                operating_years=15, discount_rate_annual=0.09,
                delay_months=delay_months, monthly_holding_cost_musd=0.45,
                redesign_cost_musd=35.0, salvage_value_musd=40.0,
                is_cancelled=is_cancelled,
            )
            result = calculator.evaluate_delay_vpn(assumptions)
            assert result.delayed_npv_low_musd <= result.delayed_npv_mid_musd <= result.delayed_npv_high_musd
