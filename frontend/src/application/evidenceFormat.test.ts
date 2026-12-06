import { describe, expect, it } from "vitest";
import { evidenceFigure, obtainedLabel } from "./evidenceFormat";

describe("obtainedLabel", () => {
  it("traduce el método y recorta la fecha", () => {
    expect(obtainedLabel("2026-05-12T10:00:00Z", "direct")).toBe("Obtenido 2026-05-12 (descarga directa)");
    expect(obtainedLabel("2026-05-12", "firecrawl")).toBe("Obtenido 2026-05-12 (lectura web)");
    expect(obtainedLabel("2026-05-12", "croma")).toBe("Obtenido 2026-05-12 (Croma)");
  });
  it("método desconocido: sin paréntesis ni «vía»", () => {
    expect(obtainedLabel("2026-05-12", "otro")).toBe("Obtenido 2026-05-12");
  });
});

describe("evidenceFigure", () => {
  it("no repite la unidad cuando el valor ya trae el monto", () => {
    expect(evidenceFigure("hasta US$35 millones estimados", "medidas / MUSD")).toEqual({ value: "hasta US$35 millones estimados", unit: "medidas" });
    expect(evidenceFigure("hasta US$35 millones", "MUSD")).toEqual({ value: "hasta US$35 millones", unit: "" });
  });
  it("sin monto en el valor, MUSD se escribe completo", () => {
    expect(evidenceFigure("35", "MUSD")).toEqual({ value: "35", unit: "millones de US$" });
  });
  it("otras unidades quedan igual", () => {
    expect(evidenceFigure("12", "paraderos")).toEqual({ value: "12", unit: "paraderos" });
  });
});
