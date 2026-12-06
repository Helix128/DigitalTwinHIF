import { describe, expect, it, vi } from "vitest";
import { shouldAnimateTransition, withViewTransition } from "./viewTransition";

describe("viewTransition", () => {
  it("anima solo con soporte y sin movimiento reducido", () => {
    expect(shouldAnimateTransition({ supported: true, reducedMotion: false })).toBe(true);
    expect(shouldAnimateTransition({ supported: true, reducedMotion: true })).toBe(false);
    expect(shouldAnimateTransition({ supported: false, reducedMotion: false })).toBe(false);
    expect(shouldAnimateTransition({ supported: false, reducedMotion: true })).toBe(false);
  });
  it("sin soporte aplica el cambio directo", () => {
    const apply = vi.fn();
    withViewTransition(apply, (f) => f(), "x", {});
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
