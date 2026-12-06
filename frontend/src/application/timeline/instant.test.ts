import { describe, expect, it } from "vitest";
import { instantSummary, linkSheet, horizonAlertText } from "./instant";
import { jumpToEvent, sampleStep, sliderKeyTarget } from "./keyboard";
import { alertT, mkComparison, network, pt } from "./fixtures.test-util";

const c = mkComparison([pt(0, { A: 2, T: 0 }, [], 0), pt(5, { A: 2, T: 0 }, [], 10)], [pt(0, { A: 2, T: 0 }), pt(5, { A: 2, T: 39 }, ["T"], 12)], [alertT]);

describe("instantáneo", () => {
  it("resumen ligado al reloj", () => {
    const [b, p] = instantSummary(c, 5);
    expect([b.networkQueueVeh, b.completedSoFar, p.networkQueueVeh, p.spillbackLinks]).toEqual([2, 10, 41, 1]);
  });
  it("ficha: estado del instante separado de alerta y máximos", () => {
    const s = linkSheet(c, network.links[1], 0);
    expect(s.runs[1].state?.level).toBe("libre");
    expect(s.alert?.link_id).toBe("T");
    expect(s.runs[1].maxQueueVeh).toBe(38);
    expect(linkSheet(c, network.links[1], 5).runs[1].state?.level).toBe("derrame");
    expect(horizonAlertText(alertT)).toBe("Alerta en el horizonte: máx. 10→38 veh (Base→Propuesta)");
  });
});

describe("teclado del deslizador", () => {
  it("flechas = 1 muestra, PgUp/PgDn = 60 s, Home/End, acotado", () => {
    expect(sliderKeyTarget("ArrowRight", 10, 100, 5)).toBe(15);
    expect(sliderKeyTarget("ArrowLeft", 2, 100, 5)).toBe(0);
    expect(sliderKeyTarget("PageUp", 50, 100, 5)).toBe(100);
    expect(sliderKeyTarget("PageDown", 70, 100, 5)).toBe(10);
    expect(sliderKeyTarget("Home", 70, 100, 5)).toBe(0);
    expect(sliderKeyTarget("End", 70, 100, 5)).toBe(100);
    expect(sliderKeyTarget("a", 70, 100, 5)).toBeUndefined();
  });
  it("paso y saltos de hito", () => {
    expect(sampleStep(5, [])).toBe(5);
    expect(sampleStep(undefined, [0, 10, 20])).toBe(10);
    expect(jumpToEvent([0, 5, 10], 5, 1)).toBe(10);
    expect(jumpToEvent([0, 5, 10], 5, -1)).toBe(0);
    expect(jumpToEvent([0, 5, 10], 10, 1)).toBeUndefined();
  });
});
