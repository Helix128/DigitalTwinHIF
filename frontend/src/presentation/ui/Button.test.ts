import { describe, expect, it } from "vitest";
import { busyProps } from "./Button";

describe("busyProps", () => {
  it("ocupado: aria-busy y aria-disabled, sin disabled real (conserva el foco)", () => {
    expect(busyProps(true)).toEqual({ "aria-busy": true, "aria-disabled": true });
  });
  it("libre: sin atributos", () => { expect(busyProps(false)).toEqual({}); });
});
