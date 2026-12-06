import type { OptionCandidate, OptionCriterion, OptionsEvaluation, WeightKey } from "../domain/options";

/** Orden de lectura de criterios (movilidad primero). Claves fuera de la lista se ignoran. */
export const CRITERIA_ORDER = ["mobility", "hospital_access", "exposed_population", "capex", "social_time_cost", "social_regulatory_risk"] as const;
export const WEIGHT_KEYS: readonly WeightKey[] = ["mobility", "hospital_access", "exposed_population", "capex"];

const nf = (v: number, max = 2) => v.toLocaleString("es-CL", { maximumFractionDigits: max });

export interface OrderedOptions {
  front: OptionCandidate[];
  dominated: { option: OptionCandidate; by: OptionCandidate[] }[];
}

/** Frente Pareto primero (con ranking si existe; si no, el orden del servidor); las dominadas aparte, con quién las domina. */
export function orderOptions(r: OptionsEvaluation): OrderedOptions {
  const byId = new Map(r.candidates.map((c) => [c.id, c]));
  const rank = new Map((r.ranking ?? []).map((id, i) => [id, i]));
  const front = r.front.map((id) => byId.get(id)).filter((c): c is OptionCandidate => !!c)
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (rank.get(a.c.id) ?? 1e9) - (rank.get(b.c.id) ?? 1e9) || a.i - b.i).map((x) => x.c);
  const inFront = new Set(front.map((c) => c.id));
  const dominated = r.candidates.filter((c) => !inFront.has(c.id)).map((option) => ({
    option, by: (r.dominated[option.id] ?? []).map((id) => byId.get(id)).filter((c): c is OptionCandidate => !!c),
  }));
  return { front, dominated };
}

export type CriterionView =
  | { kind: "none"; label: string; status: OptionCriterion["status"]; reason: string }
  | { kind: "value"; label: string; status: OptionCriterion["status"]; value: string; range: string | null; notes: string[]; noWorks: boolean }
  | { kind: "counts"; label: string; status: OptionCriterion["status"]; rows: { kind: string; events: number; declared: number }[]; total: number };

/** Valor + unidad (+ rango P25–P75). capex nulo es «sin comparables», jamás 0 (solo la reprogramación sin obra trae 0 como `supuesto`, con su nota en `notes`); el riesgo regulatorio son conteos, jamás un índice. */
export function criterionView(c: OptionCriterion, noneText = c.key === "capex" ? "sin comparables" : "dato no disponible"): CriterionView {
  if (c.key === "social_regulatory_risk") {
    const rows = riskCounts(c);
    return { kind: "counts", label: c.label, status: c.status, rows, total: rows.reduce((a, r) => a + r.events, 0) };
  }
  if (c.value === null || c.value === undefined) return { kind: "none", label: c.label, status: c.status, reason: noneText };
  const range = c.range && !(c.range.low === c.range.high) ? `${nf(c.range.low)} – ${nf(c.range.high)} ${c.unit}` : null;
  const noWorks = c.key === "capex" && c.detail?.no_works_assumed === true;
  return { kind: "value", label: c.label, status: c.status, value: `${nf(c.value)} ${c.unit}`, range, notes: noWorks ? (c.notes ?? []) : [], noWorks };
}

/** Conteos por tipo de evento publicado, de mayor a menor. */
export function riskCounts(c: OptionCriterion): { kind: string; events: number; declared: number }[] {
  const raw = (c.detail?.counts_by_kind ?? {}) as Record<string, { events?: number; declared_count?: number }>;
  return Object.entries(raw).map(([kind, v]) => ({ kind, events: v.events ?? 0, declared: v.declared_count ?? 0 }))
    .sort((a, b) => b.events - a.events || a.kind.localeCompare(b.kind));
}

export interface RiskCase { id: string; name: string; comuna: string; distanceM: number | null; links: { label: string; url: string }[] }
const safeUrl = (u: unknown): string | null => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : null);

/** Casos cercanos del criterio de riesgo con sus enlaces oficiales (solo http/https). */
export function riskCases(c: OptionCriterion): RiskCase[] {
  const cases = (c.detail?.cases ?? []) as { id: string; name: string; comuna?: string; distance_m?: number | null;
    events?: { description?: string; kind?: string; url?: string }[]; reported_effects?: { description?: string; url?: string }[] }[];
  return cases.map((k) => {
    const links: { label: string; url: string }[] = [];
    const seen = new Set<string>();
    for (const e of k.events ?? []) { const u = safeUrl(e.url); if (u && !seen.has(u)) { seen.add(u); links.push({ label: e.description || e.kind || u, url: u }); } }
    for (const e of k.reported_effects ?? []) { const u = safeUrl(e.url); if (u && !seen.has(u)) { seen.add(u); links.push({ label: e.description || u, url: u }); } }
    return { id: k.id, name: k.name, comuna: k.comuna ?? "", distanceM: k.distance_m ?? null, links };
  });
}

export interface MobilityView { requested: number; completed: number; pending: number; consistent: boolean; transfer: boolean; alerts: { link: string; reason: string }[] }
/** Viajes de la movilidad (completados + pendientes = solicitados) y aviso de traslado de fila. null si falta el detalle. */
export function mobilityView(c: OptionCriterion | undefined): MobilityView | null {
  const d = c?.detail as Record<string, unknown> | undefined;
  if (!d || typeof d.requested_trips !== "number") return null;
  const completed = Number(d.completed_trips ?? 0), pending = Number(d.pending_trips ?? 0), requested = d.requested_trips;
  const alerts = ((d.spillover_alerts ?? []) as { link_name?: string; link_id?: string; reason?: string }[])
    .map((a) => ({ link: a.link_name || a.link_id || "", reason: a.reason ?? "" }));
  return { requested, completed, pending, consistent: Math.round(completed + pending) === Math.round(requested), transfer: d.queue_transfer === true || alerts.length > 0, alerts };
}

export const formatTrips = (n: number) => nf(n, 0);

/** Criterios de un candidato en orden de lectura, solo los presentes. */
export function criteriaOf(c: OptionCandidate): OptionCriterion[] {
  return CRITERIA_ORDER.map((k) => c.criteria[k]).filter((x): x is OptionCriterion => !!x);
}

/** Pesos escritos por el usuario: vacío = sin peso. Devuelve null si no hay ninguno; error si hay valores inválidos (negativos o no numéricos). */
export function parseWeights(drafts: Partial<Record<WeightKey, string>>): { weights: Record<string, number> | null; errors: Partial<Record<WeightKey, string>> } {
  const weights: Record<string, number> = {};
  const errors: Partial<Record<WeightKey, string>> = {};
  for (const k of WEIGHT_KEYS) {
    const raw = drafts[k]?.trim();
    if (!raw) continue;
    const n = Number(raw.replace(",", "."));
    if (!Number.isFinite(n) || n < 0) errors[k] = "Ingresa un número mayor o igual a 0.";
    else if (n > 0) weights[k] = n;
  }
  const has = Object.keys(weights).length > 0;
  if (!has && Object.keys(errors).length === 0 && WEIGHT_KEYS.some((k) => drafts[k]?.trim())) errors.mobility = "Al menos un peso debe ser mayor que 0.";
  return { weights: has && Object.keys(errors).length === 0 ? weights : null, errors };
}

/** Claves descartadas del análisis (axes_dropped) como pares clave–razón, en orden estable. */
export const droppedAxes = (r: OptionsEvaluation): { key: string; reason: string }[] =>
  Object.entries(r.axes_dropped).map(([key, reason]) => ({ key, reason })).sort((a, b) => a.key.localeCompare(b.key));

/** Nombre corto de las intervenciones de una opción. */
export function interventionLabels(c: OptionCandidate): string[] {
  return c.interventions.map((iv) => {
    const type = typeof iv.type === "string" ? iv.type.replace(/_/g, " ") : "intervención";
    const text = typeof iv.description === "string" && iv.description.trim() ? iv.description.trim() : type;
    const q = typeof iv.quantity === "number" && iv.quantity !== 1 ? ` (×${nf(iv.quantity)})` : "";
    return `${text}${q}`;
  });
}
