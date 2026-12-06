import { describe, expect, it } from "vitest";
import { resolveEntry } from "./entry";
import { withEntryParam } from "./router";

const projects = [
  { id: "demo:costanera_nueva_tajamar", kind: "demo", base_case_id: "costanera_nueva_tajamar" },
  { id: "u1", kind: "user", base_case_id: "costanera_nueva_tajamar" },
];
const ids = ["costanera_nueva_tajamar", "costanera_holanda_hospital"];

describe("resolveEntry", () => {
  it("resuelve proyecto propio por id", () => {
    expect(resolveEntry("u1", projects, ids)).toEqual({ kind: "project", caseId: "costanera_nueva_tajamar", projectId: "u1" });
  });
  it("resuelve demo por case_id y caso sin proyecto", () => {
    expect(resolveEntry("costanera_nueva_tajamar", projects, ids)).toMatchObject({ kind: "project", projectId: "demo:costanera_nueva_tajamar" });
    expect(resolveEntry("costanera_holanda_hospital", projects, ids)).toEqual({ kind: "case", caseId: "costanera_holanda_hospital", projectId: null });
  });
  it("id inexistente: notFound, sin caso por defecto", () => {
    expect(resolveEntry("zzz", projects, ids)).toEqual({ kind: "notFound", wanted: "zzz" });
    expect(resolveEntry("zzz", null, ids)).toEqual({ kind: "notFound", wanted: "zzz" });
  });
  it("sin id: entrada por defecto explícita; sin casos: empty", () => {
    expect(resolveEntry(null, projects, ids)).toMatchObject({ kind: "default", caseId: "costanera_nueva_tajamar" });
    expect(resolveEntry(null, null, [])).toEqual({ kind: "empty" });
    expect(resolveEntry("x", null, [])).toEqual({ kind: "empty" });
  });
});

describe("withEntryParam", () => {
  it("reemplaza el id inválido conservando otros parámetros", () => {
    expect(withEntryParam("?p=zzz&nuevo=1", "u1")).toBe("?p=u1&nuevo=1");
  });
  it("elimina p", () => {
    expect(withEntryParam("?p=zzz", null)).toBe("");
    expect(withEntryParam("?p=zzz&nuevo=1", null)).toBe("?nuevo=1");
  });
});
