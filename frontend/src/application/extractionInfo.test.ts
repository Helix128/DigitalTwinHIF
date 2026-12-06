import { describe, expect, it } from "vitest";
import { choiceFromExtraction, originLabel, type ExtractionInfo } from "./extractionInfo";

const info = (p: Partial<ExtractionInfo> = {}): ExtractionInfo => ({ tipo_detectado: "Aeropuerto", perfil_id: "aeropuerto", perfil: "Aeropuerto", base_tipo: "barrio", origen: "ia", reglas: [], estado: "supuesto", ...p });

describe("choiceFromExtraction", () => {
  it("conserva un tipo fuera del catálogo como texto libre", () => {
    expect(choiceFromExtraction(info({ tipo_detectado: "Helipuerto" }), null)).toEqual({ key: "libre", label: "Helipuerto", base: "barrio", catalogId: null });
  });
  it("prefiere la coincidencia del catálogo", () => {
    const m = { key: "aeropuerto", label: "Aeropuerto", base: "barrio" as const, catalogId: "aeropuerto" };
    expect(choiceFromExtraction(info(), m)).toBe(m);
  });
  it("sin info devuelve la coincidencia local o null", () => {
    expect(choiceFromExtraction(null, null)).toBeNull();
  });
  it("describe el origen", () => { expect(originLabel("heuristica")).toContain("palabras clave"); });
});
