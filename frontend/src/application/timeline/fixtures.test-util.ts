/** Fixture Tajamar-like para pruebas del timeline (sin expedientes reales). */
import type { ComparisonResult, Link, Network, SimulationRunResult, SpilloverAlert, TimelinePoint } from "../../domain/types";

const link = (id: string, name: string, lon: number, cap = 40): Link => ({
  id, name, from_node: `n-${id}`, to_node: `n-${id}b`, length_m: 120, lanes: 2, storage_capacity_veh: cap, saturation_flow_vph: 1800,
  free_flow_speed_kmh: 40, allowed_turns: [], coordinates: [{ lon, lat: -33.417 }, { lon: lon + 0.001, lat: -33.417 }],
  is_external_entry: false, is_transversal: id === "T", data_status: "estimado",
});
export const network: Network = {
  id: "n", name: "Tajamar", city: "Santiago", center: { lon: -70.6, lat: -33.417 },
  links: [link("A", "Andrés Bello", -70.61), link("T", "Nueva Tajamar", -70.6)], intersections: [],
};
export const pt = (time_s: number, link_queues: Record<string, number>, spillback_links: string[] = [], completed_so_far = 0): TimelinePoint =>
  ({ time_s, link_queues, external_queues: {}, spillback_links, completed_so_far });
export const mkRun = (timeline: TimelinePoint[], over: Partial<SimulationRunResult> = {}): SimulationRunResult => ({
  scenario_label: "x", demand_fingerprint: "fp", horizon_s: 1800, dt_s: 5, requested_trips: 100, completed_trips: 80,
  pending_in_network: 10, pending_external: 10, total_delay_veh_min: 10, external_wait_veh_min: 0, avg_delay_per_trip_min: 0.1,
  link_metrics: network.links.map((l) => ({ link_id: l.id, link_name: l.name, is_transversal: l.is_transversal, storage_capacity_veh: l.storage_capacity_veh,
    max_queue_veh: 38, max_external_queue_veh: 0, spillback_steps: 3, avg_queue_veh: 5, throughput_veh: 50 })),
  timeline, ...over,
});
export const alertT: SpilloverAlert = { link_id: "T", link_name: "Nueva Tajamar", base_max_queue: 10, proposal_max_queue: 38, delta_queue: 28, is_transversal: true, spillback_worsened: true, reason: "r" };
export const mkComparison = (base: TimelinePoint[], proposal: TimelinePoint[], alerts: SpilloverAlert[] = []): ComparisonResult => ({
  case_id: "c", demand_label: "d", delta_delay_veh_min: 0, delta_delay_pct: 0, delta_completed_trips: 0, recommendation: "", proposal_rejected_for_spillover: false,
  spillover_alerts: alerts, base: mkRun(base), proposal: mkRun(proposal),
});
