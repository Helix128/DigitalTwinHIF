import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, PANEL_MAX, PANEL_MIN, MAP_MIN, RAIL, STEP, STEP_BIG, dragWidth, effectiveLayout, keyResize, limits, loadLayout, saveLayout, setWidth, toggleFocus, togglePanel, type KV } from "./panelLayout";

const mem = (): KV & { m: Map<string, string> } => { const m = new Map<string, string>(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };

describe("panelLayout", () => {
  it("F restaura la disposición previa exacta", () => {
    const l0 = togglePanel(DEFAULT_LAYOUT, "right"); // solo izquierdo abierto
    const f = toggleFocus(l0);
    expect(f.left || f.right).toBe(false);
    const back = toggleFocus(f);
    expect(back.left).toBe(true);
    expect(back.right).toBe(false);
    expect(back.prev).toBeNull();
  });
  it("restaura ambos si no había previo", () => {
    const back = toggleFocus({ ...DEFAULT_LAYOUT, left: false, right: false, prev: null });
    expect(back.left && back.right).toBe(true);
  });
  it("límites: panel 280–480 y mapa >= 560", () => {
    const r = limits("left", DEFAULT_LAYOUT, 1280); // 1280-560-368 = 352
    expect(r).toEqual({ min: PANEL_MIN, max: 352 });
    expect(limits("left", DEFAULT_LAYOUT, 2560).max).toBe(PANEL_MAX);
    expect(limits("right", { ...DEFAULT_LAYOUT, left: false }, 1280).max).toBe(PANEL_MAX === 480 ? 480 : 0);
    expect(1280 - RAIL - MAP_MIN).toBeGreaterThan(480);
  });
  it("setWidth acota", () => {
    expect(setWidth(DEFAULT_LAYOUT, "left", 9999, 1920).leftW).toBe(480);
    expect(setWidth(DEFAULT_LAYOUT, "left", 10, 1920).leftW).toBe(PANEL_MIN);
  });
  it("teclado: flechas, Shift, Home/End, Enter", () => {
    const l = DEFAULT_LAYOUT;
    expect(keyResize(l, "left", "ArrowRight", false, 1920)!.leftW).toBe(l.leftW + STEP);
    expect(keyResize(l, "left", "ArrowLeft", true, 1920)!.leftW).toBe(l.leftW - STEP_BIG < PANEL_MIN ? PANEL_MIN : l.leftW - STEP_BIG);
    expect(keyResize({ ...l, leftW: 400 }, "left", "ArrowLeft", true, 1920)!.leftW).toBe(400 - STEP_BIG);
    expect(keyResize(l, "right", "ArrowLeft", false, 1920)!.rightW).toBe(l.rightW + STEP);
    expect(keyResize(l, "left", "Home", false, 1920)!.leftW).toBe(PANEL_MIN);
    expect(keyResize(l, "left", "End", false, 1920)!.leftW).toBe(PANEL_MAX);
    expect(keyResize(l, "left", "Enter", false, 1920)!.left).toBe(false);
    expect(keyResize(l, "left", "a", false, 1920)).toBeNull();
    expect(keyResize({ ...l, left: false }, "left", "ArrowRight", false, 1920)).toBeNull();
  });
  it("arrastre", () => {
    expect(dragWidth(300, 20, "left")).toBe(320);
    expect(dragWidth(300, 20, "right")).toBe(280);
  });
  it("effectiveLayout recalcula con la ventana sin perder lo guardado", () => {
    const e = effectiveLayout({ ...DEFAULT_LAYOUT, leftW: 480, rightW: 480 }, 1280);
    expect(1280 - e.leftW - e.rightW).toBeGreaterThanOrEqual(MAP_MIN - 1);
    expect(e.leftW).toBeGreaterThanOrEqual(PANEL_MIN);
  });
  it("pliega el panel derecho si no caben ambos paneles a 280 px con mapa >= 560 px", () => {
    // 1024 - 280 - 280 = 464 < 560
    const narrow = effectiveLayout(DEFAULT_LAYOUT, 1024);
    expect(narrow.left).toBe(true);
    expect(narrow.right).toBe(false);
    expect(1024 - narrow.leftW - RAIL).toBeGreaterThanOrEqual(MAP_MIN);
    // 1120 - 280 - 280 = 560: caben ambos
    const fit = effectiveLayout(DEFAULT_LAYOUT, 1120);
    expect(fit.left && fit.right).toBe(true);
    expect(1120 - fit.leftW - fit.rightW).toBeGreaterThanOrEqual(MAP_MIN);
    // lo guardado no se muta
    expect(DEFAULT_LAYOUT.right).toBe(true);
    // ventana minúscula: tampoco queda el izquierdo
    expect(effectiveLayout(DEFAULT_LAYOUT, 800).left).toBe(false);
  });
  it("persistencia ida y vuelta y datos corruptos", () => {
    const s = mem();
    const l = { ...DEFAULT_LAYOUT, left: false, leftW: 300, prev: { left: true, right: true } };
    saveLayout(s, l);
    expect(loadLayout(s)).toEqual(l);
    s.setItem("remus.panels.v1", "{no json");
    expect(loadLayout(s)).toEqual(DEFAULT_LAYOUT);
    expect(loadLayout(null)).toEqual(DEFAULT_LAYOUT);
  });
});
