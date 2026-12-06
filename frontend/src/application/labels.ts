import type { DataStatus } from "../domain/types";
/** Clases por etiqueta de procedencia; los colores salen de los tokens --status-* de index.css. */
export const STATUS_STYLE: Record<DataStatus, string> = {
  observado: "border-st-observado/45 bg-st-observado/10 text-st-observado",
  publicado: "border-st-publicado/45 bg-st-publicado/10 text-st-publicado",
  estimado: "border-st-estimado/45 bg-st-estimado/10 text-st-estimado",
  supuesto: "border-st-supuesto/45 bg-st-supuesto/10 text-st-supuesto",
};
export const fmt = (n: number, d = 1) => n.toLocaleString("es-CL", { maximumFractionDigits: d, minimumFractionDigits: 0 });
