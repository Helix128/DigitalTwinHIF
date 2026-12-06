import { describe, expect, it } from "vitest";
import { canPersist, createKeyTracker, createOperationGuard, dispatchGuarded, shouldPersistComparisons, type OpTarget } from "./operationGuard";
import type { ComparisonResult, SimulationRunResult } from "../domain/types";

const tgt = (projectId: string | null, epoch: number, caseId = "caso1"): OpTarget => ({ caseId, projectId, epoch });
const proj = (id: string) => ({ id, editable: true, base_case_id: "caso1" });
const deferred = <T,>() => { let res!: (v: T) => void; const p = new Promise<T>((r) => { res = r; }); return { p, res }; };

describe("dispatchGuarded: dos proyectos aislados del mismo caso", () => {
  it("descarta la respuesta demorada si cambió el proyecto durante la solicitud", async () => {
    const guard = createOperationGuard();
    let current: OpTarget | null = tgt("pA", 1);
    const d = deferred<string>();
    const pending = dispatchGuarded(guard, () => current, "comparison", tgt("pA", 1), () => d.p);
    current = tgt("pB", 2); // misma caso, otro proyecto
    d.res("resultado de A");
    expect(await pending).toEqual({ stale: true });
  });
  it("descarta aunque se vuelva al mismo proyecto (A→B→A reinicia el estado: otra época)", async () => {
    const guard = createOperationGuard();
    let current: OpTarget | null = tgt("pA", 1);
    const d = deferred<string>();
    const pending = dispatchGuarded(guard, () => current, "comparison", tgt("pA", 1), () => d.p);
    current = tgt("pA", 3);
    d.res("x");
    expect((await pending).stale).toBe(true);
  });
  it("aplica si el destino sigue igual", async () => {
    const guard = createOperationGuard();
    const r = await dispatchGuarded(guard, () => tgt("pA", 1), "comparison", tgt("pA", 1), async () => 42);
    expect(r).toEqual({ stale: false, value: 42 });
  });
  it("una operación posterior del mismo grupo reemplaza a la anterior", async () => {
    const guard = createOperationGuard();
    const d1 = deferred<string>();
    const first = dispatchGuarded(guard, () => tgt("pA", 1), "comparison", tgt("pA", 1), () => d1.p);
    const second = await dispatchGuarded(guard, () => tgt("pA", 1), "comparison", tgt("pA", 1), async () => "nuevo");
    d1.res("viejo");
    expect(second.value).toBe("nuevo");
    expect((await first).stale).toBe(true);
  });
  it("un error (undefined) no se marca como obsoleto", async () => {
    const r = await dispatchGuarded(createOperationGuard(), () => tgt("pA", 1), "g", tgt("pA", 1), async () => undefined);
    expect(r).toEqual({ stale: false });
  });
});

describe("canPersist", () => {
  it("persiste solo en el proyecto capturado y vigente", () => {
    const guard = createOperationGuard();
    const token = guard.begin("comparison", tgt("pA", 1));
    expect(canPersist(token, tgt("pA", 1), guard, proj("pA"))).toBe(true);
  });
  it("no persiste si cambió el proyecto durante la solicitud", () => {
    const guard = createOperationGuard();
    const token = guard.begin("comparison", tgt("pA", 1));
    expect(canPersist(token, tgt("pB", 2), guard, proj("pA"))).toBe(false);
  });
  it("no persiste con un proyecto capturado distinto al del destino, no editable o ausente", () => {
    const guard = createOperationGuard();
    const token = guard.begin("comparison", tgt("pA", 1));
    expect(canPersist(token, tgt("pA", 1), guard, proj("pB"))).toBe(false);
    expect(canPersist(token, tgt("pA", 1), guard, { ...proj("pA"), editable: false })).toBe(false);
    expect(canPersist(token, tgt("pA", 1), guard, null)).toBe(false);
  });
});

describe("createKeyTracker (busy/err por clave)", () => {
  it("busy baja solo al terminar la última operación en vuelo", () => {
    const t = createKeyTracker();
    const a = t.begin("simulate"), b = t.begin("simulate");
    expect(t.end(a)).toEqual({ idle: false, latest: false });
    expect(t.end(b)).toEqual({ idle: true, latest: true });
  });
  it("un error de una operación reemplazada no se publica", () => {
    const t = createKeyTracker();
    const a = t.begin("simulate"), b = t.begin("simulate");
    expect(t.end(b).latest).toBe(true);
    expect(t.end(a).latest).toBe(false);
  });
  it("las claves son independientes", () => {
    const t = createKeyTracker();
    const a = t.begin("simulate"), o = t.begin("optimize");
    expect(t.end(a)).toEqual({ idle: true, latest: true });
    expect(t.end(o)).toEqual({ idle: true, latest: true });
  });
});

const run = (over: Partial<SimulationRunResult> = {}): SimulationRunResult => ({
  scenario_label: "x", demand_fingerprint: "fp", horizon_s: 100, dt_s: 5, requested_trips: 10, completed_trips: 6, pending_in_network: 3, pending_external: 1,
  total_delay_veh_min: 5, external_wait_veh_min: 0, avg_delay_per_trip_min: 0.5, link_metrics: [], timeline: [], ...over,
});
const cmp = (proposal: Partial<SimulationRunResult> = {}): ComparisonResult => ({
  case_id: "caso1", demand_label: "media", delta_delay_pct: 0, delta_delay_veh_min: 0, delta_completed_trips: 0, recommendation: "", proposal_rejected_for_spillover: false,
  spillover_alerts: [], base: run(), proposal: run(proposal),
} as unknown as ComparisonResult);

describe("shouldPersistComparisons", () => {
  it("guarda una comparación íntegra", () => expect(shouldPersistComparisons([cmp()])).toBe(true));
  it("no guarda si el balance no cuadra, la demanda difiere o no hay comparaciones", () => {
    expect(shouldPersistComparisons([cmp({ completed_trips: 5 })])).toBe(false);
    expect(shouldPersistComparisons([cmp({ demand_fingerprint: "otra" })])).toBe(false);
    expect(shouldPersistComparisons([])).toBe(false);
  });
});
