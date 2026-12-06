/**
 * Derivación pura de hitos de la línea de tiempo (hallazgo #4). Solo usa datos disponibles:
 * muestras `timeline` (colas, `spillback_links`), `link_metrics` y `spillover_alerts`.
 * Cada hito conserva su tipo para rotularlo; nada se fecha sin muestra que lo respalde.
 */
import { linkLabel, tramos } from "../linkName";
import type { ComparisonResult, Network, SimulationRunResult, TimelinePoint } from "../../domain/types";

export type TimelineEventKind = "primera-cola" | "cola-50" | "derrame" | "traslado" | "brecha" | "cierre";

export interface TimelineEvent {
  id: string; kind: TimelineEventKind; t: number;
  /** Rótulo corto y permanente junto al marcador. */
  label: string;
  title: string; detail: string;
  /** Tramos a los que alude el hito (para el resaltado coordinado); vacío/ausente = hito de red completa. */
  linkIds?: string[];
}

/** `traslado`: fechado desde la timeline, no fechable con los datos, o sin traslado. */
export type ShiftDating =
  | { kind: "fechado"; t: number; linkIds: string[] }
  | { kind: "no-fechable"; note: string }
  | { kind: "sin-traslado" };

export const queueTotal = (point: TimelinePoint) =>
  Object.values(point.link_queues).reduce((total, queue) => total + queue, 0);

/** Última muestra con time_s <= t (la muestra vigente), o undefined si t precede a la primera. */
export function pointAt(timeline: TimelinePoint[], t: number): TimelinePoint | undefined {
  let lo = 0;
  let hi = timeline.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (timeline[mid].time_s <= t) lo = mid + 1;
    else hi = mid;
  }
  return timeline[lo - 1];
}

export const NOT_DATED_NOTE = "El modelo no fecha el traslado: solo informa el máximo de cola de cada tramo en el horizonte.";

const names = (network: Network) => new Map(network.links.map((l) => [l.id, linkLabel(l.name)]));
const sec = (t: number) => `${Math.round(t)} s`;

function firstSpill(run: SimulationRunResult, linkId: string): number | undefined {
  return run.timeline.find((p) => p.spillback_links.includes(linkId))?.time_s;
}

/** Traslado de fila: tramo con derrame en Propuesta (en alguna muestra) que nunca lo tiene en Base. */
export function shiftDating(comparison: ComparisonResult): ShiftDating {
  const { base, proposal } = comparison;
  if (proposal.timeline.length > 0 && base.timeline.length > 0) {
    const baseSpilled = new Set(base.timeline.flatMap((p) => p.spillback_links));
    const shifted = new Map<string, number>();
    for (const p of proposal.timeline) for (const id of p.spillback_links) if (!baseSpilled.has(id) && !shifted.has(id)) shifted.set(id, p.time_s);
    if (shifted.size > 0) return { kind: "fechado", t: Math.min(...shifted.values()), linkIds: [...shifted.keys()] };
  }
  const claimed = comparison.spillover_alerts.some((a) => a.spillback_worsened || a.delta_queue > 0);
  return claimed ? { kind: "no-fechable", note: NOT_DATED_NOTE } : { kind: "sin-traslado" };
}

/**
 * `comparisonValid=false` (integridad: mismos viajes no verificados): solo hitos POR CORRIDA (primera cola, cola ≥50 %, derrame, cierre);
 * se omiten traslado y brecha porque comparan Base contra Propuesta.
 */
export function deriveEvents(comparison: ComparisonResult, network: Network, comparisonValid = true): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const nameOf = names(network);
  const runs = [[comparison.base, "Base"], [comparison.proposal, "Propuesta"]] as const;

  for (const [run, label] of runs) {
    const capacities = new Map(run.link_metrics.map((l) => [l.link_id, l.storage_capacity_veh]));
    const capOf = (id: string, fallback: number) => capacities.get(id) ?? fallback;
    const queued = run.timeline.find((p) => Object.values(p.link_queues).some((q) => q > 0));
    if (queued) {
      const ids = Object.entries(queued.link_queues).filter(([, q]) => q > 0).map(([id]) => id);
      events.push({
        id: `primera-cola-${label}`, kind: "primera-cola", t: queued.time_s, label: `1.ª cola ${label}`,
        title: `Primera cola registrada · ${label}`,
        linkIds: ids,
        detail: `${tramos(ids.length)} con vehículos en cola en la muestra t=${sec(queued.time_s)}: ${ids.slice(0, 3).map((id) => `${nameOf.get(id) ?? id} (${queued.link_queues[id]} veh)`).join(", ")}${ids.length > 3 ? "…" : ""}.`,
      });
    }
    const half = (p: TimelinePoint) => network.links.filter((l) => {
      const cap = capOf(l.id, l.storage_capacity_veh);
      return cap > 0 && (p.link_queues[l.id] ?? 0) >= cap / 2;
    });
    const congested = run.timeline.find((p) => half(p).length > 0);
    if (congested) events.push({
      id: `cola-50-${label}`, kind: "cola-50", t: congested.time_s, label: `Cola ≥50 % ${label}`,
      title: `Cola ≥ 50 % de la capacidad de almacenamiento · ${label}`, linkIds: half(congested).map((l) => l.id),
      detail: half(congested).map((l) => `${linkLabel(l.name)} (${congested.link_queues[l.id]}/${capOf(l.id, l.storage_capacity_veh)} veh)`).join(", "),
    });
    const spill = run.timeline.find((p) => p.spillback_links.length > 0);
    if (spill) events.push({
      id: `derrame-${label}`, kind: "derrame", t: spill.time_s, label: `Derrame ${label}`,
      title: `Primer derrame · ${label}`, linkIds: [...spill.spillback_links],
      detail: `Tramos con la cola desbordada en la muestra t=${sec(spill.time_s)}: ${spill.spillback_links.map((id) => nameOf.get(id) ?? id).join(", ")}.`,
    });
  }

  const shift = comparisonValid ? shiftDating(comparison) : ({ kind: "sin-traslado" } as ShiftDating);
  if (shift.kind === "fechado") events.push({
    id: "traslado", kind: "traslado", t: shift.t, label: "Traslado de fila",
    title: "Traslado de fila hacia otro tramo", linkIds: [...shift.linkIds],
    detail: `Derrame en Propuesta que no ocurre en Base: ${shift.linkIds.map((id) => `${nameOf.get(id) ?? id} (desde t=${sec(firstSpill(comparison.proposal, id) ?? shift.t)})`).join(", ")}.`,
  });

  let peak: { t: number; base: number; proposal: number } | undefined;
  for (const point of comparisonValid ? comparison.base.timeline : []) {
    const proposed = pointAt(comparison.proposal.timeline, point.time_s);
    if (proposed?.time_s !== point.time_s) continue;
    const base = queueTotal(point), proposal = queueTotal(proposed);
    const gap = Math.abs(base - proposal), best = peak ? Math.abs(peak.base - peak.proposal) : -1;
    if (!peak || gap > best || (gap === best && base + proposal > peak.base + peak.proposal)) peak = { t: point.time_s, base, proposal };
  }
  if (peak) events.push({
    id: "pico", kind: "brecha", t: peak.t, label: peak.base === peak.proposal ? "Pico de cola" : "Mayor brecha",
    title: peak.base === peak.proposal ? "Pico de cola en red" : "Mayor brecha de cola en red",
    detail: `Base ${peak.base} veh · Propuesta ${peak.proposal} veh (suma de colas de la red en la muestra t=${sec(peak.t)}).`,
  });

  const last = comparison.base.timeline.at(-1);
  if (last) {
    const horizon = comparison.base.horizon_s;
    const same = Math.round(horizon) === Math.round(last.time_s);
    events.push({
      id: "cierre", kind: "cierre", t: last.time_s, label: same ? "Fin" : "Última muestra",
      title: same ? `Última muestra = fin del horizonte (t=${sec(last.time_s)})` : `Última muestra (t=${sec(last.time_s)})`,
      detail: `Resultado final del horizonte (${sec(horizon)}): ` +
        runs.map(([run, label]) => `${label} · ${run.completed_trips} completados y ${run.pending_in_network + run.pending_external} pendientes de ${run.requested_trips} solicitados`).join(". ") + ".",
    });
  }
  return events.sort((a, b) => a.t - b.t || a.id.localeCompare(b.id));
}

/** Asigna carril vertical a cada hito para que rótulos cercanos no se solapen. Depende solo de los hitos (altura estable). */
export function assignLanes(events: { t: number }[], duration: number, minGap = 0.16): { lane: number; fraction: number }[] {
  const ends: number[] = [];
  return events.map((e) => {
    const fraction = duration > 0 ? Math.min(1, e.t / duration) : 0;
    const free = ends.findIndex((end) => fraction - end >= minGap);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = fraction;
    return { lane, fraction };
  });
}
