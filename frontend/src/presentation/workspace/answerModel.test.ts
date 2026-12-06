import { describe, expect, it } from "vitest";
import { assessAll } from "../../domain/comparisonIntegrity";
import { comparison } from "../../test/fixtures";
import { invalidComparison } from "../../test/fixturesC";
import { answerView, balanceSummary, horizonLabel, optimizedNotice, OPTIMIZED_NOTICE, verdict } from "./answerModel";

describe("answerView", () => {
  it("vacío sin comparaciones", () => {
    expect(answerView([], 0, assessAll([])).kind).toBe("empty");
  });
  it("válido: veredicto, balance y procedencia separada", () => {
    const cs = [comparison()];
    const v = answerView(cs, 0, assessAll(cs));
    expect(v.kind).toBe("valid");
    if (v.kind !== "valid") return;
    expect(v.verdict.text).toMatch(/baja 83,5/);
    expect(v.provenance).toEqual([{ label: "Resultado de simulación", status: "estimado" }, { label: "Demanda y ocupación", status: "supuesto" }]);
    expect(v.horizonLabel).toBe("Resultado del horizonte completo (1.800 s)");
  });
  it("inválido: sin veredicto ni deltas, con issues, balance y recuperación", () => {
    const cs = [invalidComparison()];
    const v = answerView(cs, 0, assessAll(cs));
    expect(v.kind).toBe("invalid");
    if (v.kind !== "invalid") return;
    expect("verdict" in v).toBe(false);
    expect("showDeltas" in v).toBe(false);
    expect(v.issues.length).toBeGreaterThan(0);
    expect(v.issues.some((i) => i.code === "demand_fingerprint_mismatch")).toBe(true);
    expect(v.balances).toHaveLength(2);
    expect(v.balances[1].balance.ok).toBe(false);
    expect(v.recoveryLabel).toBe("Volver a simular");
  });
  it("selected fuera de rango se acota", () => {
    const cs = [comparison()];
    expect(answerView(cs, 9, assessAll(cs)).kind).toBe("valid");
  });
  it("horizonLabel usa horizon_s", () => {
    expect(horizonLabel(comparison())).toContain("1.800 s");
  });
});

describe("verdict tone", () => {
  it("mejora con traslado: ámbar, no rojo", () => {
    const v = verdict({ ...comparison(), proposal_rejected_for_spillover: true });
    expect(v.tone).toBe("warn");
    expect(v.text).toMatch(/baja 83,5/);
  });
  it("empeora: rojo", () => {
    const c = comparison();
    expect(verdict({ ...c, delta_delay_veh_min: 5, delta_delay_pct: 2 }).tone).toBe("bad");
  });
  it("mejora limpia: verde", () => {
    expect(verdict({ ...comparison(), proposal_rejected_for_spillover: false, spillover_alerts: [] }).tone).toBe("good");
  });
});

describe("balanceSummary", () => {
  it("una línea cuando ambas corridas cuadran con los mismos viajes", () => {
    const cs = [comparison()];
    const v = answerView(cs, 0, assessAll(cs));
    if (v.kind !== "valid") throw new Error("esperaba válido");
    expect(balanceSummary(v.balances)).toEqual({ ok: true, text: "Mismos 1.680 viajes en ambos" });
  });
  it("sin «Mismos» si una corrida no cuadra", () => {
    const cs = [invalidComparison()];
    const v = answerView(cs, 0, assessAll(cs));
    if (v.kind !== "invalid") throw new Error("esperaba inválido");
    const r = balanceSummary(v.balances);
    expect(r.ok).toBe(false);
    expect(r.text).not.toMatch(/Mismos/);
  });
});

describe("optimizedNotice", () => {
  it("avisa cuando la lista es solo la comparación del optimizador", () => {
    const c = comparison();
    expect(optimizedNotice([c], c)).toBe(OPTIMIZED_NOTICE);
  });
  it("no avisa tras simular normalmente ni sin optimizador", () => {
    const c = comparison();
    expect(optimizedNotice([c, comparison()], c)).toBeNull();
    expect(optimizedNotice([c], comparison())).toBeNull();
    expect(optimizedNotice([c], null)).toBeNull();
  });
});
