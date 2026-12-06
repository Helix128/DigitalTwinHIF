/** Fixtures aisladas para pruebas (no tocan expedientes reales ni servicios pagados). */
import type { ComparisonResult, SimulationRunResult } from "../domain/types";

export function run(over: Partial<SimulationRunResult> = {}): SimulationRunResult {
  return {
    scenario_label: "base", demand_fingerprint: "fp-1", horizon_s: 1800, dt_s: 5,
    requested_trips: 1680, completed_trips: 1600, pending_in_network: 50, pending_external: 30,
    total_delay_veh_min: 1000, external_wait_veh_min: 10, avg_delay_per_trip_min: 0.6,
    link_metrics: [], timeline: [], ...over,
  };
}

export function comparison(over: Partial<ComparisonResult> = {}): ComparisonResult {
  return {
    case_id: "costanera_nueva_tajamar", demand_label: "Carga media", delta_delay_veh_min: -835, delta_delay_pct: -83.5,
    delta_completed_trips: 20, recommendation: "", proposal_rejected_for_spillover: false, spillover_alerts: [],
    base: run(), proposal: run({ scenario_label: "propuesta", completed_trips: 1620, pending_in_network: 40, pending_external: 20, total_delay_veh_min: 165 }),
    ...over,
  };
}
