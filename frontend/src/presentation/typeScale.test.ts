import { describe, expect, it } from "vitest";

const files = import.meta.glob("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/**
 * Excepciones (manual de marca, «Escala tipográfica de interfaz»): solo landing/, propiedad de otra
 * línea; sus títulos display quedan fuera de la escala de interfaz.
 */
const EXCEPT = [/^\.\/landing\//];

describe("escala tipográfica", () => {
  it("solo usa los roles text-title/body/meta/micro, sin text-xs/sm/base/lg/xl/2xs ni text-[…]", () => {
    const bad = Object.entries(files)
      .filter(([p]) => !/\.test\.tsx?$/.test(p) && !EXCEPT.some((r) => r.test(p)))
      .flatMap(([p, src]) => (src.match(/(?<![\w-])text-(?:xs|sm|base|lg|xl|2xs|\[[^\]]*\])(?![\w-])/g) ?? []).map((m) => `${p}: ${m}`));
    expect(bad).toEqual([]);
  });
});
