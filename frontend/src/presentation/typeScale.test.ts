import { describe, expect, it } from "vitest";

const files = import.meta.glob("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/**
 * Excepciones justificadas (manual de marca, «Escala tipográfica de interfaz»):
 * - map/: mapas, popups y leyendas fuera del panel lateral; migración pendiente (línea de mapas).
 * - landing/: propiedad de otra línea (pulido de la landing); sus títulos display quedan fuera de la escala de interfaz.
 * - workspace/Workspace.tsx: encabezado con cambios locales sin commitear del usuario; migrar al integrar.
 */
const EXCEPT = [/^\.\/map\//, /^\.\/landing\//, /^\.\/workspace\/Workspace\.tsx$/];

describe("escala tipográfica", () => {
  it("no usa tamaños arbitrarios text-[<número>] en presentation/ salvo excepciones", () => {
    const bad = Object.entries(files)
      .filter(([p]) => !/\.test\.tsx?$/.test(p) && !EXCEPT.some((r) => r.test(p)))
      .flatMap(([p, src]) => (src.match(/text-\[\d[^\]]*\]/g) ?? []).map((m) => `${p}: ${m}`));
    expect(bad).toEqual([]);
  });
});
