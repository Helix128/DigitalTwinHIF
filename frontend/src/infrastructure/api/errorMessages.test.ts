import { describe, expect, it } from "vitest";
import { AI_BUSY_MESSAGE, AI_UNAVAILABLE_MESSAGE, BUSY_MESSAGE, NETWORK_ERROR_MESSAGE, SOURCES_UNAVAILABLE_MESSAGE, cleanDetail, isAiPath, mapHttpError } from "./errorMessages";

describe("mapHttpError", () => {
  it("5xx de IA: mensaje humano sin «HTTP 503», detalle solo en technical", () => {
    const m = mapHttpError("/api/ai/explain", 503, "upstream down");
    expect(m.message).toBe(AI_UNAVAILABLE_MESSAGE);
    expect(m.message).not.toMatch(/HTTP|503/);
    expect(m.technical).toContain("503");
    expect(m.technical).toContain("upstream down");
    expect(m.friendly).toBe(true);
  });
  it("la ruta antigua /api/mistral/ también es de IA", () => {
    expect(isAiPath("/api/mistral/draft-proposal")).toBe(true);
    expect(mapHttpError("/api/mistral/draft-proposal", 502, "x").message).toBe(AI_UNAVAILABLE_MESSAGE);
  });
  it("429 se reescribe según sea IA o no", () => {
    expect(mapHttpError("/api/ai/suggestions", 429, "slow down").message).toBe(AI_BUSY_MESSAGE);
    expect(mapHttpError("/api/areas/build", 429, "slow down").message).toBe(BUSY_MESSAGE);
  });
  it("4xx conserva el detalle del servidor sin prefijo y deja status 404/405 usable", () => {
    const m = mapHttpError("/api/ai/calibrate", 422, "Falta el caso.");
    expect(m).toMatchObject({ message: "Falta el caso.", friendly: false });
    expect(mapHttpError("/api/ai/draft-proposal", 404, "Not Found").message).toBe("Not Found");
  });
  it("5xx fuera de IA conserva el detalle del servidor (sin prefijo)", () => {
    expect(mapHttpError("/api/documents/fetch", 502, "La fuente respondió HTTP 502").message).toBe("La fuente respondió HTTP 502");
  });
  it("detalle vacío: texto de respaldo", () => {
    expect(mapHttpError("/api/x", 400, "").message).toMatch(/No se pudo completar/);
  });
  it("cleanDetail y mensaje de red sin URL interna", () => {
    expect(cleanDetail("HTTP 400: Datos inválidos")).toBe("Datos inválidos");
    expect(NETWORK_ERROR_MESSAGE).not.toMatch(/localhost|http|backend|API/i);
  });
  it("503 (servicio caído) en documentos o Croma da mensaje de fuentes, sin código crudo", () => {
    expect(mapHttpError("/api/documents/fetch", 503, "HTTP 503: down").message).toBe(SOURCES_UNAVAILABLE_MESSAGE);
    expect(mapHttpError("/api/croma/search", 503, "x").message).toBe(SOURCES_UNAVAILABLE_MESSAGE);
  });
});
