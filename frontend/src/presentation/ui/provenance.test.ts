import { describe, expect, it } from "vitest";
import { PROVENANCE_LABEL, PROVENANCE_ORDER } from "./provenance";

describe("procedencia visible", () => {
  it("define texto explícito, no vacío y único para las cuatro procedencias", () => {
    expect(PROVENANCE_ORDER).toEqual(["observado", "publicado", "estimado", "supuesto"]);
    const labels = PROVENANCE_ORDER.map((s) => PROVENANCE_LABEL[s]);
    expect(labels.every((l) => l.trim().length > 0)).toBe(true);
    expect(new Set(labels).size).toBe(4);
    expect(Object.keys(PROVENANCE_LABEL).sort()).toEqual([...PROVENANCE_ORDER].sort());
  });
});
