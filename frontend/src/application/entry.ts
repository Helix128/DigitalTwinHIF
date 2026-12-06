/**
 * Resolución de la entrada de la Mesa (`/mesa?p=<id>`). Puro.
 * Contrato para la UI: si `kind === "notFound"` no se carga ningún caso; `AppState.entryNotFound` trae el id pedido.
 */
export interface EntryProject { id: string; kind: string; base_case_id: string }

export type EntryResolution =
  | { kind: "project"; caseId: string; projectId: string }
  | { kind: "case"; caseId: string; projectId: string | null }
  /** Sin id en la URL: entrada por defecto explícita (no un reemplazo de un id inválido). */
  | { kind: "default"; caseId: string; projectId: string | null }
  /** Id pedido inexistente: sin caso cargado; la persona debe elegir. */
  | { kind: "notFound"; wanted: string }
  /** No hay casos disponibles. */
  | { kind: "empty" };

const DEFAULT_CASE = "costanera_nueva_tajamar";

export function resolveEntry(want: string | null, projects: EntryProject[] | null, caseIds: string[]): EntryResolution {
  const demoOf = (caseId: string) => projects?.find((p) => p.kind === "demo" && p.base_case_id === caseId)?.id ?? null;
  if (want) {
    const hit = projects?.find((p) => p.id === want) ?? projects?.find((p) => p.kind === "demo" && p.base_case_id === want);
    if (hit && caseIds.includes(hit.base_case_id)) return { kind: "project", caseId: hit.base_case_id, projectId: hit.id };
    if (caseIds.includes(want)) return { kind: "case", caseId: want, projectId: demoOf(want) };
    return caseIds.length ? { kind: "notFound", wanted: want } : { kind: "empty" };
  }
  if (!caseIds.length) return { kind: "empty" };
  const first = caseIds.includes(DEFAULT_CASE) ? DEFAULT_CASE : caseIds[0];
  return { kind: "default", caseId: first, projectId: demoOf(first) };
}
