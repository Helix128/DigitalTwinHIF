/**
 * Métricas del instante (hallazgo #5, #18): todo se calcula desde la muestra vigente del reloj.
 * Lo que no es del instante (máximos, veredicto) se rotula aparte como «horizonte completo».
 */
import { horizonAlert, instantLinkState, type InstantLinkState } from "../../domain/linkState";
import type { ComparisonResult, Link, SimulationRunResult, SpilloverAlert } from "../../domain/types";
import { pointAt, queueTotal } from "./events";

export interface RunInstant {
  label: "Base" | "Propuesta";
  /** t de la muestra vigente (≤ reloj); undefined si el reloj precede a la primera muestra. */
  sampleTimeS?: number;
  networkQueueVeh?: number; completedSoFar?: number; spillbackLinks?: number; requested: number;
}

export function runInstant(label: RunInstant["label"], run: SimulationRunResult, t: number): RunInstant {
  const p = pointAt(run.timeline, t);
  return p
    ? { label, sampleTimeS: p.time_s, networkQueueVeh: queueTotal(p), completedSoFar: p.completed_so_far, spillbackLinks: p.spillback_links.length, requested: run.requested_trips }
    : { label, requested: run.requested_trips };
}

export function instantSummary(c: ComparisonResult, t: number): [RunInstant, RunInstant] {
  return [runInstant("Base", c.base, t), runInstant("Propuesta", c.proposal, t)];
}

export interface LinkSheetRun {
  label: "Base" | "Propuesta"; state?: InstantLinkState;
  /** Máximo de cola de la corrida (horizonte completo), no del instante. */
  maxQueueVeh?: number;
}
export interface LinkSheet { link: Link; t: number; runs: [LinkSheetRun, LinkSheetRun]; alert?: SpilloverAlert }

export function linkSheet(c: ComparisonResult, link: Link, t: number): LinkSheet {
  const one = (label: LinkSheetRun["label"], run: SimulationRunResult): LinkSheetRun => {
    const p = pointAt(run.timeline, t);
    const m = run.link_metrics.find((x) => x.link_id === link.id);
    const storage = m?.storage_capacity_veh ?? link.storage_capacity_veh;
    return { label, state: p ? instantLinkState(p, link.id, storage) : undefined, maxQueueVeh: m?.max_queue_veh };
  };
  return { link, t, runs: [one("Base", c.base), one("Propuesta", c.proposal)], alert: horizonAlert(c, link.id) };
}

export const LEVEL_LABEL = { libre: "Libre", medio: "Congestión", derrame: "Derrame" } as const;

export function horizonAlertText(a: SpilloverAlert): string {
  return `Alerta en el horizonte: máx. ${Math.round(a.base_max_queue)}→${Math.round(a.proposal_max_queue)} veh (Base→Propuesta)`;
}
