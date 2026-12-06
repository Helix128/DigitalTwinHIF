import { useState } from "react";
import { flushSync } from "react-dom";
import { withViewTransition } from "../ui/viewTransition";
import type { ComparisonResult, DelayVpnRequest, DelayVpnResponse, EvidencePack, EvidenceRecord, SimulationRunResult } from "../../domain/types";
import type { ComparisonIntegrity } from "../../domain/comparisonIntegrity";
import { fmt, occupancyNoteLabel, shortLoad, signed } from "../../application/labels";
import { linkLabel } from "../../application/linkName";
import { GLOSSARY } from "../../application/glossary";
import { StatusBadge } from "../dashboard/StatusBadge";
import { HelpTip } from "../ui/HelpTip";
import { IconAlert, IconCheck } from "../ui/icons";
import { LoadingBanner, SkeletonLines } from "../ui/Loading";
import { DetailTab } from "./DetailTab";
import { CostTab } from "./CostTab";
import { SourcesTab } from "./SourcesTab";
import { ExplainBox } from "./ExplainBox";
import { Panel } from "./Surface";
import { Button } from "../ui/Button";
import { Section } from "../ui/Section";
import { TabList, TabPanel } from "./Tabs";
import { answerView, balanceSummary, optimizedNotice, type BalanceRow, type VerdictTone } from "./answerModel";

interface Props {
  comparisons: ComparisonResult[]; selected: number; onSelect: (i: number) => void; simulating: boolean;
  integrity: ComparisonIntegrity; onResimulate: () => void;
  codes: Map<string, string>; highlightId: string | null; onHoverLink: (id: string | null) => void;
  /** Selección de tramo (teclado/clic). Si falta, se usa `onHoverLink`. */
  selectedLinkId?: string | null; onSelectLink?: (id: string | null) => void;
  /** Reloj del mapa (s): solo se informa; las cifras de este panel no dependen de él. */
  clockS?: number | null;
  /** Comparación del optimizador (si la lista actual es solo esa, se avisa que las otras cargas no se muestran). */
  optimized?: ComparisonResult | null;
  vpnReq: DelayVpnRequest | null; vpnUsedReq: DelayVpnRequest | null; vpn: DelayVpnResponse | null; vpnLoading: boolean;
  onVpnChange: (r: DelayVpnRequest) => void; onVpnCompute: () => void;
  evidence: EvidenceRecord[]; evidenceLoading: boolean; onLoadEvidence: () => void;
  pack: EvidencePack | null; gathering: boolean; onGather: () => void;
}

/** Tarjeta del veredicto: borde completo y fondo tonal (verde / ámbar / rojo), nunca solo un filo lateral. */
const TONE: Record<VerdictTone, { card: string; icon: string }> = {
  good: { card: "border-positive/40 bg-positive-soft", icon: "text-positive" },
  warn: { card: "border-warning/50 bg-warning-soft", icon: "text-warning" },
  bad: { card: "border-negative/40 bg-negative-soft", icon: "text-negative" },
};

const sumPending = (r: SimulationRunResult) => r.pending_in_network + r.pending_external;

function BalanceView({ row }: { row: BalanceRow }) {
  const b = row.balance;
  return (
    <div role="group" aria-label={`Balance ${row.title}`} className={`px-2.5 py-2 text-meta ${b.ok ? "bg-positive-soft" : "bg-negative-soft"}`}>
      <p className="flex items-center justify-between gap-2">
        <span className="label font-semibold text-ink">{row.title}</span>
        <span className={`label font-semibold ${b.ok ? "text-positive" : "text-negative"}`}>{b.ok ? "✓ cuadra" : "✗ no cuadra"}</span>
      </p>
      <p className="mt-0.5 text-ink-muted">
        {fmt(b.completed, 0)} completados + {fmt(b.pending, 0)} pendientes = {fmt(b.sum, 0)}
        {b.ok ? " = " : " ≠ "}{fmt(b.requested, 0)} solicitados
      </p>
    </div>
  );
}

/** Una línea («✓ Mismos 1.680 viajes en ambos»); el detalle por corrida se despliega. Con un balance que no cuadra se abre solo. */
function Balances({ rows }: { rows: BalanceRow[] }) {
  const sum = balanceSummary(rows);
  return (
    <details open={!sum.ok || undefined} className="rounded-panel border border-line bg-surface px-3 py-2">
      <summary className={`label cursor-pointer text-body font-semibold ${sum.ok ? "text-positive" : "text-negative"}`}>{sum.ok ? "✓ " : "✗ "}{sum.text}</summary>
      <div className="mt-2 space-y-1.5">
        <p className="text-meta text-ink-muted">Cada corrida debe cumplir completados + pendientes = solicitados. <HelpTip label="balance de viajes y pendientes" text={GLOSSARY.pending} /></p>
        <div className="grid gap-px overflow-hidden rounded-control border border-line bg-line">
          {rows.map((r) => <BalanceView key={r.title} row={r} />)}
        </div>
      </div>
    </details>
  );
}

function Delta({ n, d = 1, lowerIsBetter = true }: { n: number; d?: number; lowerIsBetter?: boolean }) {
  const good = lowerIsBetter ? n <= 0 : n >= 0;
  return <td className={`num font-semibold ${n === 0 ? "text-ink-muted" : good ? "text-positive" : "text-negative"}`}>{signed(n, d)}</td>;
}

type Tab = "detalle" | "costo" | "fuentes";

/**
 * Panel RESULTADOS. Orden fijo: carga → veredicto → balance → alertas → horas-persona → «Más información»
 * (Detalle / Costo / Fuentes, ancla estable `#evidencia`). Con integridad inválida solo hay diagnóstico y recuperación.
 */
export function AnswerPanel(p: Props) {
  const [tab, setTab] = useState<Tab>("detalle");
  const view = answerView(p.comparisons, p.selected, p.integrity);
  const idx = Math.min(Math.max(p.selected, 0), Math.max(0, p.comparisons.length - 1));
  const c = p.comparisons[idx] as ComparisonResult | undefined;
  const select = p.onSelectLink ?? p.onHoverLink;
  const tabs: { key: Tab; label: string }[] = view.kind === "valid"
    ? [{ key: "detalle", label: "Detalle" }, { key: "costo", label: "Costo" }, { key: "fuentes", label: "Fuentes" }]
    : [{ key: "costo", label: "Costo" }, { key: "fuentes", label: "Fuentes" }];
  const active: Tab = tabs.some((t) => t.key === tab) ? tab : tabs[0].key;

  const more = (
    <section id="evidencia" aria-label="Más información" className="scroll-mt-12 rounded-panel border border-line bg-surface">
      <TabList id="more" label="Más información" tabs={tabs} value={active} onChange={(k) => withViewTransition(() => setTab(k), flushSync, "results")} className="flex border-b border-line px-1"
        tabClass={(sel) => `label -mb-px flex-1 border-b-2 py-2 text-body ${sel ? "border-accent font-semibold text-ink" : "border-transparent text-ink-muted hover:text-ink"}`} />
      <TabPanel id="more" tabKey={active} className="p-3">
        <div data-vt-region="results">
        {active === "detalle" && c && view.kind === "valid" && (
          <div className="space-y-3">
            <div>
              <h3 className="label mb-0.5 text-title font-semibold text-ink">Cifras clave</h3>
              <p className="mb-1.5 text-meta text-ink-subtle">{view.horizonLabel}</p>
              <table className="data-table [&_td]:!px-1.5 [&_th]:!px-1.5">
                <thead><tr><th scope="col" className="!pl-0">Medida</th><th scope="col" className="num">Base</th><th scope="col" className="num">Propuesta</th><th scope="col" className="num !pr-0">Dif.</th></tr></thead>
                <tbody>
                  <tr><th scope="row" className="!pl-0 font-normal whitespace-nowrap"><span className="inline-flex items-center gap-0.5 whitespace-nowrap">Demora media <HelpTip label="demora media por viaje" text={GLOSSARY.avgDelay} /></span><span className="block text-meta text-ink-subtle">min</span></th><td className="num">{fmt(c.base.avg_delay_per_trip_min, 2)}</td><td className="num">{fmt(c.proposal.avg_delay_per_trip_min, 2)}</td><Delta n={c.proposal.avg_delay_per_trip_min - c.base.avg_delay_per_trip_min} d={2} /></tr>
                  <tr><th scope="row" className="!pl-0 font-normal whitespace-nowrap"><span className="inline-flex items-center gap-0.5 whitespace-nowrap">Demora total <HelpTip label="vehículo-minuto" text={GLOSSARY.vehicleMinutes} /></span><span className="block text-meta text-ink-subtle">veh·min</span></th><td className="num">{fmt(c.base.total_delay_veh_min, 0)}</td><td className="num">{fmt(c.proposal.total_delay_veh_min, 0)}</td><Delta n={c.delta_delay_veh_min} d={0} /></tr>
                  <tr><th scope="row" className="!pl-0 font-normal whitespace-nowrap">Viajes completados</th><td className="num">{fmt(c.base.completed_trips, 0)}</td><td className="num">{fmt(c.proposal.completed_trips, 0)}</td><Delta n={c.delta_completed_trips} d={0} lowerIsBetter={false} /></tr>
                  <tr><th scope="row" className="!pl-0 font-normal whitespace-nowrap">Viajes pendientes</th><td className="num">{fmt(sumPending(c.base), 0)}</td><td className="num">{fmt(sumPending(c.proposal), 0)}</td><Delta n={sumPending(c.proposal) - sumPending(c.base)} d={0} /></tr>
                </tbody>
              </table>
            </div>
            <DetailTab comparisons={p.comparisons} selected={p.selected} codes={p.codes} highlightId={p.highlightId} onHoverLink={p.onHoverLink} selectedLinkId={p.selectedLinkId ?? null} onSelectLink={select} />
          </div>
        )}
        {active === "costo" && <CostTab req={p.vpnReq} usedReq={p.vpnUsedReq} vpn={p.vpn} loading={p.vpnLoading} onChange={p.onVpnChange} onCompute={p.onVpnCompute} />}
        {active === "fuentes" && <SourcesTab records={p.evidence} loading={p.evidenceLoading} onLoad={p.onLoadEvidence} pack={p.pack} gathering={p.gathering} onGather={p.onGather} />}
        </div>
      </TabPanel>
    </section>
  );

  /** Única región viva del panel: se anuncia solo al terminar la simulación (el resto usa role="note"; alert queda para integridad inválida). */
  const live = <p role="status" className="sr-only">{view.kind === "valid" ? "Resultado listo. El veredicto está en el panel de resultados." : ""}</p>;
  if (view.kind === "empty" || !c) {
    return (
      <div className="space-y-3.5 p-3.5 text-body text-ink-muted">
        {live}
        {p.simulating ? (
          <LoadingBanner title="Simulando escenario…" detail="Se evalúa la situación base y la propuesta con exactamente los mismos viajes.">
            <SkeletonLines lines={3} className="mt-3" />
          </LoadingBanner>
        ) : (
          <Section title="Resultados de comparación" help="Ejecuta la propuesta del estudio en Intervención para medir demora, horas-persona, colas y riesgo de derrame." />
        )}
        {more}
      </div>
    );
  }

  const loadTabs = p.comparisons.map((x, i) => ({ key: `c${i}`, label: shortLoad(x.demand_label), title: x.demand_label }));
  const loads = (
    <div className="flex flex-wrap items-center gap-2">
      <span className="label text-meta font-semibold text-ink-muted">Carga de tráfico</span>
      <TabList id="carga" label="Carga de tráfico" tabs={loadTabs} value={`c${idx}`} onChange={(k) => p.onSelect(Number(k.slice(1)))}
        className="seg" tabClass={() => ""} />
    </div>
  );
  const optNote = optimizedNotice(p.comparisons, p.optimized);
  const scope = <p className="label text-meta font-semibold text-ink-muted">{view.horizonLabel}</p>;
  const clockNote = typeof p.clockS === "number" ? <p className="text-meta text-ink-subtle">El reloj del mapa está en {fmt(p.clockS, 0)} s: estas cifras no cambian con él.</p> : null;

  if (view.kind === "invalid") {
    return (
      <div className="space-y-3.5 p-3.5">
        {live}
        {loads}
        <TabPanel id="carga" tabKey={`c${idx}`} className="space-y-3.5 outline-offset-2">
          <section role="alert" aria-labelledby="inv-title" className="rounded-panel border border-negative/40 bg-negative-soft p-3">
            <h3 id="inv-title" className="flex items-center gap-2 text-title font-semibold text-negative"><IconAlert className="shrink-0" width={18} height={18} /> Comparación no válida: no se muestra veredicto</h3>
            <p className="mt-1.5 text-body text-ink">Base y Propuesta no son comparables, así que este panel no presenta conclusiones, diferencias ni exportación. Problemas detectados:</p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-body text-ink">
              {view.issues.map((i, k) => <li key={`${i.code}-${k}`}>{i.message}</li>)}
            </ul>
            <Button variant="primary" className="mt-3 w-full" busy={p.simulating} onClick={p.onResimulate}>{view.recoveryLabel}</Button>
            <p className="mt-1 text-meta text-ink-muted">Repite la simulación de la propuesta del estudio con la misma demanda.</p>
          </section>
          <Balances rows={view.balances} />
        </TabPanel>
        {more}
      </div>
    );
  }

  const v = view.verdict;
  const phBase = c.base.total_person_delay_hours, phProp = c.proposal.total_person_delay_hours;
  const phDelta = phBase != null && phProp != null ? (c.delta_person_delay_hours ?? phProp - phBase) : null;
  const notes = [...new Set([c.base.occupancy_assumption_note, c.proposal.occupancy_assumption_note].filter((x): x is string => !!x))].map(occupancyNoteLabel);

  return (
    <div className="space-y-3.5 p-3.5">
      {live}
      {loads}
      {optNote && <p role="status" className="rounded-control border border-line bg-surface-sunken px-2.5 py-1.5 text-meta text-ink-muted">{optNote}</p>}
      <TabPanel id="carga" tabKey={`c${idx}`} className="space-y-3.5 outline-offset-2">
        <div className="space-y-0.5">{scope}{clockNote}</div>
        <div className={`rounded-panel border p-3 ${TONE[v.tone].card}`}>
          <p className={`flex items-start gap-2 text-title leading-snug ${v.tone === "bad" ? "text-negative" : "text-ink"}`}>
            {v.tone === "good" ? <IconCheck className={`mt-0.5 shrink-0 ${TONE.good.icon}`} width={18} height={18} /> : <IconAlert className={`mt-0.5 shrink-0 ${TONE[v.tone].icon}`} width={18} height={18} />}
            {v.text}
          </p>
          <details className="mt-1.5 text-meta text-ink-muted">
            <summary className="flex cursor-pointer flex-wrap items-center gap-1.5">
              {view.provenance.map((x) => <StatusBadge key={x.label} status={x.status} />)}
              <span>¿Qué significan?</span>
            </summary>
            <ul aria-label="Procedencia" className="mt-1 space-y-0.5">
              {view.provenance.map((x) => <li key={x.label} className="flex flex-wrap items-center gap-1.5"><StatusBadge status={x.status} /> {x.label}, no medición en calle</li>)}
            </ul>
          </details>
          <p className="mt-1 text-meta text-ink-muted">Estimación del simulador sobre demanda supuesta. La propuesta no es una medida aprobada.</p>
          <ExplainBox key={`${c.demand_label}|${c.delta_delay_pct}|${c.proposal.total_delay_veh_min}`} c={c} />
        </div>

        <Balances rows={view.balances} />

        {c.spillover_alerts.length > 0 && (
          <details className="rounded-panel border border-negative/30 bg-negative-soft px-3 py-2">
            <summary className="label cursor-pointer text-body font-semibold text-negative">Alerta en el horizonte: {c.spillover_alerts.length === 1 ? "1 tramo" : `${c.spillover_alerts.length} tramos`}</summary>
            <div role="note" className="mt-1.5 text-meta">
              <p className="text-ink">Aumentos de cola o más derrame en algún momento de la corrida (máximo del horizonte). Elige un tramo para resaltarlo en el mapa: <HelpTip label="derrame de cola" text={GLOSSARY.spillback} /></p>
              <ul className="mt-1 space-y-1 text-ink-muted">
                {c.spillover_alerts.map((a) => {
                  const on = (p.selectedLinkId ?? p.highlightId) === a.link_id;
                  return (
                    <li key={a.link_id}>
                      <button type="button" aria-pressed={p.selectedLinkId === a.link_id}
                        onClick={() => select(p.selectedLinkId === a.link_id ? null : a.link_id)}
                        onMouseEnter={() => p.onHoverLink(a.link_id)} onMouseLeave={() => p.onHoverLink(null)}
                        onFocus={() => p.onHoverLink(a.link_id)} onBlur={() => p.onHoverLink(null)}
                        className={`w-full rounded-control px-1 py-0.5 text-left hover:bg-surface-elevated ${on ? "bg-surface-elevated text-ink" : ""} ${p.selectedLinkId === a.link_id ? "font-semibold underline decoration-2 underline-offset-2" : ""}`}>
                        {p.selectedLinkId === a.link_id && <span aria-hidden className="mr-0.5">▸</span>}<span className="label font-semibold text-ink">{p.codes.get(a.link_id)}</span> {linkLabel(a.link_name)}: máx. en el horizonte {a.base_max_queue} → {a.proposal_max_queue} veh ({signed(a.delta_queue, 0)}){a.is_transversal ? ", transversal" : ""}{a.spillback_worsened ? ", más derrame" : ""}.
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-2 text-ink-muted"><span className="label font-semibold text-ink">¿Por qué se devuelve la fila?</span> {GLOSSARY.spillback}</p>
            </div>
          </details>
        )}

        {phBase != null && phProp != null && phDelta != null ? (
          <Panel label="Demora en personas">
            <table className="data-table">
              <tbody aria-label="Demora en horas-persona">
                <tr>
                  <th scope="row" className="!pl-0 font-normal whitespace-nowrap"><span className="inline-flex items-center gap-0.5 whitespace-nowrap">Horas-persona <HelpTip label="horas-persona" text={GLOSSARY.personHours} /></span></th>
                  <td className="num">{fmt(phBase)}</td><td className="num">{fmt(phProp)}</td><Delta n={phDelta} />
                </tr>
                <tr>
                  <td colSpan={4} className="!pl-0 !pt-0 text-meta text-ink-muted">
                    <b className="font-semibold text-ink">Supuesto de ocupación</b> <StatusBadge status="supuesto" /> <HelpTip label="ocupación" text={GLOSSARY.occupancy} /> {notes.length ? notes.join(" · ") : "sin dato disponible"}.
                  </td>
                </tr>
              </tbody>
            </table>
          </Panel>
        ) : <Panel label="Demora en personas"><p className="text-meta text-ink-subtle">Horas-persona: esta versión de la API no las informa.</p></Panel>}
      </TabPanel>

      {more}
    </div>
  );
}
