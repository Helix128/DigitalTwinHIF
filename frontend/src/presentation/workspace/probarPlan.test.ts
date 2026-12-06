import { describe, expect, it } from "vitest";
import { planProbar, type ProbarState } from "./probarPlan";

const base: ProbarState = { caseReady: true, hasText: false, hasDraft: false, confirmed: false, hasResult: false, refining: false, refineText: "" };

describe("planProbar", () => {
  it("estado inicial: simular la propuesta del estudio; contexto en «Más acciones»", () => {
    expect(planProbar(base)).toEqual({ primary: "simDefault", primaryDisabled: false, more: ["demo"] });
  });
  it("con resultado ofrece refinar con IA", () => {
    expect(planProbar({ ...base, hasResult: true }).more).toEqual(["demo", "refineOpen"]);
  });
  it("con texto escrito, el primario es redactar el borrador", () => {
    expect(planProbar({ ...base, hasText: true })).toMatchObject({ primary: "draft", more: ["simDefault", "demo"] });
  });
  it("con borrador, simular exige confirmación humana", () => {
    expect(planProbar({ ...base, hasDraft: true })).toMatchObject({ primary: "simDraft", primaryDisabled: true });
    expect(planProbar({ ...base, hasDraft: true, confirmed: true }).primaryDisabled).toBe(false);
  });
  it("refinando: el primario es redactar el ajuste y exige texto", () => {
    expect(planProbar({ ...base, hasResult: true, refining: true })).toMatchObject({ primary: "refine", primaryDisabled: true });
    expect(planProbar({ ...base, hasResult: true, refining: true, refineText: "x" }).primaryDisabled).toBe(false);
  });
  it("sin caso cargado nada es accionable", () => {
    expect(planProbar({ ...base, caseReady: false }).primaryDisabled).toBe(true);
  });
  it("siempre exactamente un primario", () => {
    for (const s of [base, { ...base, hasText: true }, { ...base, hasDraft: true }, { ...base, refining: true }]) expect(typeof planProbar(s).primary).toBe("string");
  });
});
