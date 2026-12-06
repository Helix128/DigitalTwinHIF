import type { OptionCandidate } from "../domain/options";
import type { CaseDetail } from "../domain/types";
import type { Accepted } from "./ports";

/** Ajustes que equivalen a una opción: lista aplicable, o la razón (en lenguaje llano) de que no se pueda convertir. */
export type OptionAdjustments = { ok: true; accepted: Accepted[] } | { ok: false; reason: string };

interface RawPlan { intersection_id?: string; offset_s?: number; phases?: { id: string; green_s?: number }[] }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Escalonar mueve personas de hora y su desplazamiento suma a la demora: cargarlo como supuesto lo haría gratis. */
export const STAGGER_REASON = "Esta opción mueve personas de hora; no es un supuesto del caso y no se carga en Ajustar. Se evalúa solo aquí, con su costo de desplazamiento.";
export const OPTION_REASON = "Opción cargada como propuesta desde Opciones (no es una medida aprobada).";

/**
 * Convierte el borrador de una opción (verdes, desfases y pistas) en ajustes de supuestos, que la API existente
 * valida y aplica. Se omite lo que ya coincide con el caso actual. Función pura: sin red ni DOM.
 */
export function adjustmentsFromOption(option: OptionCandidate, detail: CaseDetail | null): OptionAdjustments {
  const patch = isObj(option.proposal_patch) ? option.proposal_patch : {};
  const plans = ((detail?.base_plans ?? []) as RawPlan[]).filter((p) => !!p && typeof p === "object");
  const links = detail?.network.links ?? [];
  const out: Accepted[] = [];
  const add = (parametro: string, valor: number) => out.push({ parametro, valor_sugerido: valor, razonamiento: OPTION_REASON, citas: [], confianza: "baja", source: "ia" });
  let declared = 0;

  for (const s of list(patch.signal_overrides)) {
    const iid = s.intersection_id, ph = s.phase_id, g = num(s.green_s);
    if (typeof iid !== "string" || typeof ph !== "string" || g === null) continue;
    declared++;
    const cur = plans.find((p) => p.intersection_id === iid)?.phases?.find((x) => x.id === ph)?.green_s;
    if (cur !== g) add(`signal_plans.${iid}.phases.${ph}.green_s`, g);
  }
  const offsets = isObj(patch.offset_overrides) ? patch.offset_overrides : {};
  for (const [iid, raw] of Object.entries(offsets)) {
    const off = num(raw);
    if (off === null) continue;
    declared++;
    if (plans.find((p) => p.intersection_id === iid)?.offset_s !== off) add(`signal_plans.${iid}.offset_s`, off);
  }
  for (const l of list(patch.lane_overrides)) {
    const id = l.link_id, lanes = num(l.lanes), sat = num(l.saturation_flow_vph);
    if (typeof id !== "string") continue;
    const cur = links.find((k) => k.id === id);
    if (lanes !== null) { declared++; if (cur?.lanes !== lanes) add(`links.${id}.lanes`, lanes); }
    if (sat !== null) { declared++; if (cur?.saturation_flow_vph !== sat) add(`links.${id}.saturation_flow_vph`, sat); }
  }

  const staggers = isObj(patch.stagger_overrides) ? Object.keys(patch.stagger_overrides).length : 0;
  if (out.length > 0) return { ok: true, accepted: out };
  if (staggers > 0) return { ok: false, reason: STAGGER_REASON };
  if (declared > 0) return { ok: false, reason: "Esta opción ya coincide con la red actual: no hay nada que cambiar." };
  return { ok: false, reason: option.origin === "baseline" ? "Es la situación actual: no tiene ajustes que cargar." : "Esta opción no cambia semáforos ni pistas, así que no se puede simular aquí." };
}
