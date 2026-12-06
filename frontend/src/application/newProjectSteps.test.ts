import { describe, expect, it } from "vitest";
import { ADDRESS_REQUIRED_REASON, checkStep, type StepInput } from "./newProjectSteps";

const base: StepInput = { step: "ubicacion", docsCount: 0, hasType: false, hasPoint: true, address: "Av. X 1", zoneReady: true, hasObjective: false };

describe("checkStep", () => {
  it("ubicación sin dirección explica el motivo", () => {
    expect(checkStep({ ...base, address: "   " })).toEqual({ ok: false, reason: ADDRESS_REQUIRED_REASON });
  });
  it("ubicación sin punto, sin zona y completa", () => {
    expect(checkStep({ ...base, hasPoint: false }).ok).toBe(false);
    expect(checkStep({ ...base, zoneReady: false }).ok).toBe(false);
    expect(checkStep(base)).toEqual({ ok: true, reason: null });
  });
  it("otros pasos", () => {
    expect(checkStep({ ...base, step: "docs" }).ok).toBe(false);
    expect(checkStep({ ...base, step: "docs", docsCount: 1 }).ok).toBe(true);
    expect(checkStep({ ...base, step: "tipo" }).ok).toBe(false);
    expect(checkStep({ ...base, step: "plan", hasObjective: true }).ok).toBe(true);
    expect(checkStep({ ...base, step: "revisar" }).ok).toBe(true);
  });
});
