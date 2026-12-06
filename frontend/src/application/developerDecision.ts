/**
 * Decisión para el desarrollador inmobiliario: arma la petición a POST /api/developer/decision y rotula la respuesta.
 * Puro (sin DOM ni red). La recomendación es «según los supuestos»; nunca una aprobación.
 */
import type { ComparisonResult, DelayVpnRequest, DeveloperChoice, DeveloperDecision, DeveloperDecisionRequest } from "../domain/types";

export const DECISION_CHOICES: { key: DeveloperChoice; label: string; hint: string }[] = [
  { key: "avanzar", label: "Avanzar", hint: "Seguir con el proyecto como está." },
  { key: "redisenar", label: "Rediseñar", hint: "Ajustar el proyecto antes de seguir." },
  { key: "encargar_estudio", label: "Encargar estudio", hint: "Falta información que cambia la decisión." },
];

export const choiceLabel = (c: DeveloperChoice): string => DECISION_CHOICES.find((x) => x.key === c)?.label ?? c;

/** Frase de la elección: siempre condicionada a los supuestos. */
export const choiceSentence = (c: DeveloperChoice): string => `Según los supuestos, conviene ${choiceLabel(c).toLowerCase()}.`;

/** Derrame de la última simulación Base vs Propuesta del caso; null si no hay simulación vigente de este caso. */
export function spilloverFlag(comparisons: ComparisonResult[], caseId: string | null, selected: number): boolean | null {
  const own = comparisons.filter((c) => c.case_id === caseId);
  if (!caseId || own.length === 0) return null;
  const c = own[Math.min(Math.max(selected, 0), own.length - 1)];
  return c.proposal_rejected_for_spillover || c.spillover_alerts.length > 0;
}

export function buildDecisionRequest(i: {
  caseId: string; vpnReq: DelayVpnRequest | null; comparisons: ComparisonResult[]; selected: number; redesignLossPct: number | null;
}): DeveloperDecisionRequest {
  return {
    case_id: i.caseId,
    vpn: i.vpnReq,
    spillover: spilloverFlag(i.comparisons, i.caseId, i.selected),
    umbrales: i.redesignLossPct === null ? null : { redesign_loss_pct: i.redesignLossPct },
  };
}

/** Texto del umbral numérico editable: vacío o inválido = sin umbral propio (usa el del backend). */
export function parseThreshold(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Umbral de rediseño que informó el backend (para prellenar el campo), si lo hay. */
export function backendRedesignThreshold(d: DeveloperDecision | null): number | null {
  const u = d?.umbrales.find((x) => /redise|redesign/i.test(x.nombre) && Number.isFinite(Number(x.valor)));
  return u ? Number(u.valor) : null;
}

/** Líneas para el informe ejecutivo (recomendación, condicionantes y brechas), con procedencia. */
export function decisionBriefLines(d: DeveloperDecision) {
  return {
    headline: `${choiceSentence(d.decision)} Recomendación según supuestos, no una aprobación. ${d.titular}`,
    reasons: d.razones.map((r) => `[${r.estatus}] ${r.texto}`),
    conditions: d.condicionantes.map((c) =>
      `${c.proyecto}: ${c.pendiente} · autoriza ${c.autoridad} (${c.resolucion}, ${c.estado}) · [publicado] ${c.fuente_url}`),
    gaps: d.brechas.map((g) => `${g.cambia_decision ? "[cambia la decisión] " : ""}${g.texto}`),
  };
}
