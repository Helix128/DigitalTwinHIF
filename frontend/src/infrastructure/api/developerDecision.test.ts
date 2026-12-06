import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";
import { decisionFixture } from "../../test/fixturesDecision";

const mockFetch = (res: Partial<Response> & { json?: () => Promise<unknown> }) => {
  const f = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), ...res });
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

describe("api.developerDecision", () => {
  it("POST /api/developer/decision con el contrato fijo y devuelve la respuesta tipada", async () => {
    const f = mockFetch({ json: async () => decisionFixture() });
    const body = { case_id: "c", vpn: { delay_months: 12 }, spillover: null, umbrales: { redesign_loss_pct: 20 } };
    const r = await api.developerDecision(body);
    expect(r.decision).toBe("redisenar");
    expect(r.condicionantes[0].autoridad).toBe("SEA Región Metropolitana");
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/developer\/decision$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(body);
  });
  it("propaga el detalle legible de un 422", async () => {
    mockFetch({ ok: false, status: 422, statusText: "x", json: async () => ({ detail: "Caso desconocido" }) });
    await expect(api.developerDecision({ case_id: "z", vpn: null, spillover: null, umbrales: null })).rejects.toMatchObject({ status: 422, message: "Caso desconocido" });
  });
});
