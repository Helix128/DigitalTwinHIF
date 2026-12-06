import { describe, expect, it } from "vitest";
import { badgeClass, cardClass } from "./surfaceClasses";

describe("Card/Badge", () => {
  it("usan radios de marca y ningún radio o hex ad hoc", () => {
    const all = [cardClass("default", "md"), cardClass("sunken", "none", "x"), badgeClass("warning")].join(" ");
    expect(cardClass()).toContain("rounded-panel");
    expect(badgeClass()).toContain("rounded-control");
    expect(all).not.toMatch(/rounded-\[|#[0-9a-f]{3,8}/i);
  });
  it("compone className extra sin espacios sobrantes", () => {
    expect(cardClass("elevated", "none", "mt-2")).toBe("rounded-panel border border-line bg-surface-elevated mt-2");
  });
});
