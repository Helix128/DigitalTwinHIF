import { describe, expect, it } from "vitest";
import { briefToMarkdown, buildBriefBlocks, exportState, type BriefInput } from "./executiveBrief";
import { detail, mismatchedDemand, unbalanced, validComparisons } from "../test/fixturesA";

const input = (comparisons: BriefInput["comparisons"]): BriefInput => ({
  detail: detail(), comparisons, selected: 0, evidence: [], vpn: null, vpnUsedReq: null, usedProposal: "default_proposal", usedPatch: null, generatedAt: new Date("2026-01-01T00:00:00Z"),
});

describe("exportState", () => {
  it("permite exportar con comparación íntegra", () => {
    expect(exportState(detail(), validComparisons())).toEqual({ allowed: true });
  });
  it("bloquea sin simulación o sin caso, explicando el motivo", () => {
    const a = exportState(detail(), []);
    expect(a.allowed).toBe(false);
    if (!a.allowed) expect(a.reason).toMatch(/simulación/);
    expect(exportState(null, validComparisons()).allowed).toBe(false);
  });
  it("bloquea con demanda distinta y con balance roto, con diagnóstico", () => {
    for (const c of [mismatchedDemand(), unbalanced()]) {
      const s = exportState(detail(), c);
      expect(s.allowed).toBe(false);
      if (!s.allowed) { expect(s.issues.length).toBeGreaterThan(0); expect(s.reason).toMatch(/no es válida/); }
    }
  });
  it("bloquea resultados de otro caso", () => {
    expect(exportState(detail({ id: "otro" }), validComparisons()).allowed).toBe(false);
  });
});

describe("buildBriefBlocks con integridad inválida", () => {
  it("no emite deltas, recomendación ni tabla de KPIs", () => {
    const md = briefToMarkdown(buildBriefBlocks(input(unbalanced())));
    expect(md).toMatch(/Comparación no válida/);
    expect(md).not.toMatch(/Δ \(Prop/);
    expect(md).not.toMatch(/Recomendación del modelo/);
    expect(md).not.toMatch(/Demora total/);
  });
  it("con integridad válida sí informa KPIs", () => {
    const md = briefToMarkdown(buildBriefBlocks(input(validComparisons())));
    expect(md).toMatch(/Demora total/);
  });
});

describe("brief: alerta de horizonte vs derrame instantáneo", () => {
  it("no afirma ausencia de derrame solo por spillover_alerts y añade línea por corrida", () => {
    const md = briefToMarkdown(buildBriefBlocks(input(validComparisons())));
    expect(md).not.toMatch(/Sin alertas de traslado ni derrame/);
    expect(md).toMatch(/Sin alertas de traslado de cola en los máximos del horizonte/);
    expect(md).toMatch(/Base: .*(derrame|línea de tiempo)/);
    expect(md).toMatch(/Propuesta: .*(derrame|línea de tiempo)/);
  });
});
