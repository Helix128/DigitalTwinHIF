import { describe, expect, it } from "vitest";
import type { AssumptionSpec, VariableItem } from "../domain/types";
import { activeIds, hasLever, sameSet, splitItems, toggle, visibleSpecs } from "./variablesModel";

const spec = (parametro: string, variable_id: string | null): AssumptionSpec => ({ parametro, valor_actual: 1, unidad: "s", limites: [0, 9], descripcion: "", variable_id });
const item = (id: string, role: VariableItem["role"], active: boolean, applicable = true, level: VariableItem["level"] = "A"): VariableItem =>
  ({ id, label: id, role, mechanism: "M1", unit: "s", level, note: "", applicable, active, reason: "" });

describe("variablesModel", () => {
  const specs = [spec("a", "v.a"), spec("b", "v.b"), spec("c", null)];
  it("sin selección muestra todo (comportamiento previo)", () => {
    expect(visibleSpecs(specs, null, new Set())).toEqual(specs);
  });
  it("oculta variables apagadas pero conserva las sin registrar y las ya ajustadas", () => {
    const items = [item("v.a", "palanca", true), item("v.b", "palanca", false)];
    expect(visibleSpecs(specs, items, new Set()).map((s) => s.parametro)).toEqual(["a", "c"]);
    expect(visibleSpecs(specs, items, new Set(["b"])).map((s) => s.parametro)).toEqual(["a", "b", "c"]);
  });
  it("exige una palanca activa", () => {
    const items = [item("v.a", "palanca", true), item("v.d", "calibracion", true)];
    expect(hasLever(items, ["v.d"])).toBe(false);
    expect(hasLever(items, ["v.a", "v.d"])).toBe(true);
  });
  it("activa y desactiva ids sin duplicar", () => {
    expect(toggle(["x"], "y")).toEqual(["x", "y"]);
    expect(toggle(["x", "y"], "x")).toEqual(["y"]);
    expect(sameSet(["a", "b"], ["b", "a"])).toBe(true);
    expect(activeIds([item("v.a", "palanca", true), item("v.b", "palanca", false)])).toEqual(["v.a"]);
  });
  it("separa las variables no simuladas", () => {
    const { usable, notSimulated } = splitItems([item("v.a", "palanca", true), item("env.noise", "calibracion", false, false, "B")]);
    expect(usable.map((i) => i.id)).toEqual(["v.a"]);
    expect(notSimulated.map((i) => i.id)).toEqual(["env.noise"]);
  });
});
