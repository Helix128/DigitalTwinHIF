import type { BaseTipo } from "../domain/types";

/** Qué tipo detectó el sistema y qué reglas aplicó al leer los documentos (todo extraído es supuesto). */
export interface ExtractionInfo {
  tipo_detectado: string;
  perfil_id: string;
  perfil: string;
  base_tipo: BaseTipo;
  origen: "usuario" | "ia" | "heuristica";
  reglas: string[];
  estado: string;
}

export interface DetectedChoice { key: string; label: string; descripcion?: string; base: BaseTipo; catalogId: string | null }

const ORIGEN: Record<ExtractionInfo["origen"], string> = { usuario: "elegido por ti", ia: "detectado con IA", heuristica: "detección simple por palabras clave" };
export const originLabel = (o: ExtractionInfo["origen"]) => ORIGEN[o] ?? "";

/** Tipo del selector: prefiere el catálogo si coincide; si no, conserva la etiqueta detectada como texto libre. */
export function choiceFromExtraction(info: ExtractionInfo | null | undefined, catalogMatch: DetectedChoice | null): DetectedChoice | null {
  if (!info?.tipo_detectado.trim()) return catalogMatch;
  if (catalogMatch) return catalogMatch;
  return { key: "libre", label: info.tipo_detectado.trim(), base: info.base_tipo, catalogId: null };
}
