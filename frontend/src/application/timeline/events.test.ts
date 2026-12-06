import { describe, expect, it } from "vitest";
import { assignLanes, deriveEvents, pointAt, shiftDating, NOT_DATED_NOTE } from "./events";
import { alertT, mkComparison, network, pt } from "./fixtures.test-util";

const base = [pt(0, { A: 0, T: 0 }), pt(5, { A: 20, T: 0 }), pt(1795, { A: 22, T: 1 }, [], 50)];
const prop = [pt(0, { A: 0, T: 0 }), pt(5, { A: 3, T: 30 }), pt(10, { A: 3, T: 41 }, ["T"]), pt(1795, { A: 3, T: 5 }, [], 60)];

describe("deriveEvents", () => {
  const ev = deriveEvents(mkComparison(base, prop, [alertT]), network);
  it("primera cola es la primera muestra con cola > 0, no un 50 % rotulado como otra cosa", () => {
    expect(ev.find((e) => e.id === "primera-cola-Base")?.t).toBe(5);
    expect(ev.find((e) => e.id === "cola-50-Base")?.label).toContain("≥50 %");
  });
  it("primer derrame solo desde spillback_links; Base sin derrame no genera hito", () => {
    expect(ev.find((e) => e.id === "derrame-Propuesta")?.t).toBe(10);
    expect(ev.find((e) => e.id === "derrame-Base")).toBeUndefined();
  });
  it("traslado fechado: tramo con derrame en Propuesta y no en Base", () => {
    expect(ev.find((e) => e.kind === "traslado")?.t).toBe(10);
  });
  it("distingue última muestra y resultado final del horizonte", () => {
    const c = ev.find((e) => e.id === "cierre")!;
    expect(c.title).toBe("Última muestra (t=1795 s)");
    expect(c.detail).toContain("Resultado final del horizonte (1800 s)");
  });
  it("ordenado por tiempo", () => { expect(ev.map((e) => e.t)).toEqual([...ev.map((e) => e.t)].sort((a, b) => a - b)); });
});

describe("deriveEvents con comparación no válida", () => {
  const ev = deriveEvents(mkComparison(base, prop, [alertT]), network, false);
  it("omite traslado y brecha; conserva hitos por corrida y cierre", () => {
    expect(ev.some((e) => e.kind === "traslado" || e.kind === "brecha")).toBe(false);
    expect(ev.some((e) => e.id === "primera-cola-Base")).toBe(true);
    expect(ev.some((e) => e.id === "derrame-Propuesta")).toBe(true);
    expect(ev.some((e) => e.kind === "cierre")).toBe(true);
  });
  it("con comparación válida (por defecto) sí los emite", () => {
    const ok = deriveEvents(mkComparison(base, prop, [alertT]), network);
    expect(ok.some((e) => e.kind === "traslado")).toBe(true);
    expect(ok.some((e) => e.kind === "brecha")).toBe(true);
  });
});

describe("shiftDating", () => {
  it("no fechable si hay alerta de traslado pero ninguna muestra con derrame", () => {
    const c = mkComparison(base, prop.map((p) => ({ ...p, spillback_links: [] })), [alertT]);
    expect(shiftDating(c)).toEqual({ kind: "no-fechable", note: NOT_DATED_NOTE });
    expect(deriveEvents(c, network).some((e) => e.kind === "traslado")).toBe(false);
  });
  it("sin traslado si no hay alertas ni derrames", () => {
    expect(shiftDating(mkComparison(base, base)).kind).toBe("sin-traslado");
  });
  it("derrame también en Base no es traslado", () => {
    const b = [pt(0, {}), pt(10, { T: 41 }, ["T"])];
    expect(shiftDating(mkComparison(b, prop)).kind).toBe("sin-traslado");
  });
});

describe("pointAt / assignLanes", () => {
  it("devuelve la muestra vigente", () => {
    expect(pointAt(base, 4)?.time_s).toBe(0);
    expect(pointAt(base, 1795)?.time_s).toBe(1795);
  });
  it("lanes: hitos cercanos en carriles distintos y resultado independiente del reloj", () => {
    const l = assignLanes([{ t: 0 }, { t: 5 }, { t: 900 }], 1795);
    expect(l.map((x) => x.lane)).toEqual([0, 1, 0]);
  });
});
