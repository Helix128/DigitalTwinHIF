import { describe, expect, it } from "vitest";
import { backendRedesignThreshold, buildDecisionRequest, choiceSentence, decisionBriefLines, parseThreshold, spilloverFlag } from "./developerDecision";
import { briefToMarkdown, buildBriefBlocks, type BriefInput } from "./executiveBrief";
import { detail, validComparisons } from "../test/fixturesA";
import { decisionFixture } from "../test/fixturesDecision";
import type { DelayVpnRequest } from "../domain/types";

describe("developerDecision", () => {
  it("spillover: null sin simulación o de otro caso; booleano con la simulación vigente", () => {
    expect(spilloverFlag([], "costanera_nueva_tajamar", 0)).toBeNull();
    expect(spilloverFlag(validComparisons(), "otro", 0)).toBeNull();
    expect(typeof spilloverFlag(validComparisons(), "costanera_nueva_tajamar", 1)).toBe("boolean");
    const c = { ...validComparisons()[0], proposal_rejected_for_spillover: true };
    expect(spilloverFlag([c], c.case_id, 0)).toBe(true);
  });
  it("arma la petición con el contrato", () => {
    const vpn = { currency: "MUSD" } as DelayVpnRequest;
    expect(buildDecisionRequest({ caseId: "c", vpnReq: vpn, comparisons: [], selected: 0, redesignLossPct: null }))
      .toEqual({ case_id: "c", vpn, spillover: null, umbrales: null });
    expect(buildDecisionRequest({ caseId: "c", vpnReq: vpn, comparisons: [], selected: 0, redesignLossPct: 20 }).umbrales).toEqual({ redesign_loss_pct: 20 });
  });
  it("parseThreshold y umbral del backend", () => {
    expect(parseThreshold("")).toBeNull();
    expect(parseThreshold("12,5")).toBe(12.5);
    expect(parseThreshold("-1")).toBeNull();
    expect(parseThreshold("abc")).toBeNull();
    expect(backendRedesignThreshold(decisionFixture())).toBe(15);
    expect(backendRedesignThreshold(null)).toBeNull();
  });
  it("la frase siempre es condicionada, nunca «aprobado»", () => {
    for (const c of ["avanzar", "redisenar", "encargar_estudio"] as const) expect(choiceSentence(c)).toMatch(/^Según los supuestos, conviene /);
    expect(JSON.stringify(decisionBriefLines(decisionFixture())).replace("no una aprobación", "")).not.toMatch(/aprobad/i);
  });
});

const input = (decision: BriefInput["decision"]): BriefInput => ({
  detail: detail(), comparisons: validComparisons(), selected: 0, evidence: [], vpn: null, vpnUsedReq: null, usedProposal: "default_proposal", usedPatch: null,
  generatedAt: new Date("2026-01-01T00:00:00Z"), decision,
});

describe("executive brief con decisión", () => {
  it("incluye recomendación, condicionantes con autoridad y fuente, y brechas que cambian la decisión", () => {
    const md = briefToMarkdown(buildBriefBlocks(input(decisionFixture())));
    expect(md).toMatch(/Según los supuestos, conviene rediseñar/);
    expect(md).toMatch(/SEA Región Metropolitana/);
    expect(md).toContain("https://seia.sea.gob.cl/ficha/123");
    expect(md).toMatch(/\[cambia la decisión\] Falta aforo UOCT/);
  });
  it("sin decisión no añade la sección", () => {
    expect(briefToMarkdown(buildBriefBlocks(input(null)))).not.toMatch(/Recomendación para el desarrollador/);
  });
});
