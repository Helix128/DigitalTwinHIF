import { describe, expect, it } from "vitest";
import { planBar, type BarAction } from "./actionPlan";
import { buttonClass } from "./Button";
import { fieldIds } from "./fieldIds";

const a = (key: string): BarAction => ({ key, label: key, onClick: () => {} });

describe("planBar", () => {
  it("sin secundarias no pinta nada", () => expect(planBar([])).toEqual({ inline: null, menu: [] }));
  it("una secundaria va en línea", () => expect(planBar([a("x")]).inline?.key).toBe("x"));
  it("dos o más van al menú «Más acciones»", () => {
    const r = planBar([a("x"), a("y")]);
    expect(r.inline).toBeNull();
    expect(r.menu.map((m) => m.key)).toEqual(["x", "y"]);
  });
});

describe("buttonClass", () => {
  it("usa la escala de marca y las variantes", () => {
    expect(buttonClass("primary", "md")).toBe("btn btn-primary text-body");
    expect(buttonClass("ghost", "sm", "w-full")).toBe("btn btn-ghost btn-sm text-body w-full");
  });
});

describe("fieldIds", () => {
  it("enlaza ayuda y error solo si existen, con el error primero", () => {
    expect(fieldIds("f", true, true).describedBy).toBe("f-error f-hint");
    expect(fieldIds("f", true, false).describedBy).toBe("f-hint");
    expect(fieldIds("f", false, false).describedBy).toBeUndefined();
  });
});
