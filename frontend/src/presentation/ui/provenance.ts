import type { DataStatus } from "../../domain/types";

/** Texto visible de cada procedencia (AGENTS.md): el color nunca es el único portador del significado. */
export const PROVENANCE_LABEL: Record<DataStatus, string> = {
  observado: "Observado",
  publicado: "Publicado",
  estimado: "Estimado",
  supuesto: "Supuesto",
};

/** Las cuatro procedencias en orden editorial, para leyendas y pruebas. */
export const PROVENANCE_ORDER: readonly DataStatus[] = ["observado", "publicado", "estimado", "supuesto"];
