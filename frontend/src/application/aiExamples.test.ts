import { describe, expect, it } from "vitest";
import type { CaseDetail } from "../domain/types";
import { aiExamples } from "./aiExamples";

const l = (id: string, name: string, over: object = {}) => ({ id, name, is_transversal: false, is_external_entry: false, ...over });
const net = (links: object[], inters: string[]) => ({ network: { links, intersections: inters.map((name, i) => ({ id: `i${i}`, name })) } }) as unknown as CaseDetail;

describe("aiExamples", () => {
  it("usa nombres reales de la red cargada", () => {
    const e = aiExamples(net([l("a", "Av. Demo Uno (poniente → centro)"), l("b", "Calle Demo Dos (sur)", { is_transversal: true })], ["Av. Demo Uno con Calle Demo Dos"]));
    expect(e.prompt).toContain("Av. Demo Uno");
    expect(e.prompt).toContain("Calle Demo Dos");
    expect(e.refine).toBe("menos verde a Calle Demo Dos");
  });
  it("cambia con el caso: no hay nombres fijos", () => {
    const a = aiExamples(net([l("a", "Camino Alfa")], ["Camino Alfa con Beta"]));
    const b = aiExamples(net([l("a", "Pasaje Omega")], ["Pasaje Omega con Gamma"]));
    expect(a.prompt).toContain("Camino Alfa");
    expect(b.prompt).toContain("Pasaje Omega");
    expect(b.prompt).not.toContain("Camino Alfa");
  });
  it("sin tramos usa la intersección; sin caso, ejemplo genérico", () => {
    expect(aiExamples(net([], ["Cruce Sur"])).prompt).toContain("Cruce Sur");
    expect(aiExamples(null).prompt).toMatch(/calle principal/);
  });
});
