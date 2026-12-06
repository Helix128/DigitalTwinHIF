import { describe, expect, it } from "vitest";
import { occupancyNoteLabel } from "./labels";

describe("occupancyNoteLabel", () => {
  it("traduce claves de modo y usa coma decimal", () => {
    expect(occupancyNoteLabel("Ocupación supuesta por modo (ej. auto 1.3, bus_red 32.0).")).toBe("Ocupación supuesta por modo (ej. auto 1,3, bus RED 32).");
  });
  it("no toca palabras comunes seguidas de número", () => {
    expect(occupancyNoteLabel("Censo de 2024 en 3 comunas")).toBe("Censo de 2024 en 3 comunas");
  });
});
