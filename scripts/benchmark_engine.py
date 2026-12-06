#!/usr/bin/env python3
"""Benchmark reproducible del motor vial local (sin llamadas de red)."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import platform
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend" / "src"))

from digital_twin.domain.models import (  # noqa: E402
    DemandSet,
    GeoPoint,
    Intersection,
    Link,
    Network,
    SignalPhase,
    SignalPlan,
    Trip,
)
from digital_twin.infrastructure.persistence.json_case_repository import (  # noqa: E402
    JsonCaseRepository,
)
from digital_twin.infrastructure.simulation.discrete_queue_engine import (  # noqa: E402
    DiscreteQueueTrafficSimulator,
)


def percentile(values: list[float], percentile_value: float) -> float:
    """Percentil nearest-rank (método inclusivo del máximo para n pequeño)."""
    return sorted(values)[max(0, math.ceil(percentile_value * len(values)) - 1)]


def summarize(label: str, trips: int, links: int, dt_s: int, samples: list[float]) -> dict:
    return {
        "scenario": label,
        "links": links,
        "trips": trips,
        "dt_s": dt_s,
        "repetitions": len(samples),
        "p50_ms": round(percentile(samples, 0.50), 3),
        "p95_ms": round(percentile(samples, 0.95), 3),
        "max_ms": round(max(samples), 3),
    }


def cpu_model() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text(encoding="utf-8").splitlines():
            if line.lower().startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or "no informado"


def measure(simulator, kwargs: dict, repetitions: int) -> list[float]:
    simulator.run(**kwargs)  # calentamiento fuera de las muestras
    samples = []
    for _ in range(repetitions):
        start = time.perf_counter_ns()
        simulator.run(**kwargs)
        samples.append((time.perf_counter_ns() - start) / 1_000_000)
    return samples


def synthetic(intersections_count: int, trip_count: int) -> tuple[Network, tuple[SignalPlan, ...], DemandSet]:
    links = []
    intersections = []
    plans = []
    for i in range(intersections_count):
        link_id = f"lk_{i:03d}"
        inter_id = f"int_{i:03d}"
        next_node = f"int_{i + 1:03d}" if i + 1 < intersections_count else "terminal"
        links.append(Link(
            id=link_id, name=link_id,
            from_node=f"ext_{i:03d}" if i == 0 else f"int_{i - 1:03d}",
            to_node=inter_id, length_m=100, lanes=1, storage_capacity_veh=10001,
            saturation_flow_vph=3600, free_flow_speed_kmh=36,
            allowed_turns=("straight",), coordinates=(GeoPoint(-70.6, -33.4), GeoPoint(-70.6, -33.4)),
            is_external_entry=(i == 0),
        ))
        intersections.append(Intersection(inter_id, inter_id, GeoPoint(-70.6, -33.4),
                                          (link_id,), (() if i + 1 == intersections_count else (f"lk_{i + 1:03d}",))))
        plans.append(SignalPlan(
            id=f"sp_{i:03d}", name=f"sp_{i:03d}", intersection_id=inter_id,
            offset_s=0, phases=(SignalPhase(f"ph_{i:03d}", "green", 60, 0, 0, (link_id,)),),
        ))
    terminal_id = f"lk_{intersections_count:03d}"
    links.append(Link(
        id=terminal_id, name=terminal_id, from_node=f"int_{intersections_count - 1:03d}",
        to_node="terminal", length_m=100, lanes=1, storage_capacity_veh=10001,
        saturation_flow_vph=3600, free_flow_speed_kmh=36, allowed_turns=("straight",),
        coordinates=(GeoPoint(-70.6, -33.4), GeoPoint(-70.6, -33.4)),
    ))
    network = Network(f"synthetic_{intersections_count}", "Synthetic chain", "synthetic",
                      GeoPoint(-70.6, -33.4), tuple(links), tuple(intersections))
    path = tuple(link.id for link in links)
    horizon_s = 600
    trips = tuple(Trip(f"trip_{i:05d}", int(i * horizon_s / trip_count), path[0], path)
                  for i in range(trip_count))
    demand = DemandSet(f"synthetic_{intersections_count}_{trip_count}", "synthetic", horizon_s,
                       42, 1.0, trips)
    return network, tuple(plans), demand


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repetitions", type=int, default=5)
    parser.add_argument("--synthetic-trip-counts", type=int, nargs="+", default=[100, 1000, 10000])
    parser.add_argument("--json", action="store_true", help="emitir JSON sin texto adicional")
    args = parser.parse_args()
    if args.repetitions < 1 or any(n < 1 for n in args.synthetic_trip_counts):
        parser.error("repetitions y cantidades de viajes deben ser positivos")

    simulator = DiscreteQueueTrafficSimulator()
    repo = JsonCaseRepository(ROOT / "cases")
    results = []
    for case_id in repo.list_case_ids():
        case = repo.get_case(case_id)
        for demand in case.demand_profiles:
            for dt_s in (1, 5):
                samples = measure(simulator, {
                    "scenario_label": case_id,
                    "network": case.network,
                    "signal_plans": case.base_plans,
                    "demand": demand,
                    "dt_s": dt_s,
                    "record_timeline": False,
                }, args.repetitions)
                results.append(summarize(f"case:{case_id}:{demand.id}", len(demand.trips),
                                         len(case.network.links), dt_s, samples))

    for count in (10, 25, 50):
        for trip_count in args.synthetic_trip_counts:
            network, plans, demand = synthetic(count, trip_count)
            samples = measure(simulator, {
                "scenario_label": demand.id, "network": network, "signal_plans": plans,
                "demand": demand, "dt_s": 5, "record_timeline": False,
            }, args.repetitions)
            results.append(summarize(f"synthetic:{count}x:{trip_count}", trip_count,
                                     len(network.links), 5, samples))

    output = {
        "status": "observado",
        "measured_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "python": platform.python_version(),
        "platform": platform.platform(),
        "cpu": cpu_model(),
        "repetitions": args.repetitions,
        "warmups_per_scenario": 1,
        "clock": "time.perf_counter_ns",
        "results": results,
    }
    print(json.dumps(output, ensure_ascii=False, indent=2) if args.json else json.dumps(output, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
