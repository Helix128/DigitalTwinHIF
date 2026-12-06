import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DecisionBriefCard, type DecisionBriefView } from "./DecisionBriefCard";

const base: DecisionBriefView = {
  titular: "Conviene la opción B", resumen: "Texto IA.", opcion_id: "b", compromisos: ["Ganas fluidez"], que_falta: ["Aforo real"],
  que_hacer: "Simular de nuevo.", advertencias: ["Cifra estimada"], source: "mistral", nombresPorId: { b: "Opción B" },
};
const html = (o: Partial<DecisionBriefView> = {}) => renderToStaticMarkup(<DecisionBriefCard brief={{ ...base, ...o }} />);

describe("DecisionBriefCard", () => {
  it("muestra secciones y opción sugerida con nombre", () => {
    const h = html();
    for (const s of ["Qué ganas y qué pierdes", "Qué falta saber", "Qué hacer", "Opción sugerida:", "Opción B"]) expect(h).toContain(s);
    expect(h).not.toContain("Resumen automático");
  });
  it("sin ganadora no inventa opción", () => {
    const h = html({ opcion_id: null });
    expect(h).toContain("Sin ganadora única");
    expect(h).not.toContain("Opción sugerida");
  });
  it("plantilla rotulada; advertencias separadas del texto IA", () => {
    const h = html({ source: "plantilla" });
    expect(h).toContain("Resumen automático (sin IA)");
    const aside = h.slice(h.indexOf("<aside"));
    expect(aside).toContain("Del sistema, no de la IA");
    expect(aside).toContain("Cifra estimada");
    expect(h.slice(0, h.indexOf("<aside"))).not.toContain("Cifra estimada");
  });
  it("sin advertencias no hay bloque del sistema y nunca dice aprobada", () => {
    const h = html({ advertencias: [] });
    expect(h).not.toContain("Del sistema");
    expect(h.toLowerCase()).not.toContain("aprobada");
  });
});
