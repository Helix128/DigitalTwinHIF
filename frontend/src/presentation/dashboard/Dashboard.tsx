import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ComparisonResult, DelayVpnResponse, SimulationRunResult } from "../../domain/types";
import { fmt } from "../../application/labels";
import { StatusBadge } from "./StatusBadge";

interface Props {
  comparisons: ComparisonResult[];
  selected: number;
  onSelect: (i: number) => void;
  vpn: DelayVpnResponse | null;
}

const shortLabel = (l: string) => l.split("(")[0].trim();

function Balance({ title, r }: { title: string; r: SimulationRunResult }) {
  const sum = r.completed_trips + r.pending_in_network + r.pending_external;
  const ok = sum === r.requested_trips;
  return (
    <div className={`rounded border p-3 text-sm ${ok ? "border-emerald-700 bg-emerald-950/40" : "border-red-600 bg-red-950/50"}`} role="status">
      <div className="mb-1 flex items-center justify-between font-semibold">
        <span>{title}</span>
        <span className={ok ? "text-emerald-300" : "text-red-300"}>{ok ? "✓ cuadra" : "✗ no cuadra"}</span>
      </div>
      <div className="tabular-nums text-slate-300">
        {fmt(r.completed_trips, 0)} completados + {fmt(r.pending_in_network, 0)} pendientes en red + {fmt(r.pending_external, 0)} pendientes externos = {fmt(sum, 0)}
        {ok ? " = " : " ≠ "}{fmt(r.requested_trips, 0)} solicitados
      </div>
    </div>
  );
}

function Kpi({ label, base, prop, unit }: { label: string; base: number; prop: number; unit: string }) {
  return (
    <div className="rounded border border-slate-700 bg-slate-900 p-3">
      <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
        <span>{label}</span><StatusBadge status="supuesto" />
      </div>
      <div className="grid grid-cols-2 gap-2 tabular-nums">
        <div><div className="text-[11px] text-slate-500">Base</div><div className="text-lg font-semibold">{fmt(base)}</div></div>
        <div><div className="text-[11px] text-slate-500">Propuesta</div><div className="text-lg font-semibold">{fmt(prop)}</div></div>
      </div>
      <div className="text-[11px] text-slate-500">{unit}</div>
    </div>
  );
}

/** Horas-persona: dependen de una ocupación por modo SUPUESTA; se muestran solo si el backend las envía. */
function PersonHours({ c }: { c: ComparisonResult }) {
  const base = c.base.total_person_delay_hours, prop = c.proposal.total_person_delay_hours;
  if (base == null || prop == null) {
    return <p className="rounded border border-slate-700 bg-slate-900 p-2 text-xs text-slate-500">Horas-persona: no informadas por esta versión de la API.</p>;
  }
  const delta = c.delta_person_delay_hours ?? prop - base;
  const notes = [...new Set([c.base.occupancy_assumption_note, c.proposal.occupancy_assumption_note].filter(Boolean))];
  return (
    <div className="rounded border border-fuchsia-800/60 bg-slate-900 p-3" aria-label="Demora en horas-persona">
      <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
        <span>Demora en horas-persona (h·persona)</span><StatusBadge status="supuesto" />
      </div>
      <div className="grid grid-cols-3 gap-2 tabular-nums">
        <div><div className="text-[11px] text-slate-500">Base</div><div className="text-lg font-semibold">{fmt(base)}</div></div>
        <div><div className="text-[11px] text-slate-500">Propuesta</div><div className="text-lg font-semibold">{fmt(prop)}</div></div>
        <div><div className="text-[11px] text-slate-500">Δ (Prop − Base)</div>
          <div className={`text-lg font-semibold ${delta <= 0 ? "text-emerald-300" : "text-red-300"}`}>{delta > 0 ? "+" : ""}{fmt(delta)}</div></div>
      </div>
      <p className="mt-1 text-[11px] text-slate-400">
        <b>Supuesto de ocupación:</b> {notes.length ? notes.join(" · ") : "no informado por la API"}. No es un conteo observado de pasajeros.
      </p>
    </div>
  );
}

export function Dashboard({ comparisons, selected, onSelect, vpn }: Props) {
  if (comparisons.length === 0) {
    return <p className="p-4 text-slate-400">Sin resultados. Ejecuta la simulación para ver el comparador.</p>;
  }
  const c = comparisons[Math.min(selected, comparisons.length - 1)];
  const sameDemand = comparisons.every((x) =>
    x.base.demand_fingerprint === x.proposal.demand_fingerprint && x.base.requested_trips === x.proposal.requested_trips);
  const alerted = c.proposal_rejected_for_spillover || c.spillover_alerts.length > 0;
  const alertMap = new Map(c.spillover_alerts.map((a) => [a.link_id, a]));
  const propMetrics = new Map(c.proposal.link_metrics.map((m) => [m.link_id, m]));
  const delayChart = comparisons.map((x) => ({
    carga: shortLabel(x.demand_label), Base: x.base.total_delay_veh_min, Propuesta: x.proposal.total_delay_veh_min,
  }));
  const vpnChart = vpn && [
    { escenario: "Bajo", "VPN con atraso": vpn.delayed_npv_low_musd, "Δ vs base": vpn.delta_npv_low_musd },
    { escenario: "Medio", "VPN con atraso": vpn.delayed_npv_mid_musd, "Δ vs base": vpn.delta_npv_mid_musd },
    { escenario: "Alto", "VPN con atraso": vpn.delayed_npv_high_musd, "Δ vs base": vpn.delta_npv_high_musd },
  ];

  return (
    <section className="space-y-4 text-slate-100" aria-label="Dashboard de resultados">
      <p className="rounded border border-slate-700 bg-slate-900 p-2 text-xs text-slate-400">
        Estas cifras son <strong>proyecciones</strong> de un modelo con demanda sintética (<StatusBadge status="supuesto" />), no resultados observados.{" "}
        {sameDemand
          ? "Base y propuesta usan exactamente los mismos viajes en todas las cargas (mismo demand_fingerprint y solicitados)."
          : <strong className="text-red-300">⚠ Base y propuesta NO comparten la misma demanda en al menos una carga: comparación no válida.</strong>}
      </p>

      <div role="tablist" aria-label="Carga de demanda" className="flex flex-wrap gap-2">
        {comparisons.map((x, i) => (
          <button key={x.demand_label} role="tab" aria-selected={i === selected} onClick={() => onSelect(i)}
            className={`rounded px-3 py-1.5 text-sm ring-1 focus-visible:outline-2 focus-visible:outline-sky-400 ${i === selected ? "bg-sky-700 ring-sky-400" : "bg-slate-800 ring-slate-600 hover:bg-slate-700"}`}>
            {x.demand_label}
          </button>
        ))}
      </div>

      {alerted && (
        <div role="alert" className="rounded border-2 border-red-500 bg-red-950 p-3">
          <div className="font-bold text-red-300">
            ⚠ {c.proposal_rejected_for_spillover ? "Propuesta rechazada por traslado de cola / derrame" : "Alertas de traslado de cola"}: NO está aprobada.
          </div>
          <p className="mt-1 text-sm text-red-200">Reduce la demora total pero desplaza o agrava colas en accesos; es una propuesta en revisión, no una medida aprobada.</p>
          <ul className="mt-2 list-disc pl-5 text-sm text-red-200">
            {c.spillover_alerts.map((a) => (
              <li key={a.link_id}>{a.link_name}: cola máx {a.base_max_queue} → {a.proposal_max_queue} veh ({a.delta_queue >= 0 ? "+" : ""}{a.delta_queue}){a.is_transversal ? " · transversal" : ""}{a.spillback_worsened ? " · derrame empeora" : ""} — {a.reason}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Demora total (veh·min)" base={c.base.total_delay_veh_min} prop={c.proposal.total_delay_veh_min} unit="veh·min, horizonte simulado" />
        <div className="rounded border border-slate-700 bg-slate-900 p-3">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-400"><span>Δ demora</span><StatusBadge status="supuesto" /></div>
          <div className={`text-lg font-semibold tabular-nums ${c.delta_delay_veh_min <= 0 ? "text-emerald-300" : "text-red-300"}`}>{fmt(c.delta_delay_veh_min)} veh·min</div>
          <div className="tabular-nums text-sm text-slate-300">{fmt(c.delta_delay_pct)} %</div>
        </div>
        <div className="rounded border border-slate-700 bg-slate-900 p-3">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-400"><span>Δ viajes completados</span><StatusBadge status="supuesto" /></div>
          <div className={`text-lg font-semibold tabular-nums ${c.delta_completed_trips >= 0 ? "text-emerald-300" : "text-red-300"}`}>{c.delta_completed_trips > 0 ? "+" : ""}{fmt(c.delta_completed_trips, 0)}</div>
          <div className="text-[11px] text-slate-500">Propuesta − Base</div>
        </div>
        <Kpi label="Demora media por viaje (min)" base={c.base.avg_delay_per_trip_min} prop={c.proposal.avg_delay_per_trip_min} unit="min/viaje" />
      </div>

      <PersonHours c={c} />

      <div className="grid gap-3 md:grid-cols-2">
        <Balance title="Base" r={c.base} />
        <Balance title="Propuesta" r={c.proposal} />
      </div>

      <p className="rounded border border-slate-700 bg-slate-900 p-3 text-sm"><strong>Recomendación del modelo:</strong> {c.recommendation}</p>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="mb-1 text-left text-sm font-semibold">Cola máxima por acceso (veh) <StatusBadge status="supuesto" /></caption>
          <thead className="text-xs text-slate-400">
            <tr><th scope="col" className="p-1">Acceso</th><th scope="col">Base red</th><th scope="col">Base externa</th><th scope="col">Prop. red</th><th scope="col">Prop. externa</th><th scope="col">Estado</th></tr>
          </thead>
          <tbody>
            {c.base.link_metrics.map((b) => {
              const p = propMetrics.get(b.link_id);
              const a = alertMap.get(b.link_id);
              const worse = !!a && (a.delta_queue > 0 || a.spillback_worsened);
              return (
                <tr key={b.link_id} className={`border-t border-slate-800 tabular-nums ${a ? "bg-red-950/40" : ""}`}>
                  <th scope="row" className="p-1 font-normal">{b.link_name}{b.is_transversal ? " (transversal)" : ""}</th>
                  <td>{fmt(b.max_queue_veh, 0)}/{fmt(b.storage_capacity_veh, 0)}</td>
                  <td>{fmt(b.max_external_queue_veh, 0)}</td>
                  <td>{p ? `${fmt(p.max_queue_veh, 0)}/${fmt(p.storage_capacity_veh, 0)}` : "—"}</td>
                  <td>{p ? fmt(p.max_external_queue_veh, 0) : "—"}</td>
                  <td className={a ? "font-semibold text-red-300" : "text-slate-500"}>{a ? (worse ? "⚠ empeora / se traslada" : "⚠ se traslada") : "sin alerta"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="mb-1 text-left text-sm font-semibold">Sensibilidad de demanda <StatusBadge status="supuesto" /></caption>
          <thead className="text-xs text-slate-400">
            <tr><th scope="col" className="p-1">Carga</th><th scope="col">Demora base</th><th scope="col">Demora prop.</th><th scope="col">Δ %</th><th scope="col">Δ completados</th><th scope="col">Estado</th></tr>
          </thead>
          <tbody>
            {comparisons.map((x, i) => (
              <tr key={x.demand_label} className={`border-t border-slate-800 tabular-nums ${i === selected ? "bg-slate-800/60" : ""}`}>
                <th scope="row" className="p-1 font-normal">{x.demand_label}</th>
                <td>{fmt(x.base.total_delay_veh_min)}</td><td>{fmt(x.proposal.total_delay_veh_min)}</td>
                <td>{fmt(x.delta_delay_pct)} %</td><td>{x.delta_completed_trips > 0 ? "+" : ""}{fmt(x.delta_completed_trips, 0)}</td>
                <td className={x.proposal_rejected_for_spillover || x.spillover_alerts.length ? "font-semibold text-red-300" : "text-emerald-300"}>
                  {x.proposal_rejected_for_spillover ? "rechazada (derrame)" : x.spillover_alerts.length ? "con alertas" : "sin alertas"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <figure className="rounded border border-slate-700 bg-slate-900 p-3">
        <figcaption className="mb-2 text-sm font-semibold">Demora total por carga (veh·min) <StatusBadge status="supuesto" /></figcaption>
        <div className="h-64" role="img" aria-label="Barras de demora total base y propuesta por carga">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={delayChart}>
              <CartesianGrid stroke="#334155" strokeDasharray="3 3" />
              <XAxis dataKey="carga" stroke="#94a3b8" /><YAxis stroke="#94a3b8" />
              <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #475569" }} formatter={(v) => fmt(Number(v))} />
              <Legend />
              <Bar dataKey="Base" fill="#64748b" /><Bar dataKey="Propuesta" fill="#38bdf8" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>

      {vpn && vpnChart && (
        <figure className="rounded border border-slate-700 bg-slate-900 p-3">
          <figcaption className="mb-2 text-sm font-semibold">
            Rango VPN por atraso/rediseño ({vpn.currency}) <StatusBadge status={vpn.data_status} />
          </figcaption>
          <div className="h-64" role="img" aria-label="Rango de VPN bajo, medio y alto">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={vpnChart}>
                <CartesianGrid stroke="#334155" strokeDasharray="3 3" />
                <XAxis dataKey="escenario" stroke="#94a3b8" /><YAxis stroke="#94a3b8" />
                <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #475569" }} formatter={(v) => fmt(Number(v), 2)} />
                <Legend />
                <ReferenceLine y={vpn.base_npv_musd} stroke="#fbbf24" strokeDasharray="4 4" label={{ value: `VPN base ${fmt(vpn.base_npv_musd, 2)}`, fill: "#fbbf24", fontSize: 11 }} />
                <ReferenceLine y={0} stroke="#94a3b8" />
                <Bar dataKey="VPN con atraso" fill="#a78bfa" /><Bar dataKey="Δ vs base" fill="#f87171" />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-slate-400">{vpn.assumptions_summary}</p>
        </figure>
      )}
    </section>
  );
}
