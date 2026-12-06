/**
 * Executive Brief: arma un documento solo con el estado real de la app (respuestas de la API).
 * Puro (sin DOM ni red). Cualquier dato ausente se declara como ausente; nunca se rellena.
 */
import type {
  CaseDetail, ComparisonResult, DelayVpnRequest, DelayVpnResponse, DeveloperDecision, EvidenceRecord, ProposalPatch, SimulationRunResult,
} from "../domain/types";
import { assessAll, type IntegrityIssue } from "../domain/comparisonIntegrity";
import { fmt, occupancyNoteLabel } from "./labels";
import { linkLabel } from "./linkName";
import { decisionBriefLines } from "./developerDecision";
import { spillLine } from "./spillSummary";
import { CONTEXT_LAYER_KEYS, CONTEXT_LAYER_LABEL, type ContextLayers } from "./contextLayers";

export interface BriefInput {
  detail: CaseDetail;
  comparisons: ComparisonResult[];
  selected: number;
  evidence: EvidenceRecord[];
  vpn: DelayVpnResponse | null;
  vpnUsedReq: DelayVpnRequest | null;
  usedProposal: string;
  usedPatch: ProposalPatch | null;
  generatedAt: Date;
  /** Capas geoespaciales Pass 1 cargadas en la sesión (opcional). */
  layers?: ContextLayers;
  /** Recomendación del desarrollador (pestaña Decisión), si ya se calculó en la sesión. */
  decision?: DeveloperDecision | null;
}

type Cell = string;
type Block =
  | { k: "h"; level: 1 | 2 | 3; text: string }
  | { k: "p"; text: string; tone?: "alert" | "ok" | "note" }
  | { k: "list"; items: string[] }
  | { k: "table"; head: Cell[]; rows: Cell[][] };

export type ExportState =
  | { allowed: true }
  | { allowed: false; reason: string; issues: IntegrityIssue[] };

/** Única puerta de exportación: sin comparación íntegra (misma demanda y balance) no hay informe, veredicto ni deltas. */
export function exportState(detail: CaseDetail | null, comparisons: ComparisonResult[]): ExportState {
  if (!detail) return { allowed: false, reason: "Elige un caso o proyecto para poder exportar el informe.", issues: [] };
  if (comparisons.length === 0) return { allowed: false, reason: "Ejecuta una simulación para poder exportar el informe.", issues: [] };
  const foreign = comparisons.filter((c) => c.case_id !== detail.id);
  if (foreign.length) return { allowed: false, reason: "Los resultados mostrados son de otro caso: vuelve a simular este caso para exportar.", issues: [] };
  const integrity = assessAll(comparisons);
  if (!integrity.valid) {
    return { allowed: false, reason: `La comparación no es válida, así que no se puede exportar: ${integrity.issues[0]?.message ?? "revisa los datos"}${integrity.issues.length > 1 ? ` (y ${integrity.issues.length - 1} problema(s) más)` : ""} Vuelve a simular.`, issues: integrity.issues };
  }
  return { allowed: true };
}

const num = (n: number, d = 1) => (Number.isFinite(n) ? fmt(n, d) : "n/d");
const sign = (n: number, d = 1) => (Number.isFinite(n) ? `${n > 0 ? "+" : ""}${fmt(n, d)}` : "n/d");
const pct = (n: number) => (Number.isFinite(n) ? `${sign(n)} %` : "n/d (base 0)");
const cachedLabel = (c: boolean | undefined) => (c === undefined ? "no informado" : c ? "cached" : "en vivo");
/** Misma demanda = mismo fingerprint y mismos solicitados (AGENTS.md: comparar con exactamente los mismos viajes). */
const sameDemand = (c: ComparisonResult) =>
  c.base.demand_fingerprint === c.proposal.demand_fingerprint && c.base.requested_trips === c.proposal.requested_trips;

function balance(r: SimulationRunResult) {
  const sum = r.completed_trips + r.pending_in_network + r.pending_external;
  return { sum, ok: sum === r.requested_trips };
}
const balanceText = (r: SimulationRunResult) => {
  const { sum, ok } = balance(r);
  return `${fmt(r.completed_trips, 0)} + ${fmt(r.pending_in_network, 0)} + ${fmt(r.pending_external, 0)} = ${fmt(sum, 0)} ${ok ? "=" : "≠"} ${fmt(r.requested_trips, 0)} ${ok ? "✓" : "✗ NO CUADRA"}`;
};
const alerted = (c: ComparisonResult) => c.proposal_rejected_for_spillover || c.spillover_alerts.length > 0;
const stateLabel = (c: ComparisonResult) =>
  c.proposal_rejected_for_spillover ? "rechazada (derrame)" : c.spillover_alerts.length ? "con alertas de traslado" : "sin alertas";

export function buildBriefBlocks(i: BriefInput): Block[] {
  const { detail: d } = i;
  const b: Block[] = [];
  // Red de seguridad: nunca mezclar resultados de otro caso en el brief.
  const foreign = i.comparisons.filter((c) => c.case_id !== d.id);
  const gate = exportState(d, i.comparisons);
  // Defensa en profundidad: con integridad inválida no se muestran KPIs, deltas, alertas ni recomendación.
  const comparisons = foreign.length || !gate.allowed ? [] : i.comparisons;
  const patch = i.usedPatch ?? d.default_proposal;
  b.push({ k: "h", level: 1, text: `Informe de la simulación · ${d.name}` });
  b.push({ k: "list", items: [
    `Caso: ${d.id} (${d.scenario_role})`,
    `Generado: ${i.generatedAt.toISOString()} desde Remus, impulsado por Karp (estado actual de la sesión)`,
    `Propuesta simulada: ${i.usedProposal}${patch ? ` — "${patch.name}"` : ""}`,
  ] });
  b.push({ k: "p", text: d.summary });
  const statuses = [...new Set(d.demand_profiles.map((p) => p.data_status))].join("/") || "no informado";
  b.push({ k: "p", tone: "note", text:
    `Las cifras de simulación son estimadas (salida de un modelo; demanda: ${statuses}), no resultados observados. ` +
    "La propuesta es un escenario en evaluación, no una medida aprobada." });
  if (foreign.length) b.push({ k: "p", tone: "alert", text:
    `⚠ Se descartaron resultados de simulación de otro caso (${[...new Set(foreign.map((c) => c.case_id))].join(", ")}): vuelve a simular este caso.` });

  // 1. KPIs
  b.push({ k: "h", level: 2, text: "1. KPIs Base vs Propuesta" });
  if (comparisons.length === 0) {
    b.push({ k: "p", tone: "alert", text: !gate.allowed && i.comparisons.length > 0
      ? `Comparación no válida: no se informan KPIs, deltas ni recomendación. ${gate.reason}`
      : "Sin simulación ejecutada en esta sesión: no hay KPIs que informar." });
    if (!gate.allowed) for (const x of gate.issues) b.push({ k: "p", tone: "alert", text: x.message });
  } else {
    const c = comparisons[Math.min(i.selected, comparisons.length - 1)];
    const prof = d.demand_profiles.find((p) => p.label === c.demand_label);
    b.push({ k: "p", text: `Carga mostrada: ${c.demand_label} · horizonte ${fmt(c.base.horizon_s, 0)} s · dt ${fmt(c.base.dt_s, 0)} s · estado de la demanda: ${prof?.data_status ?? "no informado"}` });
    const allSame = comparisons.every(sameDemand);
    b.push(allSame
      ? { k: "p", tone: "ok", text: "Base y propuesta usan la misma demanda en todas las cargas (mismo demand_fingerprint y mismos viajes solicitados)." }
      : { k: "p", tone: "alert", text: "⚠ Base y propuesta NO comparten la misma demanda en al menos una carga (fingerprint o solicitados distintos): la comparación no es válida." });
    b.push({ k: "table", head: ["Indicador", "Base", "Propuesta", "Δ (Prop − Base)"], rows: [
      ["Demora total (veh·min)", fmt(c.base.total_delay_veh_min), fmt(c.proposal.total_delay_veh_min), `${sign(c.delta_delay_veh_min)} (${pct(c.delta_delay_pct)})`],
      ["Demora media por viaje (min)", fmt(c.base.avg_delay_per_trip_min, 2), fmt(c.proposal.avg_delay_per_trip_min, 2), sign(c.proposal.avg_delay_per_trip_min - c.base.avg_delay_per_trip_min, 2)],
      ["Espera externa (veh·min)", fmt(c.base.external_wait_veh_min), fmt(c.proposal.external_wait_veh_min), sign(c.proposal.external_wait_veh_min - c.base.external_wait_veh_min)],
      ["Viajes completados", fmt(c.base.completed_trips, 0), fmt(c.proposal.completed_trips, 0), sign(c.delta_completed_trips, 0)],
      ["Pendientes en red", fmt(c.base.pending_in_network, 0), fmt(c.proposal.pending_in_network, 0), sign(c.proposal.pending_in_network - c.base.pending_in_network, 0)],
      ["Pendientes externos", fmt(c.base.pending_external, 0), fmt(c.proposal.pending_external, 0), sign(c.proposal.pending_external - c.base.pending_external, 0)],
      ...(c.base.total_person_delay_hours != null && c.proposal.total_person_delay_hours != null ? [[
        "Demora horas-persona (h·persona, supuesto)", num(c.base.total_person_delay_hours), num(c.proposal.total_person_delay_hours),
        sign(c.delta_person_delay_hours ?? c.proposal.total_person_delay_hours - c.base.total_person_delay_hours),
      ]] : []),
      ["Solicitados", fmt(c.base.requested_trips, 0), fmt(c.proposal.requested_trips, 0), sameDemand(c) ? "idénticos ✓" : "DISTINTOS ✗"],
    ] });
    b.push({ k: "h", level: 3, text: "Balance de viajes (completados + pendientes red + pendientes externos = solicitados)" });
    b.push({ k: "list", items: [`Base: ${balanceText(c.base)}`, `Propuesta: ${balanceText(c.proposal)}`] });
    if (!balance(c.base).ok || !balance(c.proposal).ok) b.push({ k: "p", tone: "alert", text: "⚠ El balance no cuadra: los resultados no son comparables hasta resolverlo." });

    b.push({ k: "h", level: 3, text: "Cola máxima por acceso (veh · estimado)" });
    const prop = new Map(c.proposal.link_metrics.map((m) => [m.link_id, m]));
    const al = new Map(c.spillover_alerts.map((a) => [a.link_id, a]));
    b.push({ k: "table", head: ["Acceso", "Base red/cap.", "Base externa", "Prop. red/cap.", "Prop. externa", "Estado"],
      rows: c.base.link_metrics.map((m) => {
        const p = prop.get(m.link_id);
        const a = al.get(m.link_id);
        return [
          `${linkLabel(m.link_name)}${m.is_transversal ? " (transversal)" : ""}`,
          `${fmt(m.max_queue_veh, 0)}/${fmt(m.storage_capacity_veh, 0)}`, fmt(m.max_external_queue_veh, 0),
          p ? `${fmt(p.max_queue_veh, 0)}/${fmt(p.storage_capacity_veh, 0)}` : "—", p ? fmt(p.max_external_queue_veh, 0) : "—",
          a ? (a.delta_queue > 0 || a.spillback_worsened ? "⚠ empeora / se traslada" : "⚠ se traslada") : "sin alerta",
        ];
      }) });

    // 2. Alertas
    b.push({ k: "h", level: 2, text: "2. Alertas de traslado de cola / derrame" });
    if (alerted(c)) {
      b.push({ k: "p", tone: "alert", text: c.proposal_rejected_for_spillover
        ? "⚠ Propuesta RECHAZADA por traslado de cola / derrame en esta carga. No está aprobada."
        : "⚠ La propuesta presenta alertas de traslado de cola en esta carga. No está aprobada." });
      b.push({ k: "list", items: c.spillover_alerts.map((a) =>
        `${linkLabel(a.link_name)}${a.is_transversal ? " (transversal)" : ""}: cola máx ${fmt(a.base_max_queue, 0)} → ${fmt(a.proposal_max_queue, 0)} veh (${sign(a.delta_queue, 0)})${a.spillback_worsened ? " · derrame empeora" : ""} — ${a.reason}`) });
    } else {
      b.push({ k: "p", tone: "ok", text: "Sin alertas de traslado de cola en los máximos del horizonte (carga mostrada)." });
    }
    const nameOf = (id: string) => d.network.links.find((l) => l.id === id)?.name ?? id;
    b.push({ k: "list", items: [spillLine("Base", c.base, nameOf), spillLine("Propuesta", c.proposal, nameOf)] });
    const otherAlerts = comparisons.filter((x) => x !== c && alerted(x));
    if (otherAlerts.length) b.push({ k: "p", tone: "alert", text: `Otras cargas con alertas: ${otherAlerts.map((x) => `${x.demand_label} (${stateLabel(x)})`).join("; ")}.` });
    b.push({ k: "p", text: `Recomendación del modelo: ${c.recommendation}` });

    // 3. Sensibilidad
    b.push({ k: "h", level: 2, text: "3. Sensibilidad de demanda (supuesto)" });
    b.push({ k: "table", head: ["Carga", "Demora base (veh·min)", "Demora prop. (veh·min)", "Δ %", "Δ h·persona (supuesto)", "Δ completados", "Balance", "Estado"],
      rows: comparisons.map((x) => [
        x.demand_label, num(x.base.total_delay_veh_min), num(x.proposal.total_delay_veh_min), pct(x.delta_delay_pct),
        x.delta_person_delay_hours != null ? sign(x.delta_person_delay_hours) : "no informado",
        sign(x.delta_completed_trips, 0), balance(x.base).ok && balance(x.proposal).ok ? "cuadra ✓" : "no cuadra ✗", stateLabel(x),
      ]) });
  }

  // 4. Evidencia
  b.push({ k: "h", level: 2, text: "4. Evidencia" });
  b.push({ k: "h", level: 3, text: "Croma (consulta de esta sesión)" });
  if (i.evidence.length === 0) b.push({ k: "p", tone: "alert", text: "Croma no consultado en esta sesión: no se incluye evidencia Croma." });
  else b.push({ k: "table", head: ["Métrica", "Valor", "Unidad", "Periodo", "Geografía", "Estado", "Caché", "Fuente (URL oficial)", "Obtenido"],
    rows: i.evidence.map((r) => [r.metric, r.value, r.unit, r.period, r.geography, r.status, cachedLabel(r.cached),
      `${r.source_name} — ${r.source_url}`, r.fetched_at]) });
  b.push({ k: "h", level: 3, text: "Evidencia registrada en el caso" });
  if (d.evidence.length === 0) b.push({ k: "p", text: "El caso no trae evidencia registrada." });
  else b.push({ k: "table", head: ["Métrica", "Valor", "Unidad", "Periodo", "Estado", "Fuente (URL)"],
    rows: d.evidence.map((r) => [r.metric, r.value, r.unit, r.period, r.status, `${r.source_name} — ${r.source_url}`]) });

  b.push({ k: "h", level: 3, text: "Capas geoespaciales contextuales (mapa)" });
  if (!i.layers) b.push({ k: "p", text: "Capas no informadas." });
  else b.push({ k: "table", head: ["Capa", "Archivo API", "Elementos", "Estado", "Fuente (URL)", "Obtenido"],
    rows: CONTEXT_LAYER_KEYS.map((k) => {
      const st = i.layers![k];
      if (st.status !== "ready") {
        const why = st.status === "unavailable" ? "no disponible en este caso" : st.status === "error" ? `error: ${st.message}` : "no cargada aún";
        return [CONTEXT_LAYER_LABEL[k], "—", "—", why, "—", "—"];
      }
      const m = st.layer.meta;
      return [CONTEXT_LAYER_LABEL[k], st.layer.name, fmt(st.layer.fc.features.length, 0), m.status ?? "no informado",
        m.source_url ? `${m.source_name ?? ""} — ${m.source_url}` : (m.source_name ?? "no informada"), m.fetched_at ?? "no informado"];
    }) });
  const stopSt = i.layers?.stops;
  const card = stopSt?.status === "ready" ? stopSt.layer.stop : null;
  if (stopSt?.status === "ready" && card) {
    const m = stopSt.layer.meta;
    const asOf = typeof m.as_of === "string" ? ` · al ${m.as_of.slice(0, 10)}` : "";
    b.push({ k: "p", text: `Paradero ${card.code} · ${card.name} (${m.status ?? "estado no informado"}${asOf}): ` +
      `${card.routes.length} recorridos — ${card.routes.map((r) => (r.longName ? `${r.code} (${r.longName})` : r.code)).join(", ")}.` +
      (card.nearby ? ` ${card.nearby.count} paraderos en ${card.nearby.radiusM ?? "?"} m de ${card.nearby.reference ?? "la referencia"}.` : "") +
      ` Fuente: ${m.source_name ?? "no informada"}${m.source_url ? ` — ${m.source_url}` : ""}. Oferta publicada de recorridos; no es aforo de pasajeros.` });
  }

  // 5. VPN
  b.push({ k: "h", level: 2, text: "5. Riesgo regulatorio · rango VPN B2B" });
  if (!i.vpn) b.push({ k: "p", tone: "alert", text: "VPN no calculado en esta sesión: no se informa rango financiero." });
  else {
    const v = i.vpn;
    b.push({ k: "p", text: `Estado: ${v.data_status} · moneda ${v.currency} · VPN base ${fmt(v.base_npv_musd, 2)}. Rango ilustrativo, no pérdida auditada.` });
    b.push({ k: "table", head: ["Escenario", `VPN con atraso (${v.currency})`, `Δ vs base (${v.currency})`], rows: [
      ["Bajo", fmt(v.delayed_npv_low_musd, 2), sign(v.delta_npv_low_musd, 2)],
      ["Medio", fmt(v.delayed_npv_mid_musd, 2), sign(v.delta_npv_mid_musd, 2)],
      ["Alto", fmt(v.delayed_npv_high_musd, 2), sign(v.delta_npv_high_musd, 2)],
    ] });
    if (i.vpnUsedReq) {
      const r = i.vpnUsedReq;
      const u = ` ${r.currency}`;
      b.push({ k: "p", text: "Parámetros usados (supuesto, editables en la calculadora):" });
      b.push({ k: "list", items: [
        `CAPEX ${fmt(r.capex_musd, 2)}${u} · flujo neto anual ${fmt(r.annual_net_cashflow_musd, 2)}${u}/año · ${r.operating_years} años · tasa ${fmt(r.discount_rate_annual * 100, 2)} % anual`,
        `Atraso ${r.delay_months} meses · costo espera ${fmt(r.monthly_holding_cost_musd, 2)}${u}/mes · rediseño ${fmt(r.redesign_cost_musd, 2)}${u} · residual ${fmt(r.salvage_value_musd, 2)}${u} · cancelado: ${r.is_cancelled ? "sí" : "no"}`,
      ] });
    }
  }

  if (i.decision) {
    const dl = decisionBriefLines(i.decision);
    b.push({ k: "h", level: 3, text: "Recomendación para el desarrollador (según supuestos)" });
    b.push({ k: "p", tone: "note", text: dl.headline });
    if (dl.reasons.length) b.push({ k: "list", items: dl.reasons });
    b.push({ k: "p", text: "Condicionantes pendientes y quién autoriza:" });
    b.push(dl.conditions.length ? { k: "list", items: dl.conditions } : { k: "p", text: "Sin condicionantes pendientes informados." });
    if (dl.gaps.length) { b.push({ k: "p", text: "Brechas de la recomendación:" }); b.push({ k: "list", items: dl.gaps }); }
  }

  // 6. Supuestos
  b.push({ k: "h", level: 2, text: "6. Supuestos" });
  const sup: string[] = [];
  if (patch) sup.push(...patch.assumptions.map((a) => `[propuesta] ${a}`));
  sup.push(...d.demand_profiles.map((p) => `[demanda] ${p.label} (${p.id}): ${p.data_status}`));
  const occ = [...new Set(comparisons.flatMap((c) => [c.base.occupancy_assumption_note, c.proposal.occupancy_assumption_note]).filter((x): x is string => !!x))];
  sup.push(...occ.map((o) => `[horas-persona · supuesto] ${occupancyNoteLabel(o)}`));
  if (i.vpn) sup.push(`[VPN] ${i.vpn.assumptions_summary}`);
  b.push(sup.length ? { k: "list", items: sup } : { k: "p", text: "Sin supuestos informados por la API." });

  // 7. Brechas
  b.push({ k: "h", level: 2, text: "7. Brechas de datos explícitas" });
  const gaps = [...d.data_gaps.map((g) => `[caso] ${g}`), ...(patch ? patch.data_gaps.map((g) => `[propuesta] ${g}`) : [])];
  if (i.evidence.length === 0) gaps.push("[sesión] Evidencia Croma no consultada.");
  if (!i.vpn) gaps.push("[sesión] Rango VPN no calculado.");
  if (comparisons.length === 0) gaps.push("[sesión] Simulación no ejecutada.");
  b.push(gaps.length ? { k: "list", items: gaps } : { k: "p", text: "Sin brechas informadas por la API." });
  return b;
}

/* ---------- Render ---------- */
/** Texto en una línea y sin HTML/negritas que rompan el Markdown. */
const mdText = (s: string) => s.replace(/\r?\n+/g, " ").replace(/</g, "&lt;").replace(/\*\*/g, "\\*\\*");
const mdCell = (s: string) => mdText(s).replace(/\|/g, "\\|");
export function briefToMarkdown(blocks: Block[]): string {
  const out: string[] = [];
  for (const x of blocks) {
    if (x.k === "h") out.push(`${"#".repeat(x.level)} ${mdText(x.text)}`);
    else if (x.k === "p") { const t = mdText(x.text); out.push(x.tone === "note" ? `> ${t}` : x.tone === "alert" ? `**${t}**` : t); }
    else if (x.k === "list") out.push(x.items.map((t) => `- ${mdText(t)}`).join("\n"));
    else out.push([`| ${x.head.map(mdCell).join(" | ")} |`, `|${x.head.map(() => "---").join("|")}|`,
      ...x.rows.map((r) => `| ${r.map(mdCell).join(" | ")} |`)].join("\n"));
    out.push("");
  }
  return out.join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Convierte URLs http(s) en enlaces (el resto del texto va escapado). */
const linkify = (s: string) => esc(s).replace(/https?:\/\/[^\s<>"]+/g, (m) => {
  const u = m.replace(/[.,;:!?)\]]+$/, ""); // puntuación final fuera del enlace
  return `<a href="${u}">${u}</a>${m.slice(u.length)}`;
});

export function briefToHtml(blocks: Block[], title: string): string {
  const body = blocks.map((x) => {
    if (x.k === "h") return `<h${x.level}>${esc(x.text)}</h${x.level}>`;
    if (x.k === "p") return `<p class="${x.tone ?? ""}">${linkify(x.text)}</p>`;
    if (x.k === "list") return `<ul>${x.items.map((t) => `<li>${linkify(t)}</li>`).join("")}</ul>`;
    return `<table><thead><tr>${x.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${
      x.rows.map((r) => `<tr>${r.map((c) => `<td>${linkify(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }).join("\n");
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
/* Excepción: HTML exportado autónomo, sin index.css; estos hex deben coincidir con los tokens del tema claro (manual de marca). */
body{font:14px/1.45 system-ui,sans-serif;background:#FFFFFF;color:#09090B;max-width:960px;margin:2rem auto;padding:0 1rem}
h1{font-size:1.6rem;color:#09090B;border-bottom:2px solid #0F766E;padding-bottom:.3rem}h2{font-size:1.2rem;color:#09090B;margin-top:1.8rem;border-bottom:1px solid #E2E8F0;padding-bottom:.2rem}
h3{font-size:1rem;color:#475569;margin-top:1.1rem}table{border-collapse:collapse;width:100%;margin:.5rem 0;font-size:12.5px;font-variant-numeric:tabular-nums}
th,td{border:1px solid #E2E8F0;padding:4px 6px;text-align:left;vertical-align:top;word-break:break-word}th{background:#F7F4EF;color:#09090B}tbody tr:nth-child(even){background:#F7F4EF}
p.alert{color:#B91C1C;font-weight:600}p.ok{color:#0F766E;font-weight:500}p.note{background:#F7F4EF;border:1px solid #E2E8F0;border:1px solid #0F766E;color:#475569;border-radius:6px;padding:.5rem .75rem}
a{color:#0F766E;word-break:break-all}
@media print{body{margin:0;max-width:none}h2{break-after:avoid}table,tr{break-inside:avoid}}
</style></head><body>
${body}
</body></html>`;
}
