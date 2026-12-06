/**
 * Decisión pura de qué muestra el panel de resultados (hallazgos #2, #5, #17).
 * Con integridad inválida no hay veredicto, deltas ni tablas de diferencias: solo diagnóstico, balance y recuperación.
 */
import type { ComparisonResult } from "../../domain/types";
import type { ComparisonIntegrity, IntegrityIssue, RunBalance } from "../../domain/comparisonIntegrity";
import { runBalance } from "../../domain/comparisonIntegrity";
import { DEMAND_STATUS, SIMULATION_STATUS, fmt } from "../../application/labels";
import type { DataStatus } from "../../domain/types";

/** `good` verde (sin alertas), `warn` ámbar (mejora con traslado o aumentos de cola), `bad` rojo (empeora). */
export type VerdictTone = "good" | "warn" | "bad";
export interface Verdict { text: string; good: boolean; tone: VerdictTone }
export interface BalanceRow { title: string; balance: RunBalance }
export interface Provenance { label: string; status: DataStatus }

export type AnswerView =
  | { kind: "empty" }
  | { kind: "invalid"; issues: IntegrityIssue[]; balances: BalanceRow[]; recoveryLabel: string; horizonLabel: string }
  | { kind: "valid"; verdict: Verdict; balances: BalanceRow[]; horizonLabel: string; provenance: Provenance[]; showDeltas: true };

/** Veredicto en una frase, solo con cifras del modelo. */
export function verdict(c: ComparisonResult): Verdict {
  const pct = fmt(Math.abs(c.delta_delay_pct));
  const perTrip = c.proposal.avg_delay_per_trip_min - c.base.avg_delay_per_trip_min;
  const min = fmt(Math.abs(perTrip), 2);
  if (c.delta_delay_veh_min > 0) return { text: `Empeora: cada viaje pierde ${min} min más (+${pct} %).`, good: false, tone: "bad" };
  const delay = c.delta_delay_veh_min < 0 ? `La demora total baja ${pct} %` : "La demora total se mantiene";
  if (c.proposal_rejected_for_spillover) return { text: `${delay}, pero hay traslado de cola o más derrame. Revisa los tramos señalados.`, good: false, tone: "warn" };
  if (c.spillover_alerts.length > 0) return { text: `${delay}, con aumentos de cola en algunos tramos.`, good: false, tone: "warn" };
  return { text: `${delay}. Sin alertas nuevas de cola con esta carga.`, good: true, tone: "good" };
}

/** Rótulo de las cifras finales: no cambian con el reloj del mapa. */
export const horizonLabel = (c: ComparisonResult) => `Resultado del horizonte completo (${fmt(c.base.horizon_s, 0)} s)`;

export const PROVENANCE: Provenance[] = [
  { label: "Resultado de simulación", status: SIMULATION_STATUS },
  { label: "Demanda y ocupación", status: DEMAND_STATUS },
];

export function answerView(comparisons: ComparisonResult[], selected: number, integrity: ComparisonIntegrity): AnswerView {
  if (comparisons.length === 0) return { kind: "empty" };
  const c = comparisons[Math.min(Math.max(selected, 0), comparisons.length - 1)];
  const balances: BalanceRow[] = [
    { title: "Sin cambio (Base)", balance: runBalance(c.base) },
    { title: "Con cambio (Propuesta)", balance: runBalance(c.proposal) },
  ];
  if (!integrity.valid) return { kind: "invalid", issues: integrity.issues, balances, recoveryLabel: "Volver a simular", horizonLabel: horizonLabel(c) };
  return { kind: "valid", verdict: verdict(c), balances, horizonLabel: horizonLabel(c), provenance: PROVENANCE, showDeltas: true };
}

/** Una línea para el balance: «Mismos N viajes en ambos» solo si ambas corridas cuadran y piden lo mismo; si no, alerta y se despliega solo. */
export interface BalanceSummary { ok: boolean; text: string }
export function balanceSummary(rows: BalanceRow[]): BalanceSummary {
  const same = rows.length > 0 && rows.every((r) => r.balance.ok && r.balance.requested === rows[0].balance.requested);
  if (same) return { ok: true, text: `Mismos ${fmt(rows[0].balance.requested, 0)} viajes en ambos` };
  return { ok: false, text: "Los viajes de Base y Propuesta no cuadran" };
}

export const OPTIMIZED_NOTICE = "Con la propuesta optimizada solo se muestra la carga elegida; vuelve a simular para ver las demás cargas.";
/** Tras optimizar, la lista queda con la comparación del optimizador (una sola carga): se avisa para que no parezcan haber desaparecido las otras. */
export function optimizedNotice(comparisons: ComparisonResult[], optimized: ComparisonResult | null | undefined): string | null {
  return optimized && comparisons.length === 1 && comparisons[0] === optimized ? OPTIMIZED_NOTICE : null;
}
