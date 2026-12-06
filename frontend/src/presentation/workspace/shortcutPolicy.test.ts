import { describe, expect, it } from "vitest";
import { shortcutFor, type KeyContext } from "./shortcutPolicy";
import { nextTabIndex } from "./tabKeys";

const ctx = (o: Partial<KeyContext> = {}): KeyContext => ({ key: "f", ctrl: false, meta: false, alt: false, repeat: false, defaultPrevented: false, tag: "DIV", editable: false, inDialog: false, enabled: true, dialogOpen: false, ...o });

describe("shortcutFor", () => {
  it("atajos básicos", () => {
    expect(shortcutFor(ctx())).toBe("toggle-focus");
    expect(shortcutFor(ctx({ key: "[" }))).toBe("toggle-left");
    expect(shortcutFor(ctx({ key: "]" }))).toBe("toggle-right");
  });
  it("desactivados por foco en campo, diálogo, asistente o ajuste", () => {
    expect(shortcutFor(ctx({ tag: "INPUT" }))).toBeNull();
    expect(shortcutFor(ctx({ tag: "textarea" }))).toBeNull();
    expect(shortcutFor(ctx({ editable: true }))).toBeNull();
    expect(shortcutFor(ctx({ inDialog: true }))).toBeNull();
    expect(shortcutFor(ctx({ dialogOpen: true }))).toBeNull();
    expect(shortcutFor(ctx({ enabled: false }))).toBeNull();
    expect(shortcutFor(ctx({ ctrl: true }))).toBeNull();
  });
});

describe("nextTabIndex", () => {
  it("flechas con vuelta, Home y End", () => {
    expect(nextTabIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextTabIndex("Home", 2, 3)).toBe(0);
    expect(nextTabIndex("End", 0, 3)).toBe(2);
    expect(nextTabIndex("x", 0, 3)).toBeNull();
  });
});
