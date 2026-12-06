import { describe, expect, it } from "vitest";
import { linkLabel, tramos } from "./linkName";

describe("linkLabel", () => {
  it("traduce el tipo OSM", () => { expect(linkLabel("Vía sin nombre (residential)")).toBe("Vía sin nombre (residencial)"); });
  it("tipo desconocido: sin jerga", () => { expect(linkLabel("Vía sin nombre (foo_bar)")).toBe("Vía sin nombre"); });
  it("nombres reales intactos", () => { expect(linkLabel("Av. Andrés Bello")).toBe("Av. Andrés Bello"); });
});
describe("tramos", () => { it("plural", () => { expect(tramos(1)).toBe("1 tramo"); expect(tramos(0)).toBe("0 tramos"); expect(tramos(4)).toBe("4 tramos"); }); });
