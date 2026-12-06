import { describe, expect, it } from "vitest";
import { canPersist, createOperationGuard, dispatchGuarded, type OpTarget } from "./operationGuard";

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
