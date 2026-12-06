/** Fixtures de la línea A: caso mínimo y comparaciones inválidas (sin tocar fixtures.ts). */
import type { CaseDetail, ComparisonResult } from "../domain/types";
import { comparison, run } from "./fixtures";

export const detail = (over: Partial<CaseDetail> = {}): CaseDetail => ({
  id: "costanera_nueva_tajamar", name: "Costanera", scenario_role: "escenario 1", summary: "Resumen de prueba",
  demand_profiles: [], evidence: [], data_gaps: [], default_proposal: null, ...over,
}) as unknown as CaseDetail;

export const validComparisons = (): ComparisonResult[] => [comparison()];
/** Base y propuesta con huellas de demanda distintas. */
export const mismatchedDemand = (): ComparisonResult[] => [comparison({ proposal: run({ scenario_label: "propuesta", demand_fingerprint: "fp-2" }) })];
/** Balance de viajes que no cuadra en la propuesta. */
export const unbalanced = (): ComparisonResult[] => [comparison({ proposal: run({ scenario_label: "propuesta", completed_trips: 1700 }) })];
