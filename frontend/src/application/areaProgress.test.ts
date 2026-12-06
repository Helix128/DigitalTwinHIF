import { describe, expect, it } from "vitest";
import { areaWaitText, elapsedLabel } from "./areaProgress";

describe("areaProgress", () => {
  it("formatea tiempo transcurrido", () => {
    expect(elapsedLabel(0)).toBe("0 s");
    expect(elapsedLabel(25.9)).toBe("25 s");
    expect(elapsedLabel(60)).toBe("1 min");
    expect(elapsedLabel(95)).toBe("1 min 35 s");
    expect(elapsedLabel(Number.NaN)).toBe("0 s");
  });
  it("no inventa duración ni etapa", () => {
    expect(areaWaitText(2)).not.toMatch(/\d/);
    expect(areaWaitText(25)).toContain("Lleva 25 s");
    expect(areaWaitText(25)).not.toMatch(/suele|entre \d/);
  });
});
