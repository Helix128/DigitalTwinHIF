import { describe, expect, it } from "vitest";

const files = import.meta.glob("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const copyFile = import.meta.glob("../copy/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

// Excluidos: asistente de proyecto nuevo (NewProjectDialog, AreaPanel: dirección de ejemplo) y Workspace.tsx (cambios locales del usuario). El panel de intervención no debe nombrar casos:
const CASE_NAMES = /Tajamar|Tobalaba|Andr[eé]s Bello|Holanda|Hospital Metropolitano|Costanera|Cortijo|Patagonica/i;

describe("sin nombres de casos fijos en el panel", () => {
  it("presentation/workspace y copy no contienen nombres de casos", () => {
    const bad = Object.entries({ ...files, ...copyFile })
      .filter(([p]) => !/\.test\.tsx?$/.test(p) && !/NewProjectDialog|AreaPanel|Workspace\.tsx$/.test(p))
      .filter(([, src]) => CASE_NAMES.test(src)).map(([p]) => p);
    expect(bad).toEqual([]);
  });
});
