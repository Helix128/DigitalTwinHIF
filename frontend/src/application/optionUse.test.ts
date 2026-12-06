import { describe, expect, it } from "vitest";
import type { OptionCandidate } from "../domain/options";
import type { CaseDetail } from "../domain/types";
import { adjustmentsFromOption } from "./optionUse";

const detail = {
  network: { links: [{ id: "l1", lanes: 2, saturation_flow_vph: 1800 }] },
  base_plans: [{ id: "plan1", intersection_id: "i1", offset_s: 5, phases: [{ id: "ph1", green_s: 40 }] }],
} as unknown as CaseDetail;
const opt = (patch: Record<string, unknown>, origin: OptionCandidate["origin"] = "catalog"): OptionCandidate =>
  ({ id: "o", label: "O", origin, interventions: [], proposal_patch: patch, criteria: {}, axes: {}, recommendation: null });

describe("adjustmentsFromOption", () => {
  it("escalonar salidas no se carga como supuesto: mueve personas de hora", () => {
    const r = adjustmentsFromOption(opt({ stagger_overrides: { l1: 30 } }), detail);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain("mueve personas de hora");
  });

  it("convierte verdes, desfases y pistas en parámetros del catálogo", () => {
    const r = adjustmentsFromOption(opt({ signal_overrides: [{ intersection_id: "i1", phase_id: "ph1", green_s: 46 }], offset_overrides: { i1: 9 }, lane_overrides: [{ link_id: "l1", lanes: 3, saturation_flow_vph: null }] }), detail);
    expect(r.ok && r.accepted.map((a) => [a.parametro, a.valor_sugerido])).toEqual([
      ["signal_plans.i1.phases.ph1.green_s", 46], ["signal_plans.i1.offset_s", 9], ["links.l1.lanes", 3]]);
  });
  it("omite lo que ya coincide y explica cuando no queda nada", () => {
    const r = adjustmentsFromOption(opt({ signal_overrides: [{ intersection_id: "i1", phase_id: "ph1", green_s: 40 }] }), detail);
    expect(r).toEqual({ ok: false, reason: expect.stringContaining("ya coincide") });
  });
  it("base y opciones sin cambios simulables no son convertibles", () => {
    expect(adjustmentsFromOption(opt({}, "baseline"), detail)).toEqual({ ok: false, reason: expect.stringContaining("situación actual") });
    expect(adjustmentsFromOption(opt({}), detail)).toEqual({ ok: false, reason: expect.stringContaining("no cambia semáforos") });
  });
});
