import { describe, expect, it } from "vitest";
import { nextTabIndex } from "./tabKeys";

describe("nextTabIndex", () => {
  it("horizontal: solo Izquierda/Derecha, Home y End; circular", () => {
    expect(nextTabIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextTabIndex("Home", 2, 3)).toBe(0);
    expect(nextTabIndex("End", 0, 3)).toBe(2);
  });
  it("horizontal ignora Arriba/Abajo", () => {
    expect(nextTabIndex("ArrowDown", 0, 3)).toBeNull();
    expect(nextTabIndex("ArrowUp", 1, 3)).toBeNull();
  });
  it("vertical usa Arriba/Abajo y no Izquierda/Derecha", () => {
    expect(nextTabIndex("ArrowDown", 0, 3, "vertical")).toBe(1);
    expect(nextTabIndex("ArrowUp", 0, 3, "vertical")).toBe(2);
    expect(nextTabIndex("ArrowRight", 0, 3, "vertical")).toBeNull();
  });
  it("sin pestañas o con otra tecla no hace nada", () => {
    expect(nextTabIndex("ArrowRight", 0, 0)).toBeNull();
    expect(nextTabIndex("a", 0, 3)).toBeNull();
  });
});
