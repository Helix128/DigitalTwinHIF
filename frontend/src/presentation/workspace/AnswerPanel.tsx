import { useState, type ReactNode } from "react";
import type { ComparisonResult, DelayVpnRequest, DelayVpnResponse, EvidencePack, EvidenceRecord, SimulationRunResult } from "../../domain/types";
import { fmt, shortLoad, signed } from "../../application/labels";
import { GLOSSARY } from "../../application/glossary";
import { StatusBadge } from "../dashboard/StatusBadge";
import { HelpTip } from "../ui/HelpTip";
import { IconAlert, IconCheck } from "../ui/icons";
import { LoadingBanner, SkeletonLines } from "../ui/Loading";
import { DetailTab } from "./DetailTab";
import { CostTab } from "./CostTab";
import { SourcesTab } from "./SourcesTab";
import { ExplainBox } from "./ExplainBox";

interface Props {
  comparisons: ComparisonResult[]; selected: number; onSelect: (i: number) => void; simulating: boolean;
  codes: Map<string, string>; highlightId: string | null; onHoverLink: (id: string | null) => void;
  vpnReq: DelayVpnRequest | null; vpnUsedReq: DelayVpnRequest | null; vpn: DelayVpnResponse | null; vpnLoading: boolean;
  onVpnChange: (r: DelayVpnRequest) => void; onVpnCompute: () => void;
  evidence: EvidenceRecord[]; evidenceLoading: boolean; onLoadEvidence: () => void;
  pack: EvidencePack | null; gathering: boolean; onGather: () => void;
}

/** Veredicto en una frase, solo con cifras del modelo. */
function verdict(c: ComparisonResult): { text: string; good: boolean } {
  const pct = fmt(Math.abs(c.delta_delay_pct));
  const perTrip = c.proposal.avg_delay_per_trip_min - c.base.avg_delay_per_trip_min;
  const min = fmt(Math.abs(perTrip), 2);
  if (c.delta_delay_veh_min > 0) return { text: `Empeora: cada viaje pierde ${min} min más (+${pct} %).`, good: false };
  const delay = c.delta_delay_veh_min < 0 ? `La demora total baja ${pct} %` : "La demora total se mantiene";
  if (c.proposal_rejected_for_spillover) return { text: `${delay}, pero hay traslado de cola o más derrame. Revisa los tramos señalados.`, good: false };
  if (c.spillover_alerts.length > 0) return { text: `${delay}, con aumentos de cola en algunos tramos.`, good: false };
  return { text: `${delay}. Sin alertas nuevas de cola con esta carga.`, good: true };
}

const sumPending = (r: SimulationRunResult) => r.pending_in_network + r.pending_external;

function Balance({ title, r }: { title: string; r: SimulationRunResult }) {
  const sum = r.completed_trips + r.pending_in_network + r.pending_external;
  const ok = sum === r.requested_trips;
  return (
    <div role="status" className={`px-2.5 py-2 text-[0.75rem] ${ok ? "bg-positive-soft" : "bg-negative-soft"}`}>
      <p className="flex items-center justify-between gap-2">
        <span className="label font-semibold text-ink">{title}</span>
        <span className={`label font-semibold ${ok ? "text-positive" : "text-negative"}`}>{ok ? "✓ cuadra" : "✗ no cuadra"}</span>
      </p>
      <p className="mt-0.5 text-ink-muted">
        {fmt(r.completed_trips, 0)} completados + {fmt(r.pending_in_network, 0)} pendientes en red + {fmt(r.pending_external, 0)} pendientes externos = {fmt(sum, 0)}
        {ok ? " = " : " ≠ "}{fmt(r.requested_trips, 0)} solicitados
      </p>
    </div>
  );
}

function Delta({ n, d = 1, lowerIsBetter = true }: { n: number; d?: number; lowerIsBetter?: boolean }) {
  const good = lowerIsBetter ? n <= 0 : n >= 0;
  return <td className={`num font-semibold ${n === 0 ? "text-ink-muted" : good ? "text-positive" : "text-negative"}`}>{signed(n, d)}</td>;
}

const Card = ({ label, children }: { label: ReactNode; children: ReactNode }) => (
  <section className="rounded-[6px] border border-line bg-surface p-3">
    <h3 className="label mb-2 text-[0.875rem] font-semibold text-ink">{label}</h3>
    {children}
  </section>
);

type Tab = "detalle" | "costo" | "fuentes";

/** Panel RESULTADOS: veredicto, horas-persona, conservación de viajes, alertas de derrame y pestañas Detalle/Costo/Fuentes. */
export function AnswerPanel(p: Props) {
  const [tab, setTab] = useState<Tab>("detalle");
  if (p.comparisons.length === 0) {
    return (
      <div className="space-y-4 p-3.5 text-sm text-ink-muted">
        {p.simulating ? (
          <LoadingBanner title="Simulando escenario…" detail="Se evalúa la situación base y la propuesta con exactamente los mismos viajes.">
            <SkeletonLines lines={3} className="mt-3" />
          </LoadingBanner>
        ) : (
          <div className="rounded-[6px] border border-line bg-surface p-3">
            <p className="label text-[0.9375rem] font-semibold text-ink">Resultados de comparación</p>
            <p className="mt-1.5 text-[0.8125rem] leading-relaxed">
              Redacta una intervención o ejecuta la propuesta del estudio en Intervención para medir demora, horas-persona, colas y riesgo de derrame.
            </p>
          </div>
        )}
        <details className="rounded-[6px] border border-line bg-surface p-3">
          <summary className="label cursor-pointer text-[0.875rem] font-semibold text-ink">Fuentes públicas</summary>
          <div className="mt-2">
            <SourcesTab records={p.evidence} loading={p.evidenceLoading} onLoad={p.onLoadEvidence} pack={p.pack} gathering={p.gathering} onGather={p.onGather} />
          </div>
        </details>
      </div>
    );
  }

  const c = p.comparisons[Math.min(p.selected, p.comparisons.length - 1)];
  const v = verdict(c);
  const sameDemand = p.comparisons.every((x) => x.base.demand_fingerprint === x.proposal.demand_fingerprint && x.base.requested_trips === x.proposal.requested_trips);
  const phBase = c.base.total_person_delay_hours, phProp = c.proposal.total_person_delay_hours;
  const phDelta = phBase != null && phProp != null ? (c.delta_person_delay_hours ?? phProp - phBase) : null;
  const notes = [...new Set([c.base.occupancy_assumption_note, c.proposal.occupancy_assumption_note].filter(Boolean))];
  const perTripD = c.proposal.avg_delay_per_trip_min - c.base.avg_delay_per_trip_min;

  return (
    <div className="space-y-3.5 p-3.5">
      <div className={`rounded-[6px] border border-line border-l-2 bg-surface p-3 ${v.good ? "border-l-positive" : "border-l-negative"}`}>
        <p className={`flex items-start gap-2 text-[0.9375rem] font-semibold leading-snug ${v.good ? "text-ink" : "text-negative"}`}>
          {v.good ? <IconCheck className="mt-0.5 shrink-0 text-positive" width={18} height={18} /> : <IconAlert className="mt-0.5 shrink-0" width={18} height={18} />}
          {v.text}
        </p>
        <p className="mt-1.5 text-[0.75rem] text-ink-muted">
          Resultado de simulación, no medición en calle <StatusBadge status="supuesto" />.{" "}
          {sameDemand ? "Mismos viajes en Base y Propuesta." : null}
        </p>
        <ExplainBox key={`${c.demand_label}|${c.delta_delay_pct}|${c.proposal.total_delay_veh_min}`} c={c} />
        {!sameDemand && <p className="mt-1 flex items-center gap-1.5 text-[0.75rem] font-semibold text-negative"><IconAlert className="shrink-0" /> Base y propuesta no comparten demanda: comparación inválida.</p>}
        <div role="tablist" aria-label="Carga de tráfico" className="seg mt-2.5">
          {p.comparisons.map((x, i) => (
            <button key={x.demand_label} type="button" role="tab" aria-selected={i === p.selected} onClick={() => p.onSelect(i)} title={x.demand_label}>{shortLoad(x.demand_label)}</button>
          ))}
        </div>
      </div>

      {phBase != null && phProp != null && phDelta != null ? (
        <Card label="Demora en personas">
          <table className="data-table">
            <tbody aria-label="Demora en horas-persona">
              <tr>
                <th scope="row" className="!pl-0 font-normal"><span className="inline-flex items-center gap-0.5">Horas-persona <HelpTip label="horas-persona" text={GLOSSARY.personHours} /></span></th>
                <td className="num">{fmt(phBase)}</td><td className="num">{fmt(phProp)}</td><Delta n={phDelta} />
              </tr>
              <tr>
                <td colSpan={4} className="!pl-0 !pt-0 text-[0.75rem] text-ink-muted">
                  <b className="font-semibold text-ink">Supuesto de ocupación</b> <HelpTip label="ocupación" text={GLOSSARY.occupancy} /> {notes.length ? notes.join(" · ") : "sin dato disponible"}.
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
      ) : <Card label="Demora en personas"><p className="text-[0.75rem] text-ink-subtle">Horas-persona: esta versión de la API no las informa.</p></Card>}

      <Card label={<span className="inline-flex items-center gap-0.5">Mismos viajes en ambos <HelpTip label="balance de viajes y pendientes" text={GLOSSARY.pending} /></span>}>
        <div className="grid gap-px overflow-hidden rounded-[4px] border border-line bg-line">
          <Balance title="Sin cambio (Base)" r={c.base} />
          <Balance title="Con cambio (Propuesta)" r={c.proposal} />
        </div>
      </Card>

      {c.spillover_alerts.length > 0 && (
        <Card label={<span className="inline-flex items-center gap-0.5">Dónde se forma la fila <HelpTip label="derrame de cola" text={GLOSSARY.spillback} /></span>}>
          <div role="alert" className="rounded-[4px] border-l-2 border-negative bg-negative-soft px-2.5 py-2 text-[0.75rem]">
            <p className="font-semibold text-negative">Aumentos de cola o más derrame detectados:</p>
            <ul className="mt-1 space-y-1 text-ink-muted">
              {c.spillover_alerts.map((a) => (
                <li key={a.link_id} onMouseEnter={() => p.onHoverLink(a.link_id)} onMouseLeave={() => p.onHoverLink(null)}
                  className={`rounded-[3px] px-1 py-0.5 ${p.highlightId === a.link_id ? "bg-surface-elevated text-ink" : ""}`}>
                  <span className="label font-semibold text-ink">{p.codes.get(a.link_id)}</span> {a.link_name}: {a.base_max_queue} → {a.proposal_max_queue} veh ({signed(a.delta_queue, 0)}){a.is_transversal ? ", transversal" : ""}{a.spillback_worsened ? ", más derrame" : ""}.
                </li>
              ))}
            </ul>
            <details className="mt-2 text-ink-muted">
              <summary className="label cursor-pointer font-semibold text-ink">¿Por qué se devuelve la fila?</summary>
              <p className="mt-1">{GLOSSARY.spillback}</p>
            </details>
          </div>
        </Card>
      )}

      <div className="rounded-[6px] border border-line bg-surface">
        <div role="tablist" aria-label="Más información" className="grid grid-cols-3 border-b border-line px-1">
          {([["detalle", "Detalle"], ["costo", "Costo"], ["fuentes", "Fuentes"]] as const).map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
              className={`label -mb-px border-b-2 py-2 text-[0.8125rem] ${tab === k ? "border-accent font-semibold text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}>{l}</button>
          ))}
        </div>
        <div role="tabpanel" className="p-3">
          {tab === "detalle" && (
            <div className="space-y-3">
              <div>
                <h3 className="label mb-1.5 text-[0.875rem] font-semibold text-ink">Cifras clave</h3>
                <table className="data-table">
                  <thead><tr><th scope="col" className="!pl-0">Medida</th><th scope="col" className="num">Base</th><th scope="col" className="num">Propuesta</th><th scope="col" className="num !pr-0">Dif.</th></tr></thead>
                  <tbody>
                    <tr><th scope="row" className="!pl-0 font-normal">Demora media (min) <HelpTip label="demora media por viaje" text={GLOSSARY.avgDelay} /></th><td className="num">{fmt(c.base.avg_delay_per_trip_min, 2)}</td><td className="num">{fmt(c.proposal.avg_delay_per_trip_min, 2)}</td><Delta n={perTripD} d={2} /></tr>
                    <tr><th scope="row" className="!pl-0 font-normal">Demora total (veh·min) <HelpTip label="vehículo-minuto" text={GLOSSARY.vehicleMinutes} /></th><td className="num">{fmt(c.base.total_delay_veh_min, 0)}</td><td className="num">{fmt(c.proposal.total_delay_veh_min, 0)}</td><Delta n={c.delta_delay_veh_min} d={0} /></tr>
                    <tr><th scope="row" className="!pl-0 font-normal">Viajes completados</th><td className="num">{fmt(c.base.completed_trips, 0)}</td><td className="num">{fmt(c.proposal.completed_trips, 0)}</td><Delta n={c.delta_completed_trips} d={0} lowerIsBetter={false} /></tr>
                    <tr><th scope="row" className="!pl-0 font-normal">Viajes pendientes</th><td className="num">{fmt(sumPending(c.base), 0)}</td><td className="num">{fmt(sumPending(c.proposal), 0)}</td><Delta n={sumPending(c.proposal) - sumPending(c.base)} d={0} /></tr>
                  </tbody>
                </table>
              </div>
              <DetailTab comparisons={p.comparisons} selected={p.selected} codes={p.codes} highlightId={p.highlightId} onHoverLink={p.onHoverLink} />
            </div>
          )}
          {tab === "costo" && <CostTab req={p.vpnReq} usedReq={p.vpnUsedReq} vpn={p.vpn} loading={p.vpnLoading} onChange={p.onVpnChange} onCompute={p.onVpnCompute} />}
          {tab === "fuentes" && <SourcesTab records={p.evidence} loading={p.evidenceLoading} onLoad={p.onLoadEvidence} pack={p.pack} gathering={p.gathering} onGather={p.onGather} />}
        </div>
      </div>
    </div>
  );
}
