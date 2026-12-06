"""Motor vial determinista de tiempo discreto con almacenamiento finito y spillback."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass

from digital_twin.domain.models import (
    DemandSet,
    Link,
    LinkMetrics,
    Network,
    SignalPlan,
    SimulationRunResult,
    TimestepSnapshot,
    Trip,
)


@dataclass
class _ActiveVehicle:
    trip: Trip
    path_idx: int
    entered_link_at_s: int
    ready_to_exit_at_s: int


class DiscreteQueueTrafficSimulator:
    """Implementación determinista de TrafficSimulatorPort.

    Propiedades garantizadas:
    - Almacenamiento finito por tramo (`storage_capacity_veh`).
    - Si el tramo siguiente está lleno, bloquea la descarga desde aguas arriba (spillback).
    - Las solicitudes que no caben en el acceso de origen esperan fuera de la red (`external_queues`)
      y su espera se contabiliza en la demora total hasta el corte.
    - Conservación exacta: `completed + pending_in_network + pending_external == requested`.
    """

    def run(
        self,
        *,
        scenario_label: str,
        network: Network,
        signal_plans: tuple[SignalPlan, ...],
        demand: DemandSet,
        dt_s: int = 5,
        record_timeline: bool = True,
    ) -> SimulationRunResult:
        links = network.link_map()
        plan_by_inter = {plan.intersection_id: plan for plan in signal_plans}

        # Mapear qué cruce controla la salida de cada tramo (to_node)
        green_lookup: dict[str, SignalPlan] = {}
        for link in network.links:
            if link.to_node in plan_by_inter:
                green_lookup[link.id] = plan_by_inter[link.to_node]

        # Agrupar salidas de viajes por instante discreto
        arrivals_by_step: dict[int, list[Trip]] = {}
        for trip in demand.trips:
            step_t = (trip.depart_s // dt_s) * dt_s
            if step_t < demand.horizon_s:
                arrivals_by_step.setdefault(step_t, []).append(trip)

        # Estado por tramo
        link_queues: dict[str, deque[_ActiveVehicle]] = {lid: deque() for lid in links}
        external_queues: dict[str, deque[Trip]] = {lid: deque() for lid in links}
        discharge_budget: dict[str, float] = {lid: 0.0 for lid in links}
        # Carga de cada tramo en equivalentes en autos (== largo de cola cuando todo pesa 1.0).
        load: dict[str, float] = {lid: 0.0 for lid in links}
        # Parte de la deuda de presupuesto que viene del tiempo perdido al partir (se perdona al terminar el verde).
        lost_debt: dict[str, float] = {lid: 0.0 for lid in links}

        # Acumuladores de métricas
        max_queue: dict[str, int] = {lid: 0 for lid in links}
        max_ext_queue: dict[str, int] = {lid: 0 for lid in links}
        sum_queue: dict[str, int] = {lid: 0 for lid in links}
        spillback_steps: dict[str, int] = {lid: 0 for lid in links}
        throughput: dict[str, int] = {lid: 0 for lid in links}

        completed_trips = 0
        total_delay_veh_s = 0.0
        total_person_delay_s = 0.0
        external_wait_veh_s = 0.0
        timeline: list[TimestepSnapshot] = []

        # Tiempo libre mínimo por viaje para separar tiempo libre de demora real
        free_flow_time_by_link: dict[str, int] = {}
        for lid, link in links.items():
            speed_mps = max(1.0, link.free_flow_speed_kmh / 3.6)
            free_flow_time_by_link[lid] = max(dt_s, int(round(link.length_m / speed_mps)))

        num_steps = max(1, (demand.horizon_s + dt_s - 1) // dt_s)

        for step_idx in range(num_steps):
            t = step_idx * dt_s
            step_duration_s = min(dt_s, demand.horizon_s - t)

            # 1. Encolar nuevas solicitudes en cola exterior del origen
            for trip in arrivals_by_step.get(t, ()):
                external_queues[trip.origin_link_id].append(trip)

            # 2. Ingresar vehículos desde cola exterior si el tramo de origen tiene espacio
            for lid, ext_q in external_queues.items():
                link = links[lid]
                in_q = link_queues[lid]
                while ext_q and load[lid] < link.storage_capacity_veh:
                    trip = ext_q.popleft()
                    load[lid] += trip.pce
                    in_q.append(
                        _ActiveVehicle(
                            trip=trip,
                            path_idx=0,
                            entered_link_at_s=t,
                            ready_to_exit_at_s=t + free_flow_time_by_link[lid],
                        )
                    )

            # 3. Descarga controlada por semáforo + chequeo de spillback aguas abajo
            step_spill_links: list[str] = []
            for lid, link in links.items():
                q = link_queues[lid]
                if not q:
                    discharge_budget[lid] = self._settle(discharge_budget[lid], lost_debt[lid])
                    lost_debt[lid] = 0.0
                    continue

                green, lost_s = self._green_state(lid, t, dt_s, green_lookup.get(lid))
                if not green:
                    discharge_budget[lid] = self._settle(discharge_budget[lid], lost_debt[lid])
                    lost_debt[lid] = 0.0
                    continue

                # Flujo de saturación en vehículos por paso step_duration_s
                sat_now = link.effective_saturation_flow(t)
                discharge_budget[lid] += (sat_now / 3600.0) * step_duration_s
                if lost_s > 0:  # primer paso del verde: la cola parte con retraso
                    owed = lost_s * sat_now / 3600.0
                    discharge_budget[lid] -= owed
                    lost_debt[lid] += owed
                if discharge_budget[lid] < 1.0:
                    continue

                blocked_by_downstream = False
                # Cada vehículo gasta `pce` del presupuesto; con todo en 1.0 equivale a soltar int(presupuesto).
                while discharge_budget[lid] >= 1.0 and q:
                    veh = q[0]
                    if veh.ready_to_exit_at_s > t:
                        break
                    next_idx = veh.path_idx + 1
                    if next_idx >= len(veh.trip.path_link_ids):
                        # Completa viaje saliendo de la red
                        q.popleft()
                        load[lid] -= veh.trip.pce
                        completed_trips += 1
                        throughput[lid] += 1
                        discharge_budget[lid] -= veh.trip.pce
                        free_total = sum(free_flow_time_by_link[p] for p in veh.trip.path_link_ids)
                        actual_total = min(demand.horizon_s, t + step_duration_s) - veh.trip.depart_s
                        trip_delay_s = max(0, actual_total - free_total)
                        total_delay_veh_s += trip_delay_s
                        total_person_delay_s += trip_delay_s * veh.trip.occupancy
                    else:
                        next_lid = veh.trip.path_link_ids[next_idx]
                        next_link = links[next_lid]
                        if load[next_lid] >= next_link.storage_capacity_veh:
                            # Bloqueo físico aguas arriba (spillback)
                            blocked_by_downstream = True
                            break
                        q.popleft()
                        load[lid] -= veh.trip.pce
                        load[next_lid] += veh.trip.pce
                        link_queues[next_lid].append(
                            _ActiveVehicle(
                                trip=veh.trip,
                                path_idx=next_idx,
                                entered_link_at_s=t,
                                ready_to_exit_at_s=t + free_flow_time_by_link[next_lid],
                            )
                        )
                        throughput[lid] += 1
                        discharge_budget[lid] -= veh.trip.pce

                if blocked_by_downstream:
                    spillback_steps[lid] += 1
                    step_spill_links.append(lid)

            # 4. Contabilizar espera exterior y estadísticas por tramo
            for lid in links:
                cur_q = len(link_queues[lid])
                cur_ext = len(external_queues[lid])
                sum_queue[lid] += cur_q
                if cur_q > max_queue[lid]:
                    max_queue[lid] = cur_q
                if cur_ext > max_ext_queue[lid]:
                    max_ext_queue[lid] = cur_ext
                if cur_ext > 0:
                    external_wait_veh_s += cur_ext * step_duration_s

            if record_timeline and (step_idx % max(1, 15 // dt_s) == 0 or step_idx == num_steps - 1):
                timeline.append(
                    TimestepSnapshot(
                        time_s=t,
                        link_queues={lid: len(q) for lid, q in link_queues.items()},
                        external_queues={lid: len(q) for lid, q in external_queues.items()},
                        spillback_links=tuple(step_spill_links),
                        completed_so_far=completed_trips,
                    )
                )

        # 5. Contabilizar demora acumulada hasta el corte para vehículos pendientes
        pending_in_network = 0
        for lid, q in link_queues.items():
            pending_in_network += len(q)
            for veh in q:
                elapsed = max(0, demand.horizon_s - veh.trip.depart_s)
                traversed_free = sum(
                    free_flow_time_by_link[p] for p in veh.trip.path_link_ids[: veh.path_idx + 1]
                )
                trip_delay_s = max(0, elapsed - traversed_free)
                total_delay_veh_s += trip_delay_s
                total_person_delay_s += trip_delay_s * veh.trip.occupancy

        pending_external = 0
        for ext_q in external_queues.values():
            pending_external += len(ext_q)
            for trip in ext_q:
                trip_delay_s = max(0, demand.horizon_s - trip.depart_s)
                total_delay_veh_s += trip_delay_s
                total_person_delay_s += trip_delay_s * trip.occupancy

        requested = len(demand.trips)
        total_delay_min = round(total_delay_veh_s / 60.0, 2)
        total_person_delay_hours = round(total_person_delay_s / 3600.0, 2)
        ext_wait_min = round(external_wait_veh_s / 60.0, 2)
        avg_delay_min = round(total_delay_min / requested, 2) if requested > 0 else 0.0

        link_metrics = tuple(
            LinkMetrics(
                link_id=lid,
                link_name=links[lid].name,
                is_transversal=links[lid].is_transversal,
                storage_capacity_veh=links[lid].storage_capacity_veh,
                max_queue_veh=max_queue[lid],
                max_external_queue_veh=max_ext_queue[lid],
                spillback_steps=spillback_steps[lid],
                avg_queue_veh=round(sum_queue[lid] / num_steps, 2),
                throughput_veh=throughput[lid],
            )
            for lid in links
        )

        result = SimulationRunResult(
            scenario_label=scenario_label,
            demand_fingerprint=demand.fingerprint(),
            horizon_s=demand.horizon_s,
            dt_s=dt_s,
            requested_trips=requested,
            completed_trips=completed_trips,
            pending_in_network=pending_in_network,
            pending_external=pending_external,
            total_delay_veh_min=total_delay_min,
            external_wait_veh_min=ext_wait_min,
            avg_delay_per_trip_min=avg_delay_min,
            link_metrics=link_metrics,
            timeline=tuple(timeline),
            total_person_delay_hours=total_person_delay_hours,
        )
        result.validate_invariants()
        return result

    @staticmethod
    def _settle(budget: float, lost_debt: float) -> float:
        """Al cortar la descarga: el sobrante se pierde; la deuda por peso se arrastra y la de tiempo perdido se perdona."""
        b = min(0.0, budget)
        return b + min(lost_debt, -b) if b < 0.0 and lost_debt > 0.0 else b

    @staticmethod
    def _green_state(link_id: str, time_s: int, dt_s: int, plan: SignalPlan | None) -> tuple[bool, int]:
        """(¿verde para el tramo?, tiempo perdido a aplicar en este paso: solo en el primer paso del verde)."""
        if plan is None:
            return True, 0
        pos = (time_s - plan.offset_s) % plan.cycle_s
        cursor = 0
        for phase in plan.phases:
            if cursor <= pos < cursor + phase.green_s:
                if link_id not in phase.served_link_ids:
                    return False, 0
                return True, (phase.lost_time_s if pos - cursor < dt_s else 0)
            cursor += phase.duration_s
        return False, 0
