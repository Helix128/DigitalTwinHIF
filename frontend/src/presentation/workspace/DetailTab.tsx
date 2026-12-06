import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ComparisonResult } from "../../domain/types";
import { fmt, shortLoad, signed } from "../../application/labels";
import { token } from "../ui/token";
import { HelpTip } from "../ui/HelpTip";
import { GLOSSARY } from "../../application/glossary";
import { linkLabel } from "../../application/linkName";

interface Props {
  comparisons: ComparisonResult[]; selected: number; codes: Map<string, string>; highlightId: string | null; onHoverLink: (id: string | null) => void;
  selectedLinkId: string | null; onSelectLink: (id: string | null) => void;
}

/** Pestaña Detalle: colas por calle (T1…Tn) y sensibilidad a la carga; lo técnico va plegado. */
export function DetailTab({ comparisons, selected, codes, highlightId, onHoverLink, selectedLinkId, onSelectLink }: Props) {
  const c = comparisons[Math.min(selected, comparisons.length - 1)];
  const alertMap = new Map(c.spillover_alerts.map((a) => [a.link_id, a]));
  const prop = new Map(c.proposal.link_metrics.map((m) => [m.link_id, m]));
  const chart = comparisons.map((x) => ({ carga: shortLoad(x.demand_label), Base: x.base.total_delay_veh_min, Propuesta: x.proposal.total_delay_veh_min }));
  const col = {
    grid: token("--chart-grid"), axis: token("--ink-subtle"), base: token("--chart-base"),
    prop: token("--chart-proposal"), bg: token("--surface-elevated"), border: token("--border-strong"), ink: token("--ink"),
  };
  return (
    <div className="space-y-4">
      <div>
        <p className="label mb-1 text-title">Máximo en el horizonte, por calle <span className="font-normal text-ink-subtle">(vehículos en cola / capacidad de almacenamiento; no es el estado a una hora)</span> <HelpTip label="capacidad de almacenamiento" text={GLOSSARY.storageCapacity} /> <HelpTip label="calle transversal" text={GLOSSARY.transversal} /></p>
        <table className="data-table" onMouseLeave={() => onHoverLink(null)}>
          <thead><tr><th scope="col" className="!pl-0">Calle</th><th scope="col" className="num">Base</th><th scope="col" className="num">Propuesta</th><th scope="col" className="!pr-0">Alerta en el horizonte</th></tr></thead>
          <tbody>
            {c.base.link_metrics.map((b) => {
              const q = prop.get(b.link_id), a = alertMap.get(b.link_id);
              return (
                <tr key={b.link_id} onMouseEnter={() => onHoverLink(b.link_id)}
                  className={`${highlightId === b.link_id ? "bg-accent-soft" : a ? "bg-negative-soft" : "hover:bg-surface-sunken"}`}>
                  <th scope="row" className="!pl-0 font-normal text-body">
                    <button type="button" aria-pressed={selectedLinkId === b.link_id} onClick={() => onSelectLink(selectedLinkId === b.link_id ? null : b.link_id)}
                      onFocus={() => onHoverLink(b.link_id)} onBlur={() => onHoverLink(null)} className={`rounded-control text-left underline-offset-2 hover:underline ${selectedLinkId === b.link_id ? "font-semibold underline decoration-2" : ""}`}>
                      {selectedLinkId === b.link_id && <span aria-hidden className="mr-0.5">▸</span>}<span className="label mr-1 font-semibold text-ink">{codes.get(b.link_id)}</span>{linkLabel(b.link_name)}{b.is_transversal ? <span className="text-ink-subtle"> (transversal)</span> : ""}
                    </button>
                  </th>
                  <td className="num">{fmt(b.max_queue_veh, 0)}/{fmt(b.storage_capacity_veh, 0)}</td>
                  <td className="num">{q ? `${fmt(q.max_queue_veh, 0)}/${fmt(q.storage_capacity_veh, 0)}` : "—"}</td>
                  <td className={`!pr-0 text-body ${a ? "font-semibold text-negative" : "text-ink-subtle"}`}>{a?.spillback_worsened ? "más derrame" : a?.is_transversal ? "traslado de cola" : a ? "cola mayor" : "sin alerta"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <details className="text-body">
        <summary className="label cursor-pointer text-title font-semibold text-ink">Sensibilidad a la carga de tráfico</summary>
        <p className="mt-1 text-ink-muted">Compara cómo cambia el resultado según la carga. <HelpTip label="sensibilidad a la carga" text={GLOSSARY.loadSensitivity} /></p>
        <table className="data-table mt-2">
          <thead><tr><th scope="col" className="!pl-0">Carga</th><th scope="col" className="num">Dif. demora</th><th scope="col" className="num">Dif. completados</th><th scope="col" className="!pr-0">Estado</th></tr></thead>
          <tbody>
            {comparisons.map((x, i) => (
              <tr key={x.demand_label} className={i === selected ? "bg-accent-soft/70" : ""}>
                <th scope="row" className="!pl-0 font-normal">{shortLoad(x.demand_label)}</th>
                <td className="num">{signed(x.delta_delay_pct)} %</td><td className="num">{signed(x.delta_completed_trips, 0)}</td>
                <td className={`!pr-0 ${x.proposal_rejected_for_spillover || x.spillover_alerts.length ? "font-semibold text-negative" : "text-positive"}`}>
                  {x.proposal_rejected_for_spillover ? "rechazada" : x.spillover_alerts.length ? "con alertas" : "sin alertas"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <figure className="mt-3">
          <figcaption className="label mb-1 text-ink-muted">Demora total (veh·min) por carga</figcaption>
          <div className="h-44" role="img" aria-label="Barras de demora total en vehículo-minutos, Base y Propuesta, por carga">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} barGap={2} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={col.grid} vertical={false} />
                <XAxis dataKey="carga" stroke={col.grid} tickLine={false} tick={{ fill: col.axis, fontSize: 12 }} />
                <YAxis stroke={col.grid} tickLine={false} axisLine={false} width={48} tick={{ fill: col.axis, fontSize: 12 }} tickFormatter={(n) => fmt(Number(n), 0)} />
                <Tooltip cursor={{ fill: col.grid, opacity: 0.4 }} contentStyle={{ background: col.bg, border: `1px solid ${col.border}`, borderRadius: 4, color: col.ink, fontSize: 13 }} formatter={(n) => fmt(Number(n))} />
                <Bar dataKey="Base" fill={col.base} radius={[2, 2, 0, 0]} maxBarSize={30} isAnimationActive={false} />
                <Bar dataKey="Propuesta" fill={col.prop} radius={[2, 2, 0, 0]} maxBarSize={30} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </figure>
      </details>

      <details className="text-body">
        <summary className="label cursor-pointer text-title font-semibold text-ink">Detalle técnico</summary>
        <p className="mt-1.5 text-ink-muted"><b className="label font-semibold text-ink">Lectura del modelo:</b> {c.recommendation}</p>
        {(c.displacement_veh_min ?? 0) > 0 && (
          <p className="mt-1 text-ink-muted"><b className="label font-semibold text-ink">Desplazamiento por escalonar:</b> {fmt(c.displacement_veh_min ?? 0, 1)} veh·min, ya sumados a la demora de la propuesta (supuesto: 1 min movido = 1 min de demora). La huella de demanda cambia porque cambian las horas de salida; los viajes son los mismos.</p>
        )}
        <p className="mt-1 text-ink-subtle">Huella de demanda <HelpTip label="huella de demanda" text={GLOSSARY.fingerprint} /> base: {c.base.demand_fingerprint.slice(0, 12)}… · propuesta: {c.proposal.demand_fingerprint.slice(0, 12)}…</p>
      </details>
    </div>
  );
}
