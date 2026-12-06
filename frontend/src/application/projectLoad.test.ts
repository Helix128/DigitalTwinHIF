import { describe, expect, it } from "vitest";
import { classifyProjectLoadError, PROJECT_LOAD_COPY } from "./projectLoad";

describe("classifyProjectLoadError", () => {
  it("404 y ids inválidos: no existe", () => {
    expect(classifyProjectLoadError({ status: 404 })).toBe("not-found");
    expect(classifyProjectLoadError({ status: 422 })).toBe("not-found");
  });
  it("red, 5xx o error desconocido: conexión", () => {
    expect(classifyProjectLoadError({ status: 0 })).toBe("connection");
    expect(classifyProjectLoadError({ status: 503 })).toBe("connection");
    expect(classifyProjectLoadError(new Error("x"))).toBe("connection");
    expect(classifyProjectLoadError(null)).toBe("connection");
  });
  it("cada caso tiene acción primaria", () => {
    expect(PROJECT_LOAD_COPY["not-found"].primary).toBe("Ir a mis proyectos");
    expect(PROJECT_LOAD_COPY.connection.primary).toBe("Reintentar");
  });
});
