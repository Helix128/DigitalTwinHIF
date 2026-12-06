/**
 * Integridad de una comparación Base vs Propuesta (AGENTS.md: misma demanda y balance de viajes).
 * Puro: sin framework ni I/O. Contrato compartido; propietario único: coordinador.
 * Ninguna conclusión, delta ni exportación debe presentarse si `valid === false`.
 */
import type { ComparisonResult, SimulationRunResult } from "./types";

export type IntegrityIssueCode =
  | "demand_fingerprint_mismatch"
  | "requested_trips_mismatch"
  | "base_balance_mismatch"
  | "proposal_balance_mismatch"
  | "non_finite_metric";

export interface IntegrityIssue {
  code: IntegrityIssueCode;
  /** Texto para la persona usuaria, en español, con las cifras que fallan. */
  message: string;
}

export interface ComparisonIntegrity {
  valid: boolean;
  issues: IntegrityIssue[];
}

export interface RunBalance {
  completed: number;
  pending: number;
  sum: number;
  requested: number;
  ok: boolean;
}

export function runBalance(r: SimulationRunResult): RunBalance {
  const pending = r.pending_in_network + r.pending_external;
  const sum = r.completed_trips + pending;
  return { completed: r.completed_trips, pending, sum, requested: r.requested_trips, ok: sum === r.requested_trips };
}

const FINITE_KEYS = ["requested_trips", "completed_trips", "pending_in_network", "pending_external", "total_delay_veh_min"] as const;

export function assessComparison(c: ComparisonResult): ComparisonIntegrity {
  const issues: IntegrityIssue[] = [];
  for (const [label, r] of [["Base", c.base], ["Propuesta", c.proposal]] as const) {
    const bad = FINITE_KEYS.filter((k) => !Number.isFinite(r[k]));
    if (bad.length) issues.push({ code: "non_finite_metric", message: `${label}: valores no numéricos en ${bad.join(", ")}.` });
  }
  if (c.base.demand_fingerprint !== c.proposal.demand_fingerprint) {
    issues.push({ code: "demand_fingerprint_mismatch", message: "Base y Propuesta no usan la misma demanda (huella distinta)." });
  }
  if (c.base.requested_trips !== c.proposal.requested_trips) {
    issues.push({
      code: "requested_trips_mismatch",
      message: `Viajes solicitados distintos: Base ${c.base.requested_trips}, Propuesta ${c.proposal.requested_trips}.`,
    });
  }
  const bb = runBalance(c.base), pb = runBalance(c.proposal);
  if (!bb.ok) issues.push({ code: "base_balance_mismatch", message: `Base no cuadra: ${bb.completed} completados + ${bb.pending} pendientes = ${bb.sum} ≠ ${bb.requested} solicitados.` });
  if (!pb.ok) issues.push({ code: "proposal_balance_mismatch", message: `Propuesta no cuadra: ${pb.completed} completados + ${pb.pending} pendientes = ${pb.sum} ≠ ${pb.requested} solicitados.` });
  return { valid: issues.length === 0, issues };
}

/** Un conjunto de comparaciones (una por carga) es válido solo si todas lo son. */
export function assessAll(cs: ComparisonResult[]): ComparisonIntegrity {
  const issues = cs.flatMap((c) => assessComparison(c).issues.map((i) => ({ ...i, message: `${c.demand_label}: ${i.message}` })));
  return { valid: cs.length > 0 && issues.length === 0, issues };
}
