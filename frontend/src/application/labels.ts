import type { DataStatus } from "../domain/types";
/** Clases por etiqueta de procedencia; los colores salen de los tokens --status-* de index.css. */
export const STATUS_STYLE: Record<DataStatus, string> = {
  observado: "border-st-observado/40 bg-st-observado/8 text-st-observado",
  publicado: "border-st-publicado/40 bg-st-publicado/8 text-st-publicado",
  estimado: "border-st-estimado/40 bg-st-estimado/8 text-st-estimado",
  supuesto: "border-st-supuesto/40 bg-st-supuesto/8 text-st-supuesto",
};
export const fmt = (n: number, d = 1) => n.toLocaleString("es-CL", { maximumFractionDigits: d, minimumFractionDigits: 0 });
/** Con signo explícito. Usa el guion de toLocaleString: smoke_browser.mjs busca la cifra tal como la formatea es-CL. */
const OCC_MODE: Record<string, string> = { auto: "auto", bus: "bus", bus_red: "bus RED", camion: "camión", moto: "moto", bicicleta: "bicicleta" };
/** Nota de ocupación de la API: claves de modo legibles y decimales es-CL («auto 1,3, bus RED 32»). */
export function occupancyNoteLabel(note: string): string {
  return note.replace(/\b([a-z]+(?:_[a-z]+)*) (\d+(?:\.\d+)?)\b/g, (m, k: string, n: string) => (k in OCC_MODE || k.includes("_") ? `${OCC_MODE[k] ?? k.replace(/_/g, " ")} ${fmt(Number(n))}` : m));
}
export const signed = (n: number, d = 1) => `${n > 0 ? "+" : ""}${fmt(n, d)}`;
/** Código corto y estable de cada tramo (T1…Tn, orden de la red) compartido por tabla, ficha y mapa. */
export const linkCodes = (ids: string[]) => new Map(ids.map((id, i) => [id, `T${i + 1}`]));
export const shortLoad = (l: string) => l.split("(")[0].trim();
/** Nombre de fuente sin rutas de API entre paréntesis (la ruta completa queda en `title`). */
export const cleanSource = (name: string) => name.replace(/\s*\([^)]*\/[^)]*\)/g, "").trim();
/** Host corto para el texto del enlace (la URL completa va en href/title). */
export const host = (url: string) => { try { return new URL(url).host.replace(/^www\./, ""); } catch { return url; } };
/** Procedencia por defecto de datos de aplicación (AGENTS.md): salida del modelo = estimado; demanda/ocupación sin fuente = supuesto. */
export const SIMULATION_STATUS: DataStatus = "estimado";
export const DEMAND_STATUS: DataStatus = "supuesto";
