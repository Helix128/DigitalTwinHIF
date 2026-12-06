import { describe, expect, it } from "vitest";
import { FlowModel, NO_ALERTS } from "./model";
import { alertT, mkRun, network, pt } from "../../../application/timeline/fixtures.test-util";

const props = (m: FlowModel, t: number, alerts = NO_ALERTS) => {
  const f = m.frame(t, alerts, false);
  return Object.fromEntries(f.links.features.map((x) => [x.properties!.id, x.properties!]));
};

describe("FlowModel.frame (P0 #1)", () => {
  const run = mkRun([pt(0, { A: 0, T: 2 }, []), pt(5, { A: 0, T: 39 }, ["T"])]);
  const m = new FlowModel(network, run);
  const alerts = new Map([["T", alertT]]);

  it("t=0 con 2 veh y spillback_links=[]: libre; la alerta de horizonte va aparte", () => {
    const p = props(m, 0, alerts).T;
    expect(p.level).toBe("libre");
    expect(p.spill).toBe(false);
    expect(p.horizon).toBe(true);
    expect(p.horizonText).toContain("Alerta en el horizonte: máx. 10→38 veh");
  });
  it("derrame solo cuando la muestra lo declara", () => {
    expect(props(m, 5, alerts).T.spill).toBe(true);
    expect(props(m, 5, alerts).T.level).toBe("derrame");
  });
  it("sin alertas ni derrame no hay horizon", () => {
    expect(props(m, 0).T.horizon).toBe(false);
  });
  it("sin timeline: no hay estado instantáneo ni derrame", () => {
    const p = props(new FlowModel(network, mkRun([])), 0, alerts).T;
    expect(p.instant).toBe(false);
    expect(p.spill).toBe(false);
  });
  it("cuadros idénticos reutilizan la colección (omite setData)", () => {
    const a = m.frame(0, alerts, false), b = m.frame(0.001, alerts, false);
    expect(b.links).toBe(a.links);
    expect(m.frame(2.5, alerts, false).links).not.toBe(a.links);
  });
});
