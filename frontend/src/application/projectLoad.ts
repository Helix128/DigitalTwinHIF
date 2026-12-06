/** Clasifica el fallo al validar un proyecto: no existe (404) vs. problema de conexión/servidor. */
export type ProjectLoadFailure = "not-found" | "connection";

export function classifyProjectLoadError(e: unknown): ProjectLoadFailure {
  const status = typeof e === "object" && e !== null && "status" in e ? (e as { status: unknown }).status : undefined;
  return status === 404 || status === 400 || status === 422 ? "not-found" : "connection";
}

export const PROJECT_LOAD_COPY: Record<ProjectLoadFailure, { title: string; body: string; primary: string }> = {
  "not-found": {
    title: "No encontramos ese proyecto",
    body: "Puede que se haya eliminado o que el enlace esté incompleto. Tus otros proyectos siguen disponibles.",
    primary: "Ir a mis proyectos",
  },
  connection: {
    title: "No pudimos abrir el proyecto",
    body: "Falló la conexión con el servidor. Revisa tu red y reintenta; el proyecto no se ha borrado.",
    primary: "Reintentar",
  },
};
