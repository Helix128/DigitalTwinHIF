import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "./client";
import { AI_UNAVAILABLE_MESSAGE } from "./errorMessages";
import type { DecisionBrief } from "./client";

const brief: DecisionBrief = {
  titular: "t", resumen: "r", opcion_id: null, compromisos: [], que_falta: [], que_hacer: "x", advertencias: [],
  hechos: {}, source: "plantilla", validated: true, pipeline: { text_model: null, ocr_model: null, intentos: 0 },
};
const mockFetch = (res: Partial<Response> & { json?: () => Promise<unknown> }) => {
  const f = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: new Headers(), ...res });
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

describe("api.decisionBrief", () => {
  it("POST /api/ai/decision-brief con {options}", async () => {
    const f = mockFetch({ json: async () => brief });
    const ctl = new AbortController();
    const r = await api.decisionBrief({ a: 1 }, ctl.signal);
    expect(r).toEqual(brief);
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/ai\/decision-brief$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ options: { a: 1 } });
    expect(init.signal).toBe(ctl.signal);
  });
  it("422 conserva el detalle legible", async () => {
    mockFetch({ ok: false, status: 422, statusText: "x", json: async () => ({ detail: "Opciones inválidas" }) });
    await expect(api.decisionBrief({})).rejects.toMatchObject({ status: 422, message: "Opciones inválidas" });
  });
  it("502 da mensaje amigable de IA", async () => {
    mockFetch({ ok: false, status: 502, statusText: "bad", json: async () => ({ detail: "upstream" }) });
    const e = await api.decisionBrief({}).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.message).toBe(AI_UNAVAILABLE_MESSAGE);
  });
});
