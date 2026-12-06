import { describe, expect, it } from "vitest";

const files = import.meta.glob("./{domain,application}/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const importsOf = (src: string) => [...src.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
const inLayer = (layer: string) => Object.entries(files).filter(([p]) => p.startsWith(`./${layer}/`) && !/\.test\.tsx?$/.test(p));

describe("arquitectura frontend (Regla de Dependencia)", () => {
  it("encuentra archivos de domain y application", () => {
    expect(inLayer("domain").length).toBeGreaterThan(0);
    expect(inLayer("application").length).toBeGreaterThan(0);
  });
  it("domain y application no importan infrastructure ni presentation", () => {
    const bad = [...inLayer("domain"), ...inLayer("application")].flatMap(([p, src]) =>
      importsOf(src).filter((i) => /(^|\/)(infrastructure|presentation)(\/|$)/.test(i)).map((i) => `${p} -> ${i}`));
    expect(bad).toEqual([]);
  });
  it("domain no importa application", () => {
    const bad = inLayer("domain").flatMap(([p, src]) =>
      importsOf(src).filter((i) => /(^|\/)application(\/|$)/.test(i)).map((i) => `${p} -> ${i}`));
    expect(bad).toEqual([]);
  });
  // Decisión: application SÍ puede importar react (hooks de estado como useAppState/useSuggestions y ApiContext);
  // la lógica con reglas de negocio vive en funciones puras testeables y los hooks solo las orquestan.
  it("domain no importa react", () => {
    const bad = inLayer("domain").flatMap(([p, src]) => importsOf(src).filter((i) => /^react(-dom)?(\/|$)/.test(i)).map((i) => `${p} -> ${i}`));
    expect(bad).toEqual([]);
  });
});
