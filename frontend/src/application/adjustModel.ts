import type { AssumptionOverride, AssumptionSpec, CaseDetail, OptimizeResult } from "../domain/types";
import { describeParam } from "./paramLabels";

/** Tipos de elemento vial editables. Cada uno sale de los parámetros del catálogo, nunca de un caso fijo. */
export type ElementGroup = "intersections" | "links" | "demand";
export const GROUP_ORDER: ElementGroup[] = ["intersections", "links", "demand"];

interface RawPlan { id: string; intersection_id?: string; cycle_s?: number; offset_s?: number; phases?: { id: string; name?: string; green_s?: number }[] }
const plansOf = (d: CaseDetail | null) => ((d?.base_plans ?? []) as RawPlan[]).filter((p) => p && typeof p.id === "string");

export interface AdjustElement {
  key: string;
  group: ElementGroup;
  /** Nombre legible (calle, intersección, acceso). */
  name: string;
  /** Tramo asociado: permite resaltarlo en el mapa. Solo en «Calles y pistas». */
  linkId?: string;
  specs: AssumptionSpec[];
}
export interface AdjustGroup { group: ElementGroup; elements: AdjustElement[]; paramCount: number }
export interface AdjustModel { groups: AdjustGroup[]; readOnly: AssumptionSpec[] }

const sig = /^signal_plans\.([^.]+)\./;
const lnk = /^links\.([^.]+)\./;
const dem = /^demand\.[^.]+\.(?:flows|stagger_min)\[([^\]:]+)(?::[^\]]*)?\]$/;

/** Función pura: de dónde viene el parámetro (grupo + clave de elemento + nombre) o null si el modelo no lo simula como elemento vial. */
function classify(spec: AssumptionSpec, d: CaseDetail | null): { group: ElementGroup; key: string; name: string; linkId?: string } | null {
  const p = spec.parametro;
  let m = sig.exec(p);
  if (m) {
    const plan = plansOf(d).find((x) => x.id === m![1]);
    const iid = plan?.intersection_id ?? m[1];
    return { group: "intersections", key: iid, name: d?.network.intersections.find((i) => i.id === iid)?.name ?? iid };
  }
  m = lnk.exec(p);
  if (m) return { group: "links", key: m[1], name: d?.network.links.find((l) => l.id === m![1])?.name ?? m[1], linkId: m[1] };
  m = dem.exec(p);
  if (m) return { group: "demand", key: `acceso:${m[1]}`, name: `Entrada por ${d?.network.links.find((l) => l.id === m![1])?.name ?? m[1]}` };
  if (p.startsWith("occupancy.")) return { group: "demand", key: "ocupacion", name: "Personas por vehículo" };
  if (p.startsWith("pce.")) return { group: "demand", key: "peso", name: "Peso de cada vehículo" };
  return null;
}

/** Agrupa el catálogo por elemento vial. Un grupo sin parámetros no existe; lo que el modelo no simula queda en `readOnly`. */
export function buildAdjustModel(specs: AssumptionSpec[], d: CaseDetail | null): AdjustModel {
  const byGroup = new Map<ElementGroup, Map<string, AdjustElement>>();
  const readOnly: AssumptionSpec[] = [];
  for (const s of specs) {
    const c = classify(s, d);
    if (!c) { readOnly.push(s); continue; }
    const g = byGroup.get(c.group) ?? new Map<string, AdjustElement>();
    const el = g.get(c.key) ?? { key: c.key, group: c.group, name: c.name, linkId: c.linkId, specs: [] };
    el.specs.push(s);
    g.set(c.key, el);
    byGroup.set(c.group, g);
  }
  const groups = GROUP_ORDER.filter((k) => byGroup.has(k)).map((group) => {
    const elements = [...byGroup.get(group)!.values()];
    return { group, elements, paramCount: elements.reduce((a, e) => a + e.specs.length, 0) };
  });
  return { groups, readOnly };
}

/** Intersecciones con semáforo modelado: al menos un plan con fases. */
export const hasSignalPlans = (d: CaseDetail | null): boolean => plansOf(d).some((p) => (p.phases?.length ?? 0) > 0);

/** Selección coordinada: un tramo elegido en el mapa enfoca su editor en «Calles y pistas» si existe. */
export function focusForLink(model: AdjustModel, linkId: string | null): { group: ElementGroup; key: string } | null {
  if (!linkId) return null;
  const el = model.groups.find((g) => g.group === "links")?.elements.find((e) => e.linkId === linkId);
  return el ? { group: "links", key: el.key } : null;
}

/** Elemento al que pertenece un parámetro (para «Editar» desde un supuesto ya ajustado). */
export function focusForParam(model: AdjustModel, parametro: string): { group: ElementGroup; key: string } | null {
  for (const g of model.groups) for (const e of g.elements) if (e.specs.some((s) => s.parametro === parametro)) return { group: g.group, key: e.key };
  return null;
}

/** Nombre legible de un parámetro con el contexto completo (para listas planas, chips y avisos). */
export function describeManualParam(parametro: string, d: CaseDetail | null): string {
  const m = /^links\.([^.]+)\.lanes$/.exec(parametro);
  if (m) return `Pistas en ${d?.network.links.find((l) => l.id === m[1])?.name ?? m[1]}`;
  return describeParam(parametro, d);
}

const MODE: Record<string, string> = { auto: "Autos", bus: "Buses", camion: "Camiones", moto: "Motos", bicicleta: "Bicicletas" };

/** Etiqueta corta de un parámetro dentro del editor de su elemento (el nombre del elemento ya está en el encabezado). */
export function shortParamLabel(spec: AssumptionSpec, d: CaseDetail | null): string {
  const p = spec.parametro;
  let m = /^signal_plans\.([^.]+)\.(?:phases\.([^.]+)\.)?(green_s|yellow_s|all_red_s|lost_time_s|offset_s)$/.exec(p);
  if (m) {
    const plan = plansOf(d).find((x) => x.id === m![1]);
    const phase = m[2] ? plan?.phases?.find((x) => x.id === m![2])?.name ?? m[2] : null;
    const what = { green_s: "Verde", yellow_s: "Amarillo", all_red_s: "Todo rojo", lost_time_s: "Tiempo perdido al partir", offset_s: "Desfase" }[m[3] as "green_s"];
    return phase ? `${what} · ${phase}` : what;
  }
  m = /^links\.[^.]+\.(lanes|saturation_flow_vph|free_flow_speed_kmh|window_loss_pct|window_start_s|window_end_s)$/.exec(p);
  if (m) return { lanes: "Pistas", saturation_flow_vph: "Flujo de saturación", free_flow_speed_kmh: "Velocidad libre", window_loss_pct: "Pérdida de capacidad en la ventana", window_start_s: "Inicio de la ventana", window_end_s: "Fin de la ventana (0 = todo el horizonte)" }[m[1] as "lanes"];
  if (/^demand\.[^.]+\.stagger_min\[[^\]]+\]$/.test(p)) return "Dispersión de las salidas";
  m = /^demand\.[^.]+\.flows\[[^\]:]+(?::([^\]]*))?\]$/.exec(p);
  if (m) return `${m[1] ? MODE[m[1]] ?? m[1] : "Autos"} por hora`;
  m = /^occupancy\.(.+)$/.exec(p);
  if (m) return `Personas por ${m[1] === "auto" ? "auto" : m[1].startsWith("bus") ? "bus" : m[1]}`;
  m = /^pce\.(.+)$/.exec(p);
  if (m) return `Peso de un ${m[1] === "auto" ? "auto" : m[1].startsWith("bus") ? "bus" : m[1]} (en autos)`;
  return describeManualParam(p, d);
}

export interface DraftChange { spec: AssumptionSpec; value: number }
export interface DraftParse { valid: DraftChange[]; errors: Record<string, string> }
const n2 = (v: number) => v.toLocaleString("es-CL", { maximumFractionDigits: 2 });

/** Valida los borradores de edición contra límites y enteros del catálogo. Vacío = sin cambio; error por parámetro. */
export function parseDrafts(specs: AssumptionSpec[], drafts: Record<string, string>): DraftParse {
  const valid: DraftChange[] = [];
  const errors: Record<string, string> = {};
  for (const spec of specs) {
    const raw = drafts[spec.parametro];
    if (raw === undefined || raw.trim() === "") continue;
    const num = Number(raw.replace(",", "."));
    if (!Number.isFinite(num)) { errors[spec.parametro] = "Ingresa un número válido."; continue; }
    const val = spec.entero ? Math.round(num) : num;
    if (val < spec.limites[0] || val > spec.limites[1]) { errors[spec.parametro] = `Debe estar entre ${n2(spec.limites[0])} y ${n2(spec.limites[1])} ${spec.unidad}.`; continue; }
    if (Math.abs(val - spec.valor_actual) > 1e-6) valid.push({ spec, value: val });
  }
  return { valid, errors };
}

/** Cuántos parámetros de un elemento tienen un cambio pendiente (borrador distinto del valor actual). */
export function dirtyCount(el: AdjustElement, drafts: Record<string, string>): number {
  return el.specs.filter((s) => { const r = drafts[s.parametro]; return r !== undefined && r.trim() !== "" && Number(r.replace(",", ".")) !== s.valor_actual; }).length;
}

export interface OverrideChip { parametro: string; label: string; value: string; unit: string; status: AssumptionOverride["status"]; manual: boolean }
/** Supuestos ya ajustados del proyecto, como datos de chip (parámetro, valor, procedencia). */
export function overrideChips(overrides: AssumptionOverride[], d: CaseDetail | null): OverrideChip[] {
  return overrides.map((o) => ({ parametro: o.parametro, label: describeManualParam(o.parametro, d), value: n2(o.valor), unit: o.unidad, status: o.status, manual: o.source === "manual" }));
}

interface BasePlan { intersection_id: string; offset_s: number; phases: { id: string; name: string; green_s: number }[] }
/** Cambios del plan en frases: «Verde de Av. X: 42 → 48 s». Solo cambios reales respecto del plan base. */
export function planSentences(detail: CaseDetail, r: OptimizeResult): string[] {
  const plans = detail.base_plans as BasePlan[];
  const out: string[] = [];
  for (const o of r.best_proposal.signal_overrides) {
    const ph = plans.find((p) => p.intersection_id === o.intersection_id)?.phases.find((x) => x.id === o.phase_id);
    if (!ph || ph.green_s === o.green_s) continue;
    out.push(`${ph.name}: ${ph.green_s} → ${o.green_s} s`);
  }
  for (const [iid, off] of Object.entries(r.best_proposal.offset_overrides)) {
    const base = plans.find((p) => p.intersection_id === iid)?.offset_s;
    const name = detail.network.intersections.find((i) => i.id === iid)?.name ?? iid;
    if (base !== off) out.push(`Desfase en ${name}: ${base ?? "?"} → ${off} s`);
  }
  return out;
}

/** Catálogo local cuando el servidor no expone GET /api/projects/{id}/assumptions: se deriva de los planes y la red del caso. */
export function deriveAssumptionsFromDetail(detail: CaseDetail | null): AssumptionSpec[] {
  if (!detail) return [];
  const out: AssumptionSpec[] = [];
  for (const plan of plansOf(detail)) {
    for (const ph of plan.phases ?? []) {
      if (typeof ph.green_s === "number") out.push({ parametro: `signal_plans.${plan.id}.phases.${ph.id}.green_s`, valor_actual: ph.green_s, unidad: "s", limites: [5, 180], descripcion: `Verde de '${ph.name ?? ph.id}'`, entero: true });
    }
    if (typeof plan.offset_s === "number") {
      const cyc = typeof plan.cycle_s === "number" && plan.cycle_s > 0 ? plan.cycle_s : 120;
      out.push({ parametro: `signal_plans.${plan.id}.offset_s`, valor_actual: plan.offset_s, unidad: "s", limites: [0, Math.max(cyc - 1, 0)], descripcion: `Desfase del plan en ${plan.intersection_id ?? plan.id}`, entero: true });
    }
  }
  for (const lk of detail.network.links) {
    out.push({ parametro: `links.${lk.id}.lanes`, valor_actual: lk.lanes, unidad: "pistas", limites: [1, 6], descripcion: `Pistas en '${lk.name}'`, entero: true });
    if (lk.lanes >= 1) out.push({ parametro: `links.${lk.id}.saturation_flow_vph`, valor_actual: lk.saturation_flow_vph, unidad: "veh/h", limites: [900 * lk.lanes, 2200 * lk.lanes], descripcion: `Flujo de saturación de '${lk.name}'` });
    out.push({ parametro: `links.${lk.id}.free_flow_speed_kmh`, valor_actual: lk.free_flow_speed_kmh, unidad: "km/h", limites: [10, 80], descripcion: `Velocidad libre de '${lk.name}'` });
  }
  return out;
}
