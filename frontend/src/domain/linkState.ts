/**
 * Estado de un tramo EN UN INSTANTE frente a alerta SOBRE EL HORIZONTE (hallazgo P0 #1).
 * Puro. Contrato compartido; propietario único: coordinador.
 *
 * - `instantLinkState` solo usa la muestra de timeline del instante: cola, capacidad y `spillback_links`.
 *   Nunca devuelve "derrame" si el tramo no figura en `spillback_links` de esa muestra.
 * - `horizonAlert` usa `spillover_alerts` (máximos sobre todo el horizonte). Debe rotularse como
 *   «Alerta en el horizonte (máx. de la corrida)», nunca como estado actual del tramo.
 */
import type { ComparisonResult, SpilloverAlert, TimelinePoint } from "./types";

export type InstantLevel = "libre" | "medio" | "derrame";

export interface InstantLinkState {
  queueVeh: number;
  storageVeh: number;
  ratio: number;
  /** El tramo está en `spillback_links` de la muestra vigente. */
  spillbackNow: boolean;
  level: InstantLevel;
  /** Instante de la muestra usada (s), que puede ser anterior al reloj si no hay muestra exacta. */
  sampleTimeS: number;
}

/** Umbral de congestión del instante (fracción del almacenamiento). */
export const MEDIUM_RATIO = 0.5;

export function instantLinkState(point: TimelinePoint, linkId: string, storageVeh: number): InstantLinkState {
  const queueVeh = point.link_queues[linkId] ?? 0;
  const ratio = storageVeh > 0 ? queueVeh / storageVeh : 0;
  const spillbackNow = point.spillback_links.includes(linkId);
  const level: InstantLevel = spillbackNow ? "derrame" : ratio >= MEDIUM_RATIO ? "medio" : "libre";
  return { queueVeh, storageVeh, ratio, spillbackNow, level, sampleTimeS: point.time_s };
}

/** Alerta agregada del horizonte para el tramo (o undefined). No describe el instante. */
export function horizonAlert(c: ComparisonResult | null | undefined, linkId: string): SpilloverAlert | undefined {
  return c?.spillover_alerts.find((a) => a.link_id === linkId);
}

export function horizonAlertIds(c: ComparisonResult | null | undefined): Set<string> {
  return new Set(c?.spillover_alerts.map((a) => a.link_id) ?? []);
}
