/** Fixtures de la línea C: comparación inválida (demanda y balance alterados). */
import type { ComparisonResult } from "../domain/types";
import { comparison, run } from "./fixtures";

export function invalidComparison(over: Partial<ComparisonResult> = {}): ComparisonResult {
  return comparison({
    base: run({ demand_fingerprint: "fp-1" }),
    proposal: run({ scenario_label: "propuesta", demand_fingerprint: "fp-2", requested_trips: 1700, completed_trips: 1500, pending_in_network: 10, pending_external: 10, total_delay_veh_min: 165 }),
    ...over,
  });
}
