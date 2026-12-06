/**
 * Derrame INSTANTÁNEO de una corrida, leído de `timeline[].spillback_links` (no de los máximos del horizonte).
 * Puro. No depende de application/timeline.
 */
import type { SimulationRunResult } from "../domain/types";

export interface SpillSummary {
  /** false si la corrida no registró línea de tiempo: no se puede afirmar ni descartar derrame instantáneo. */
  hasTimeline: boolean;
  /** Primer instante (s) con algún tramo en derrame; null si ninguno. */
  firstTimeS: number | null;
  /** Ids de tramos en derrame en ese primer instante. */
  linkIdsAtFirst: string[];
  /** Todos los tramos que alguna vez figuran en derrame en la corrida. */
  allLinkIds: string[];
}

export function spillSummary(run: Pick<SimulationRunResult, "timeline">): SpillSummary {
  const tl = run.timeline ?? [];
  if (tl.length === 0) return { hasTimeline: false, firstTimeS: null, linkIdsAtFirst: [], allLinkIds: [] };
  const first = [...tl].sort((a, b) => a.time_s - b.time_s).find((p) => p.spillback_links.length > 0);
  const all = new Set<string>();
  for (const p of tl) for (const id of p.spillback_links) all.add(id);
  return { hasTimeline: true, firstTimeS: first?.time_s ?? null, linkIdsAtFirst: first ? [...first.spillback_links] : [], allLinkIds: [...all] };
}

/** Línea de texto «Base: primer derrame en t = 120 s en A, B» para el informe. */
export function spillLine(label: string, run: Pick<SimulationRunResult, "timeline">, nameOf: (id: string) => string): string {
  const s = spillSummary(run);
  if (!s.hasTimeline) return `${label}: sin línea de tiempo registrada; no se puede indicar derrame instantáneo.`;
  if (s.firstTimeS === null) return `${label}: sin derrame instantáneo en ningún instante muestreado.`;
  return `${label}: primer derrame en t = ${s.firstTimeS} s en ${s.linkIdsAtFirst.map(nameOf).join(", ")}` +
    (s.allLinkIds.length > s.linkIdsAtFirst.length ? ` (tramos con derrame en algún instante: ${s.allLinkIds.map(nameOf).join(", ")})` : "") + ".";
}
