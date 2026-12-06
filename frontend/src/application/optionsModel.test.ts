import { describe, expect, it } from "vitest";
import type { OptionCandidate, OptionCriterion, OptionsEvaluation } from "../domain/options";
import { criterionView, droppedAxes, interventionLabels, mobilityView, orderOptions, parseWeights, riskCases, riskCounts } from "./optionsModel";

const crit = (key: string, over: Partial<OptionCriterion> = {}): OptionCriterion => ({ key, label: key, value: 1, unit: "u", status: "estimado", method: "", range: null, sources: [], notes: [], detail: {}, ...over });
const cand = (id: string, over: Partial<OptionCandidate> = {}): OptionCandidate => ({ id, label: `Op ${id}`, origin: "catalog", interventions: [], proposal_patch: {}, criteria: {}, axes: {}, recommendation: null, ...over });
const evalr = (over: Partial<OptionsEvaluation> = {}): OptionsEvaluation => ({
  case_id: "c", demand_id: "d", reference_date: "2026-01-01", seed: 0, buffer_m: 100, buffer_status: "supuesto", queue_share: 0.25,
  baseline: cand("base"), candidates: [cand("a"), cand("b"), cand("c")], front: ["a", "b"], dominated: { c: ["a"] },
  axes_used: [], axes_dropped: {}, discarded: [], complements: [], ranking: null, weights: null, weights_status: "", truncated: false, sources: [], notes: [], ...over,
});

describe("orderOptions", () => {
  it("frente primero en orden del servidor y dominadas con su dominante", () => {
    const o = orderOptions(evalr());
    expect(o.front.map((c) => c.id)).toEqual(["a", "b"]);
    expect(o.dominated.map((d) => [d.option.id, d.by.map((b) => b.id)])).toEqual([["c", ["a"]]]);
  });
  it("con ranking reordena el frente (solo orden)", () => {
    expect(orderOptions(evalr({ ranking: ["b", "a", "c"] })).front.map((c) => c.id)).toEqual(["b", "a"]);
  });
});

describe("criterionView", () => {
  it("capex nulo es «sin comparables», nunca 0", () => {
    const v = criterionView(crit("capex", { value: null, status: "supuesto" }));
    expect(v).toMatchObject({ kind: "none", reason: "sin comparables" });
    expect(JSON.stringify(v)).not.toMatch(/"value":"0/);
  });
  it("otros criterios nulos: dato no disponible", () => {
    expect(criterionView(crit("hospital_access", { value: null }))).toMatchObject({ kind: "none", reason: "dato no disponible" });
  });
  it("capex 0 supuesto de reprogramación conserva insignia supuesto y nota", () => {
    const note = "Reprogramar no requiere obra; sin licitaciones comparables";
    const v = criterionView(crit("capex", { value: 0, unit: "UF", status: "supuesto", range: { low: 0, mid: 0, high: 0 }, notes: [note], detail: { no_works_assumed: true } }));
    expect(v).toMatchObject({ kind: "value", status: "supuesto", value: "0 UF", range: null, noWorks: true, notes: [note] });
  });
  it("capex con obra no marca noWorks", () => {
    expect(criterionView(crit("capex", { value: 10, unit: "UF", notes: ["x"] }))).toMatchObject({ noWorks: false, notes: [] });
  });
  it("capex 0 real (sin intervención) sigue siendo valor", () => {
    expect(criterionView(crit("capex", { value: 0, unit: "UF" }))).toMatchObject({ kind: "value", value: "0 UF" });
  });
  it("valor con unidad y rango", () => {
    const v = criterionView(crit("capex", { value: 10, unit: "UF", range: { low: 5, mid: 10, high: 20 } }));
    expect(v).toMatchObject({ kind: "value", value: "10 UF", range: "5 – 20 UF" });
  });
  it("riesgo regulatorio: conteos, nunca índice", () => {
    const v = criterionView(crit("social_regulatory_risk", { value: null, detail: { counts_by_kind: { reclamacion: { events: 1, declared_count: 4 }, recurso: { events: 3, declared_count: 0 } } } }));
    expect(v).toMatchObject({ kind: "counts", total: 4 });
    expect(riskCounts(crit("x", { detail: { counts_by_kind: { a: { events: 1 }, b: { events: 2 } } } })).map((r) => r.kind)).toEqual(["b", "a"]);
  });
});

describe("riskCases", () => {
  it("solo enlaces http(s), sin repetir", () => {
    const c = crit("social_regulatory_risk", { detail: { cases: [{ id: "1", name: "Caso", comuna: "X", distance_m: 120, events: [{ description: "e", url: "https://a.cl" }, { description: "f", url: "javascript:x" }], reported_effects: [{ description: "g", url: "https://a.cl" }] }] } });
    expect(riskCases(c)).toEqual([{ id: "1", name: "Caso", comuna: "X", distanceM: 120, links: [{ label: "e", url: "https://a.cl" }] }]);
  });
});

describe("mobilityView", () => {
  it("viajes y traslado de fila", () => {
    const m = mobilityView(crit("mobility", { detail: { requested_trips: 100, completed_trips: 90, pending_trips: 10, queue_transfer: true, spillover_alerts: [{ link_name: "Calle", reason: "derrame" }] } }));
    expect(m).toMatchObject({ requested: 100, completed: 90, pending: 10, consistent: true, transfer: true, alerts: [{ link: "Calle", reason: "derrame" }] });
  });
  it("detecta viajes que no cuadran y sin detalle devuelve null", () => {
    expect(mobilityView(crit("mobility", { detail: { requested_trips: 100, completed_trips: 50, pending_trips: 10 } }))?.consistent).toBe(false);
    expect(mobilityView(crit("mobility"))).toBeNull();
  });
});

describe("parseWeights", () => {
  it("vacío = sin pesos; valores válidos pasan; negativos fallan", () => {
    expect(parseWeights({})).toEqual({ weights: null, errors: {} });
    expect(parseWeights({ mobility: "2", capex: "1,5", hospital_access: "" }).weights).toEqual({ mobility: 2, capex: 1.5 });
    expect(parseWeights({ capex: "-1" }).errors.capex).toBeTruthy();
    expect(parseWeights({ capex: "0" }).errors.mobility).toBeTruthy();
  });
});

describe("otros", () => {
  it("axes_dropped ordenado e intervenciones legibles", () => {
    expect(droppedAxes(evalr({ axes_dropped: { z: "r2", a: "r1" } })).map((d) => d.key)).toEqual(["a", "z"]);
    expect(interventionLabels(cand("a", { interventions: [{ type: "bus_lane", description: "", quantity: 2 }] }))).toEqual(["bus lane (×2)"]);
  });
});
