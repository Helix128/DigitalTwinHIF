import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DecisionTab, type DecisionTabProps } from "./DecisionTab";
import { decisionFixture } from "../../test/fixturesDecision";
import type { DelayVpnRequest } from "../../domain/types";

const req = { currency: "MUSD", capex_musd: 100 } as DelayVpnRequest;
const base: DecisionTabProps = {
  req, decision: decisionFixture(), usedRequest: null, currentRequest: null, loading: false, error: null,
  redesignLossPct: null, onRedesignLossPct: () => undefined, onCompute: () => undefined, autoCompute: false,
};
const html = (o: Partial<DecisionTabProps> = {}) => renderToStaticMarkup(<DecisionTab {...base} {...o} />);

describe("DecisionTab", () => {
  it("muestra los 4 bloques en orden", () => {
    const h = html();
    const order = ["Recomendación", "Costo del atraso", "Condicionantes pendientes", "Brechas", "Umbral de rediseño"].map((t) => h.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toContain("Según los supuestos, conviene rediseñar.");
    for (const l of ["Avanzar", "Rediseñar", "Encargar estudio"]) expect(h).toContain(l);
    expect(h).toContain("Bajo"); expect(h).toContain("Medio"); expect(h).toContain("Alto");
  });
  it("resalta solo la opción elegida", () => {
    const h = html({ decision: decisionFixture({ decision: "avanzar" }) });
    expect(h.match(/data-chosen="true"/g)).toHaveLength(1);
    expect(h).toMatch(/data-chosen="true"[^>]*>Avanzar/);
  });
  it("condicionantes con autoridad, resolución y enlace a la fuente", () => {
    const h = html();
    expect(h).toContain("SEA Región Metropolitana");
    expect(h).toContain("RCA 123/2020");
    expect(h).toContain('href="https://seia.sea.gob.cl/ficha/123"');
  });
  it("marca las brechas que cambian la decisión", () => {
    const h = html();
    expect(h.match(/Cambia la decisión/g)).toHaveLength(1);
    expect(h).toContain("Costos de obra sin cotizar.");
  });
  it("nunca presenta la recomendación como aprobada", () => {
    for (const d of ["avanzar", "redisenar", "encargar_estudio"] as const) {
      const h = html({ decision: decisionFixture({ decision: d }) }).replace("no es una medida aprobada", "");
      expect(h).not.toMatch(/aprobad/i);
    }
  });
  it("badge por cifra: supuesto en costo, umbral y razones; publicado en condicionantes", () => {
    const h = html();
    expect((h.match(/Procedencia: Supuesto/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(h).toContain("Procedencia: Publicado");
  });
  it("umbral editable prellenado con el del backend o el elegido", () => {
    expect(html()).toContain('value="15"');
    expect(html({ redesignLossPct: 25 })).toContain('value="25"');
  });
  it("sin proyecto con VPN", () => {
    expect(html({ req: null, decision: null })).toContain("Carga un proyecto");
  });
  it("cargando y error", () => {
    expect(html({ decision: null, loading: true })).toContain("Calculando la recomendación");
    const e = html({ decision: null, error: "falló" });
    expect(e).toContain('role="alert"');
    expect(e).toContain("falló");
  });
  it("vacío sin decisión ofrece calcular", () => {
    const h = html({ decision: null });
    expect(h).toContain("Todavía no hay recomendación");
    expect(h).toContain("Ver recomendación");
  });
  it("desactualizada avisa", () => {
    const h = html({ usedRequest: { case_id: "a", vpn: null, spillover: null, umbrales: null }, currentRequest: { case_id: "a", vpn: null, spillover: true, umbrales: null } });
    expect(h).toContain("actualiza la recomendación");
  });
});
