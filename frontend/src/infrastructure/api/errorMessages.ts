/** Mensajes de error de la API para personas: sin URL internas ni «HTTP 503: …» crudo. Puro (sin red ni DOM). */

export const NETWORK_ERROR_MESSAGE = "No pudimos conectar con Remus. Revisa tu conexión e inténtalo de nuevo.";
export const AI_UNAVAILABLE_MESSAGE = "El asistente no está disponible ahora. Puedes seguir sin IA.";
export const AI_BUSY_MESSAGE = "El asistente está atendiendo muchas consultas. Espera un momento e inténtalo de nuevo.";
export const BUSY_MESSAGE = "Hay muchas consultas seguidas. Espera un momento e inténtalo de nuevo.";

export const isAiPath = (path: string) => /^\/api\/(ai|mistral)(\/|$|\?)/.test(path);
export const SOURCES_UNAVAILABLE_MESSAGE = "La búsqueda de fuentes no está disponible ahora. Inténtalo más tarde.";
export const isSourcesPath = (path: string) => /^\/api\/(documents|croma)(\/|$|\?)/.test(path);

export interface MappedError {
  message: string;
  /** Detalle técnico del servidor (solo para consola). */
  technical: string;
  /** El texto ya está redactado para personas (no hay que anteponerle «No se pudo …: »). */
  friendly: boolean;
}

/** Quita el prefijo «HTTP n: » y deja un texto utilizable aunque el cuerpo venga vacío. */
export const cleanDetail = (detail: string) => detail.replace(/^HTTP \d+:\s*/, "").trim();

/**
 * Traduce una respuesta no exitosa. Las rutas de IA con 5xx o 429 y el 429 general se reescriben;
 * 404/405 conservan su estado (la app los usa para detectar funciones aún no disponibles) y los demás 4xx
 * mantienen el detalle del servidor, que viene en español y explica qué corregir.
 */
export function mapHttpError(path: string, status: number, detail: string): MappedError {
  const technical = `${status} ${path}: ${detail}`;
  const clean = cleanDetail(detail);
  if (status === 429) return { message: isAiPath(path) ? AI_BUSY_MESSAGE : BUSY_MESSAGE, technical, friendly: true };
  if (isAiPath(path) && status >= 500) return { message: AI_UNAVAILABLE_MESSAGE, technical, friendly: true };
  if (isSourcesPath(path) && status === 503) return { message: SOURCES_UNAVAILABLE_MESSAGE, technical, friendly: true };
  return { message: clean || "No se pudo completar la solicitud. Inténtalo de nuevo.", technical, friendly: false };
}
