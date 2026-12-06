import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ComparisonResult, DelayVpnResponse, SimulationRunResult } from "../../domain/types";
import { fmt } from "../../application/labels";
import { GLOSSARY } from "../../application/glossary";
import { StatusBadge } from "./StatusBadge";
import { HelpTip } from "../ui/HelpTip";
import { IconAlert } from "../ui/icons";

interface Props {
  comparisons: ComparisonResult[];
  selected: number;
  onSelect: (i: number) => void;
  vpn: DelayVpnResponse | null;
}

const shortLabel = (l: string) => l.split("(")[0].trim();
const signed = (n: number, d = 1) => `${n > 0 ? "+" : ""}${fmt(n, d)}`;
/** Colores de gráfico leídos de los tokens CSS (index.css): cambiar la marca no exige tocar este archivo. */
const token = (name: string, fallback: string) => {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};

function Balance({ title, r }: { title: string; r: SimulationRunResult }) {
  const sum = r.completed_trips + r.pending_in_network + r.pending_external;
  const ok = sum === r.requested_trips;
  return (
    <div className={`rounded-control border p-3 text-sm ${ok ? "border-positive/40 bg-positive-soft" : "border-negative/60 bg-negative-soft"}`} role="status">
      <div className="mb-1 flex items-center justify-between font-semibold">
        <span>{title}</span>
        <span className={ok ? "text-positive" : "text-negative"}>{ok ? "✓ cuadra" : "✗ no cuadra"}</span>
      </div>
      <div className="text-ink-muted">
        {fmt(r.completed_trips, 0)} completados + {fmt(r.pending_in_network, 0)} pendientes en red + {fmt(r.pending_external, 0)} pendientes externos = {fmt(sum, 0)}
        {ok ? " = " : " ≠ "}{fmt(r.requested_trips, 0)} solicitados
      </div>
    </div>
  );
}

function Card({ label, help, children, className = "" }: { label: string; help?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-control bg-surface-sunken p-3 ${className}`}>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="flex items-center gap-1">{label}{help}</span><StatusBadge status="supuesto" />
      </div>
      {children}
    </div>
  );
}

const Pair = ({ base, prop, unit }: { base: number; prop: number; unit: string }) => (
  <>
    <div className="grid grid-cols-2 gap-2">
      <div><div className="text-xs text-ink-subtle">Base</div><div className="text-xl font-semibold">{fmt(base)}</div></div>
      <div><div className="text-xs text-ink-subtle">Propuesta</div><div className="text-xl font-semibold">{fmt(prop)}</div></div>
    </div>
    <div className="mt-1 text-xs text-ink-subtle">{unit}</div>
  </>
);

/** Horas-persona: dependen de una ocupación por modo SUPUESTA; se muestran solo si el backend las envía. */
function PersonHours({ c }: { c: ComparisonResult }) {
  const base = c.base.total_person_delay_hours, prop = c.proposal.total_person_delay_hours;
  if (base == null || prop == null) {
    return <p className="rounded-control border border-line bg-surface-sunken p-3 text-xs text-ink-subtle">Horas-persona: esta versión de la API no las informa.</p>;
  }
  const delta = c.delta_person_delay_hours ?? prop - base;
  const notes = [...new Set([c.base.occupancy_assumption_note, c.proposal.occupancy_assumption_note].filter(Boolean))];
  return (
    <div className="rounded-control bg-surface-sunken p-3" aria-label="Demora en horas-persona">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="flex items-center gap-1">Demora en horas-persona (h·persona)<HelpTip label="horas-persona" text={GLOSSARY.personHours} /></span>
        <StatusBadge status="supuesto" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div><div className="text-xs text-ink-subtle">Base</div><div className="text-xl font-semibold">{fmt(base)}</div></div>
        <div><div className="text-xs text-ink-subtle">Propuesta</div><div className="text-xl font-semibold">{fmt(prop)}</div></div>
        <div><div className="text-xs text-ink-subtle">Δ (Prop − Base)</div>
          <div className={`text-xl font-semibold ${delta <= 0 ? "text-positive" : "text-negative"}`}>{signed(delta)}</div></div>
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        <b className="font-semibold text-ink">Supuesto de ocupación:</b> {notes.length ? notes.join(" · ") : "no informado por la API"}. No es un conteo observado de pasajeros.
      </p>
    </div>
  );
}

const th = "px-3 py-2 font-medium";
const td = "px-3 py-2";

export function Dashboard({ comparisons, selected, onSelect, vpn }: Props) {
  if (comparisons.length === 0) return null;
  const c = comparisons[Math.min(selected, comparisons.length - 1)];
  const sameDemand = comparisons.every((x) =>
    x.base.demand_fingerprint === x.proposal.demand_fingerprint && x.base.requested_trips === x.proposal.requested_trips);
  const alerted = c.proposal_rejected_for_spillover || c.spillover_alerts.length > 0;
  const alertMap = new Map(c.spillover_alerts.map((a) => [a.link_id, a]));
  const propMetrics = new Map(c.proposal.link_metrics.map((m) => [m.link_id, m]));
  const delayChart = comparisons.map((x) => ({
    carga: shortLabel(x.demand_label), Base: x.base.total_delay_veh_min, Propuesta: x.proposal.total_delay_veh_min,
  }));
  const vpnRows = vpn ? [
    { escenario: "Bajo", "VPN con atraso": vpn.delayed_npv_low_musd, "Δ vs base": vpn.delta_npv_low_musd },
    { escenario: "Medio", "VPN con atraso": vpn.delayed_npv_mid_musd, "Δ vs base": vpn.delta_npv_mid_musd },
    { escenario: "Alto", "VPN con atraso": vpn.delayed_npv_high_musd, "Δ vs base": vpn.delta_npv_high_musd },
  ] : null;
  const col = {
    grid: token("--chart-grid", "#263247"), axis: token("--ink-subtle", "#8494ab"), base: token("--chart-base", "#8494ab"),
    prop: token("--chart-proposal", "#5ba8e8"), delta: token("--chart-delta", "#f3766f"), ref: token("--chart-reference", "#eeb553"),
    tipBg: token("--surface-sunken", "#0a0f17"), tipBorder: token("--border-strong", "#3a4862"), ink: token("--ink", "#e9eef6"),
  };
  const tooltipStyle = { contentStyle: { background: col.tipBg, border: `1px solid ${col.tipBorder}`, borderRadius: 6, color: col.ink }, labelStyle: { color: col.ink } };

  return (
    <section className="panel space-y-5 p-4" aria-labelledby="results-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="results-title" className="text-lg font-semibold">Resultado de la simulación</h2>
        <p className="flex items-center gap-1 text-xs text-ink-muted">
          {sameDemand ? "Base y propuesta usan los mismos viajes en todas las cargas" : null}
          <HelpTip label="huella de demanda" text={GLOSSARY.fingerprint} />
        </p>
      </div>
      <p className="-mt-3 max-w-[75ch] text-sm text-ink-muted">
        Son <b className="font-semibold text-ink">proyecciones</b> de un modelo con demanda sintética (<StatusBadge status="supuesto" />), no resultados observados.
        {!sameDemand && (
          <strong className="mt-1 flex items-center gap-1.5 text-negative">
            <IconAlert className="shrink-0" /> Base y propuesta NO comparten la misma demanda en al menos una carga: comparación no válida.
          </strong>
        )}
      </p>

      <div role="tablist" aria-label="Carga de demanda" className="flex flex-wrap gap-2">
        {comparisons.map((x, i) => (
          <button key={x.demand_label} role="tab" aria-selected={i === selected} onClick={() => onSelect(i)}
            className={`rounded-control border px-3 py-1.5 text-sm transition-colors ${i === selected
              ? "border-accent bg-accent-soft font-semibold text-ink" : "border-line-strong bg-surface-sunken text-ink-muted hover:bg-surface-hover hover:text-ink"}`}>
            {x.demand_label}
          </button>
        ))}
      </div>

      {alerted && (
        <div role="alert" className="rounded-control border border-negative/70 bg-negative-soft p-3">
          <div className="flex items-start gap-2 font-semibold text-negative">
            <IconAlert className="mt-0.5 shrink-0" width={18} height={18} />
            <span>{c.proposal_rejected_for_spillover ? "Propuesta rechazada: traslada la cola a otro acceso" : "La propuesta genera alertas de traslado de cola"}. No está aprobada.</span>
            <HelpTip label="spillback" text={GLOSSARY.spillback} side="bottom" />
          </div>
          <p className="mt-1 text-sm text-ink">Reduce la demora total, pero desplaza o agrava colas en accesos. Queda como propuesta en revisión, no como medida aprobada.</p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-ink-muted">
            {c.spillover_alerts.map((a) => (
              <li key={a.link_id}><span className="text-ink">{a.link_name}</span>: cola máx {a.base_max_queue} → {a.proposal_max_queue} veh ({signed(a.delta_queue, 0)}){a.is_transversal ? ", transversal" : ""}{a.spillback_worsened ? ", el derrame empeora" : ""}. {a.reason}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        <Card label="Demora total (veh·min)" help={<HelpTip label="demora total" text={GLOSSARY.delay} />}>
          <Pair base={c.base.total_delay_veh_min} prop={c.proposal.total_delay_veh_min} unit="veh·min en el horizonte simulado" />
        </Card>
        <Card label="Cambio en la demora">
          <div className={`text-xl font-semibold ${c.delta_delay_veh_min <= 0 ? "text-positive" : "text-negative"}`}>{signed(c.delta_delay_veh_min)} veh·min</div>
          <div className="mt-1 text-sm text-ink-muted">{signed(c.delta_delay_pct)} % frente a la base</div>
        </Card>
        <Card label="Cambio en viajes completados">
          <div className={`text-xl font-semibold ${c.delta_completed_trips >= 0 ? "text-positive" : "text-negative"}`}>{signed(c.delta_completed_trips, 0)}</div>
          <div className="mt-1 text-xs text-ink-subtle">viajes, propuesta − base</div>
        </Card>
        <Card label="Demora media por viaje">
          <Pair base={c.base.avg_delay_per_trip_min} prop={c.proposal.avg_delay_per_trip_min} unit="min por viaje" />
        </Card>
      </div>

      <PersonHours c={c} />

      <div>
        <h3 className="mb-2 flex items-center gap-1 text-sm font-semibold">Balance de viajes <HelpTip label="balance de viajes" text={GLOSSARY.balance} /></h3>
        <div className="grid gap-3 md:grid-cols-2">
          <Balance title="Base" r={c.base} />
          <Balance title="Propuesta" r={c.proposal} />
        </div>
      </div>

      <p className="rounded-control bg-surface-sunken p-3 text-sm"><strong className="font-semibold">Lectura del modelo:</strong> <span className="text-ink-muted">{c.recommendation}</span></p>

      <div>
        <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
          Cola máxima por acceso (veh) <StatusBadge status="supuesto" /><HelpTip label="spillback" text={GLOSSARY.spillback} />
        </h3>
        <div className="overflow-x-auto rounded-control border border-line">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">Cola máxima por acceso (veh), base y propuesta</caption>
            <thead className="bg-surface-sunken text-xs text-ink-muted">
              <tr><th scope="col" className={th}>Acceso</th><th scope="col" className={`${th} text-right`}>Base red</th><th scope="col" className={`${th} text-right`}>Base externa</th><th scope="col" className={`${th} text-right`}>Prop. red</th><th scope="col" className={`${th} text-right`}>Prop. externa</th><th scope="col" className={th}>Estado</th></tr>
            </thead>
            <tbody>
              {c.base.link_metrics.map((b) => {
                const p = propMetrics.get(b.link_id);
                const a = alertMap.get(b.link_id);
                const worse = !!a && (a.delta_queue > 0 || a.spillback_worsened);
                return (
                  <tr key={b.link_id} className={`border-t border-line ${a ? "bg-negative-soft" : ""}`}>
                    <th scope="row" className={`${td} font-normal`}>{b.link_name}{b.is_transversal ? <span className="text-ink-subtle"> (transversal)</span> : ""}</th>
                    <td className={`${td} text-right`}>{fmt(b.max_queue_veh, 0)}/{fmt(b.storage_capacity_veh, 0)}</td>
                    <td className={`${td} text-right`}>{fmt(b.max_external_queue_veh, 0)}</td>
                    <td className={`${td} text-right`}>{p ? `${fmt(p.max_queue_veh, 0)}/${fmt(p.storage_capacity_veh, 0)}` : "—"}</td>
                    <td className={`${td} text-right`}>{p ? fmt(p.max_external_queue_veh, 0) : "—"}</td>
                    <td className={`${td} whitespace-nowrap ${a ? "font-semibold text-negative" : "text-ink-subtle"}`}>{a ? (worse ? "empeora / se traslada" : "se traslada") : "sin alerta"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">Sensibilidad a la demanda <StatusBadge status="supuesto" /></h3>
        <div className="overflow-x-auto rounded-control border border-line">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">Sensibilidad de demanda</caption>
            <thead className="bg-surface-sunken text-xs text-ink-muted">
              <tr><th scope="col" className={th}>Carga</th><th scope="col" className={`${th} text-right`}>Demora base</th><th scope="col" className={`${th} text-right`}>Demora prop.</th><th scope="col" className={`${th} text-right`}>Δ %</th><th scope="col" className={`${th} text-right`}>Δ completados</th><th scope="col" className={th}>Estado</th></tr>
            </thead>
            <tbody>
              {comparisons.map((x, i) => (
                <tr key={x.demand_label} className={`border-t border-line ${i === selected ? "bg-accent-soft/60" : ""}`}>
                  <th scope="row" className={`${td} font-normal`}>{x.demand_label}</th>
                  <td className={`${td} text-right`}>{fmt(x.base.total_delay_veh_min)}</td><td className={`${td} text-right`}>{fmt(x.proposal.total_delay_veh_min)}</td>
                  <td className={`${td} text-right`}>{signed(x.delta_delay_pct)} %</td><td className={`${td} text-right`}>{signed(x.delta_completed_trips, 0)}</td>
                  <td className={`${td} whitespace-nowrap ${x.proposal_rejected_for_spillover || x.spillover_alerts.length ? "font-semibold text-negative" : "text-positive"}`}>
                    {x.proposal_rejected_for_spillover ? "rechazada (derrame)" : x.spillover_alerts.length ? "con alertas" : "sin alertas"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-4 2xl:grid-cols-2">
        <figure className="rounded-control bg-surface-sunken p-3">
          <figcaption className="mb-2 flex items-center gap-2 text-sm font-semibold">Demora total por carga (veh·min) <StatusBadge status="supuesto" /></figcaption>
          <div className="h-60" role="img" aria-label="Barras de demora total base y propuesta por carga">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={delayChart}>
                <CartesianGrid stroke={col.grid} strokeDasharray="3 3" />
                <XAxis dataKey="carga" stroke={col.axis} tick={{ fill: col.axis, fontSize: 12 }} />
                <YAxis stroke={col.axis} tick={{ fill: col.axis, fontSize: 12 }} />
                <Tooltip {...tooltipStyle} formatter={(v) => fmt(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Base" fill={col.base} radius={[3, 3, 0, 0]} /><Bar dataKey="Propuesta" fill={col.prop} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </figure>

        {vpn && vpnRows && (
          <figure className="rounded-control bg-surface-sunken p-3" aria-label="Rango VPN">
            <figcaption className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
              Rango VPN por atraso o rediseño ({vpn.currency}) <StatusBadge status={vpn.data_status} /><HelpTip label="rango VPN B2B" text={GLOSSARY.vpn} />
            </figcaption>
            {/* Lectura numérica fija: el rango se lee sin depender del hover del gráfico. */}
            <dl className="mb-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4" aria-label="Lectura numérica del VPN">
              <div className="rounded-control border border-line p-2">
                <dt className="text-xs text-ink-subtle">VPN base</dt>
                <dd className="text-lg font-semibold">{fmt(vpn.base_npv_musd, 2)}</dd>
                <dd className="text-xs text-ink-subtle">{vpn.currency}, sin atraso</dd>
              </div>
              {vpnRows.map((r) => (
                <div key={r.escenario} className="rounded-control border border-line p-2">
                  <dt className="text-xs text-ink-subtle">{r.escenario}</dt>
                  <dd className="text-lg font-semibold">{fmt(r["VPN con atraso"], 2)}</dd>
                  <dd className={`text-xs font-medium ${r["Δ vs base"] < 0 ? "text-negative" : "text-positive"}`}>Δ {signed(r["Δ vs base"], 2)} {vpn.currency}</dd>
                </div>
              ))}
            </dl>
            <div className="h-48" role="img" aria-label="Rango de VPN bajo, medio y alto">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={vpnRows}>
                  <CartesianGrid stroke={col.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="escenario" stroke={col.axis} tick={{ fill: col.axis, fontSize: 12 }} />
                  <YAxis stroke={col.axis} tick={{ fill: col.axis, fontSize: 12 }} />
                  <Tooltip {...tooltipStyle} formatter={(v) => fmt(Number(v), 2)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <ReferenceLine y={vpn.base_npv_musd} stroke={col.ref} strokeDasharray="4 4" label={{ value: `VPN base ${fmt(vpn.base_npv_musd, 2)}`, fill: col.ref, fontSize: 11 }} />
                  <ReferenceLine y={0} stroke={col.axis} />
                  <Bar dataKey="VPN con atraso" fill={col.prop} radius={[3, 3, 0, 0]} /><Bar dataKey="Δ vs base" fill={col.delta} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-ink-muted">{vpn.assumptions_summary}</p>
          </figure>
        )}
      </div>
    </section>
  );
}
