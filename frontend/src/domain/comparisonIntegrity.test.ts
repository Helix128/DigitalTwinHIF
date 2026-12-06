import { describe, expect, it } from "vitest";
import { assessAll, assessComparison } from "./comparisonIntegrity";
import { comparison, run } from "../test/fixtures";

describe("assessComparison", () => {
  it("acepta misma demanda y balance", () => {
    expect(assessComparison(comparison())).toEqual({ valid: true, issues: [] });
  });
  it("rechaza demanda distinta y balance roto (fixture P0 #2)", () => {
    const c = comparison({ proposal: run({ demand_fingerprint: "fp-2", requested_trips: 1500, completed_trips: 1400, pending_in_network: 10, pending_external: 0 }) });
    const r = assessComparison(c);
    expect(r.valid).toBe(false);
    expect(r.issues.map((i) => i.code).sort()).toEqual(["demand_fingerprint_mismatch", "proposal_balance_mismatch", "requested_trips_mismatch"]);
  });
  it("rechaza métricas no finitas", () => {
    expect(assessComparison(comparison({ base: run({ completed_trips: Number.NaN }) })).valid).toBe(false);
  });
  it("assessAll exige al menos una comparación válida", () => {
    expect(assessAll([]).valid).toBe(false);
    expect(assessAll([comparison(), comparison({ base: run({ pending_external: 99 }) })]).valid).toBe(false);
  });
});
