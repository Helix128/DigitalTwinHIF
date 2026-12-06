import { describe, expect, it } from "vitest";
import type { AssumptionOverride, AssumptionSpec, CaseDetail } from "../domain/types";
import { buildAdjustModel, deriveAssumptionsFromDetail, dirtyCount, focusForLink, focusForParam, hasSignalPlans, overrideChips, parseDrafts, planSentences, shortParamLabel } from "./adjustModel";

const link = (id: string, name: string, over: object = {}) => ({ id, name, lanes: 2, saturation_flow_vph: 3600, free_flow_speed_kmh: 50, is_transversal: false, is_external_entry: false, ...over });
const caso = (plans: unknown[] = [{ id: "pl1", intersection_id: "i1", offset_s: 0, cycle_s: 90, phases: [{ id: "f1", name: "Verde norte", green_s: 40 }, { id: "f2", name: "Verde este", green_s: 30 }] }]): CaseDetail => ({
  id: "c", base_plans: plans,
  network: { intersections: [{ id: "i1", name: "Calle Norte con Calle Este" }], links: [link("a", "Calle Norte (entrada)"), link("b", "Calle Este (transversal)", { is_transversal: true })] },
}) as unknown as CaseDetail;
const spec = (parametro: string, valor_actual = 1, over: Partial<AssumptionSpec> = {}): AssumptionSpec => ({ parametro, valor_actual, unidad: "s", limites: [0, 100], descripcion: "", entero: true, ...over });

describe("buildAdjustModel", () => {
  it("agrupa por elemento vial y omite grupos sin parámetros", () => {
    const m = buildAdjustModel(deriveAssumptionsFromDetail(caso()), caso());
    expect(m.groups.map((g) => g.group)).toEqual(["intersections", "links"]);
    const inter = m.groups[0].elements;
    expect(inter).toHaveLength(1);
    expect(inter[0].name).toBe("Calle Norte con Calle Este");
    expect(inter[0].specs.map((s) => s.parametro)).toEqual(["signal_plans.pl1.phases.f1.green_s", "signal_plans.pl1.phases.f2.green_s", "signal_plans.pl1.offset_s"]);
    expect(m.groups[1].elements.map((e) => e.linkId)).toEqual(["a", "b"]);
  });
  it("incluye demanda por acceso y ocupación cuando el catálogo la expone", () => {
    const s = [spec("demand.d1.flows[a:auto]", 900), spec("demand.d1.flows[a:bus]", 30), spec("occupancy.auto", 1.4, { entero: false })];
    const m = buildAdjustModel(s, caso());
    const dem = m.groups.find((g) => g.group === "demand")!;
    expect(dem.elements.map((e) => e.name)).toEqual(["Entrada por Calle Norte (entrada)", "Personas por vehículo"]);
    expect(dem.elements[0].specs).toHaveLength(2);
  });
  it("el peso por vehículo es un parámetro simulado de demanda, no «no modelado»", () => {
    const m = buildAdjustModel([spec("pce.bus", 2, { entero: false })], caso());
    expect(m.readOnly).toHaveLength(0);
    expect(m.groups.find((g) => g.group === "demand")!.elements[0].name).toBe("Peso de cada vehículo");
    expect(shortParamLabel(spec("pce.bus", 2), caso())).toBe("Peso de un bus (en autos)");
  });
  it("el tiempo perdido al partir se edita junto a los verdes de su cruce", () => {
    const m = buildAdjustModel([spec("signal_plans.pl1.phases.f1.lost_time_s", 0, { limites: [0, 6] })], caso());
    expect(m.readOnly).toHaveLength(0);
    expect(m.groups[0].group).toBe("intersections");
    expect(shortParamLabel(spec("signal_plans.pl1.phases.f1.lost_time_s"), caso())).toBe("Tiempo perdido al partir · Verde norte");
  });
  it("la pérdida de capacidad por ventana se edita en «Calles y pistas»", () => {
    const m = buildAdjustModel([spec("links.a.window_loss_pct", 0, { entero: false, unidad: "%" }), spec("links.a.window_start_s", 0), spec("links.a.window_end_s", 0)], caso());
    expect(m.readOnly).toHaveLength(0);
    expect(m.groups[0].group).toBe("links");
    expect(m.groups[0].elements[0].specs).toHaveLength(3);
    expect(shortParamLabel(spec("links.a.window_loss_pct"), caso())).toBe("Pérdida de capacidad en la ventana");
  });
  it("escalonar salidas se edita junto al flujo del mismo acceso", () => {
    const m = buildAdjustModel([spec("demand.d1.flows[a]", 900), spec("demand.d1.stagger_min[a]", 0, { unidad: "min" })], caso());
    expect(m.readOnly).toHaveLength(0);
    const dem = m.groups.find((g) => g.group === "demand")!;
    expect(dem.elements).toHaveLength(1);
    expect(dem.elements[0].specs.map((s) => s.parametro)).toEqual(["demand.d1.flows[a]", "demand.d1.stagger_min[a]"]);
    expect(shortParamLabel(spec("demand.d1.stagger_min[a]"), caso())).toBe("Dispersión de las salidas");
  });
  it("lo que el modelo no simula queda solo como lectura, nunca editable", () => {
    const m = buildAdjustModel([spec("paraderos.pc207.frecuencia"), spec("links.a.lanes", 2)], caso());
    expect(m.readOnly.map((s) => s.parametro)).toEqual(["paraderos.pc207.frecuencia"]);
    expect(m.groups.flatMap((g) => g.elements.flatMap((e) => e.specs)).some((s) => s.parametro.startsWith("paraderos"))).toBe(false);
  });
  it("caso sin planes: sin grupo de intersecciones", () => {
    const d = caso([]);
    expect(hasSignalPlans(d)).toBe(false);
    expect(buildAdjustModel(deriveAssumptionsFromDetail(d), d).groups.map((g) => g.group)).toEqual(["links"]);
  });
});

describe("hasSignalPlans", () => {
  it("exige al menos un plan con fases", () => {
    expect(hasSignalPlans(caso())).toBe(true);
    expect(hasSignalPlans(caso([{ id: "x", phases: [] }]))).toBe(false);
    expect(hasSignalPlans(null)).toBe(false);
  });
});

describe("selección coordinada", () => {
  const m = buildAdjustModel(deriveAssumptionsFromDetail(caso()), caso());
  it("un tramo del mapa enfoca su editor en Calles y pistas", () => {
    expect(focusForLink(m, "b")).toEqual({ group: "links", key: "b" });
  });
  it("sin tramo o tramo desconocido no enfoca nada", () => {
    expect(focusForLink(m, null)).toBeNull();
    expect(focusForLink(m, "zzz")).toBeNull();
  });
  it("encuentra el elemento de un parámetro ajustado", () => {
    expect(focusForParam(m, "signal_plans.pl1.offset_s")).toEqual({ group: "intersections", key: "i1" });
    expect(focusForParam(m, "nada")).toBeNull();
  });
});

describe("parseDrafts / dirtyCount", () => {
  const specs = [spec("links.a.lanes", 2, { limites: [1, 6], unidad: "pistas" }), spec("links.a.free_flow_speed_kmh", 50, { limites: [10, 80], unidad: "km/h", entero: false })];
  it("acepta valores válidos distintos del actual y redondea enteros", () => {
    const r = parseDrafts(specs, { "links.a.lanes": "3.4", "links.a.free_flow_speed_kmh": "50" });
    expect(r.valid.map((c) => [c.spec.parametro, c.value])).toEqual([["links.a.lanes", 3]]);
    expect(r.errors).toEqual({});
  });
  it("error por parámetro: fuera de rango o no numérico; vacío no cuenta", () => {
    const r = parseDrafts(specs, { "links.a.lanes": "9", "links.a.free_flow_speed_kmh": "abc" });
    expect(r.valid).toEqual([]);
    expect(r.errors["links.a.lanes"]).toMatch(/entre 1 y 6 pistas/);
    expect(r.errors["links.a.free_flow_speed_kmh"]).toMatch(/número válido/);
    expect(parseDrafts(specs, { "links.a.lanes": " " })).toEqual({ valid: [], errors: {} });
  });
  it("cuenta cambios pendientes por elemento", () => {
    const el = { key: "a", group: "links" as const, name: "A", specs };
    expect(dirtyCount(el, { "links.a.lanes": "3" })).toBe(1);
    expect(dirtyCount(el, { "links.a.lanes": "2" })).toBe(0);
  });
});

describe("etiquetas", () => {
  it("etiqueta corta dentro del editor del elemento", () => {
    const d = caso();
    expect(shortParamLabel(spec("signal_plans.pl1.phases.f1.green_s"), d)).toBe("Verde · Verde norte");
    expect(shortParamLabel(spec("signal_plans.pl1.offset_s"), d)).toBe("Desfase");
    expect(shortParamLabel(spec("links.a.lanes"), d)).toBe("Pistas");
    expect(shortParamLabel(spec("demand.d1.flows[a:bus]"), d)).toBe("Buses por hora");
  });
  it("chips de supuestos ajustados con nombre, valor y procedencia", () => {
    const o: AssumptionOverride = { parametro: "links.a.lanes", valor: 3, unidad: "pistas", status: "supuesto", razonamiento: "", citas: [], confianza: "alta", source: "manual" };
    expect(overrideChips([o], caso())).toEqual([{ parametro: "links.a.lanes", label: "Pistas en Calle Norte (entrada)", value: "3", unit: "pistas", status: "supuesto", manual: true }]);
  });
});

describe("planSentences", () => {
  it("solo cambios reales respecto del plan base", () => {
    const d = caso([{ id: "pl1", intersection_id: "i1", offset_s: 0, phases: [{ id: "f1", name: "Verde norte", green_s: 40 }, { id: "f2", name: "Verde este", green_s: 30 }] }]);
    const r = { best_proposal: { signal_overrides: [{ intersection_id: "i1", phase_id: "f1", green_s: 48 }, { intersection_id: "i1", phase_id: "f2", green_s: 30 }], offset_overrides: { i1: 5 } } } as never;
    expect(planSentences(d, r)).toEqual(["Verde norte: 40 → 48 s", "Desfase en Calle Norte con Calle Este: 0 → 5 s"]);
  });
});
