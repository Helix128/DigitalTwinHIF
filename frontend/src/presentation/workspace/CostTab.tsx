import { useEffect, useRef } from "react";
import type { DelayVpnRequest, DelayVpnResponse } from "../../domain/types";
import { fmt, signed } from "../../application/labels";
import { StatusBadge } from "../dashboard/StatusBadge";
import { IconInfo } from "../ui/icons";
import { HelpTip } from "../ui/HelpTip";
import { GLOSSARY } from "../../application/glossary";

type NumKey = { [K in keyof DelayVpnRequest]: DelayVpnRequest[K] extends number ? K : never }[keyof DelayVpnRequest];
const FIELDS: { k: NumKey; label: string; unit: string; min: number; max: number; step: number; d: number; help?: string }[] = [
  { k: "capex_musd", label: "Inversión", unit: "MUSD", min: 10, max: 500, step: 5, d: 0 },
  { k: "annual_net_cashflow_musd", label: "Flujo neto anual", help: GLOSSARY.annualCashflow, unit: "MUSD", min: 1, max: 100, step: 1, d: 0 },
  { k: "operating_years", label: "Años de operación", unit: "años", min: 1, max: 40, step: 1, d: 0 },
  { k: "discount_rate_annual", label: "Tasa de descuento anual", help: GLOSSARY.discountRate, unit: "%", min: 0.01, max: 0.2, step: 0.005, d: 3 },
  { k: "delay_months", label: "Atraso", unit: "meses", min: 0, max: 60, step: 1, d: 0 },
  { k: "monthly_holding_cost_musd", label: "Costo mensual de espera", help: GLOSSARY.holdingCost, unit: "MUSD", min: 0, max: 3, step: 0.05, d: 2 },
  { k: "redesign_cost_musd", label: "Costo de rediseño", unit: "MUSD", min: 0, max: 100, step: 1, d: 0 },
  { k: "salvage_value_musd", label: "Valor residual", help: GLOSSARY.salvageValue, unit: "MUSD", min: 0, max: 200, step: 5, d: 0 },
];
const changed = (a: DelayVpnRequest | null, b: DelayVpnRequest | null) => !!a && !!b && JSON.stringify(a) !== JSON.stringify(b);

/** Rango Bajo/Medio/Alto del VPN con atraso (titular + tabla + procedencia). Compartido por Costo y Decisión. */
export function VpnRange({ vpn, stale = false }: { vpn: DelayVpnResponse; stale?: boolean }) {
  const rows = [
    { k: "Bajo", v: vpn.delayed_npv_low_musd, d: vpn.delta_npv_low_musd },
    { k: "Medio", v: vpn.delayed_npv_mid_musd, d: vpn.delta_npv_mid_musd },
    { k: "Alto", v: vpn.delayed_npv_high_musd, d: vpn.delta_npv_high_musd },
  ];
  const losses = rows.map((x) => -x.d);
  const lo = Math.min(...losses), hi = Math.max(...losses);
  return (
    <div className={stale ? "opacity-60" : ""}>
      <p className="text-title font-semibold leading-snug">
        {hi > 0 ? <>Pérdida estimada hoy: entre {fmt(Math.max(lo, 0), 2)} y {fmt(hi, 2)} <span className="font-normal text-ink-muted">{vpn.currency}</span></> : "Sin pérdida estimada con estos supuestos"}
      </p>
      <table className="data-table mt-1" aria-label="Lectura numérica del VPN">
        <thead><tr><th scope="col" className="!pl-0">Escenario <HelpTip label="escenarios bajo, medio y alto" text={GLOSSARY.scenarios} /></th><th scope="col" className="num">VPN con atraso</th><th scope="col" className="num !pr-0">Cambio</th></tr></thead>
        <tbody>
          <tr><th scope="row" className="!pl-0 font-normal">Sin atraso</th><td className="num">{fmt(vpn.base_npv_musd, 2)}</td><td className="num !pr-0 text-ink-subtle">—</td></tr>
          {rows.map((x) => (
            <tr key={x.k}><th scope="row" className="!pl-0 font-normal">{x.k}</th><td className="num">{fmt(x.v, 2)}</td><td className={`num !pr-0 font-semibold ${x.d < 0 ? "text-negative" : "text-positive"}`}>{signed(x.d, 2)}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-meta text-ink-subtle">{vpn.currency}. VPN: valor presente neto. <StatusBadge status={vpn.data_status} /> {vpn.assumptions_summary}</p>
    </div>
  );
}

/** Pestaña Costo del atraso: VPN presentado como «pérdida estimada hoy», en rango. */
export function CostTab(p: {
  req: DelayVpnRequest | null; usedReq: DelayVpnRequest | null; vpn: DelayVpnResponse | null; loading: boolean;
  onChange: (r: DelayVpnRequest) => void; onCompute: () => void;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const wasLoading = useRef(false);
  // El foco no debe caer a BODY al terminar el cálculo: si se perdió, vuelve al botón.
  useEffect(() => {
    if (wasLoading.current && !p.loading && (!document.activeElement || document.activeElement === document.body)) btnRef.current?.focus();
    wasLoading.current = p.loading;
  }, [p.loading]);
  if (!p.req) return <p className="text-body text-ink-muted">Carga un caso para editar los supuestos financieros.</p>;
  const r = p.req, vpn = p.vpn;
  const stale = !!vpn && changed(r, p.usedReq);
  return (
    <div className="space-y-3">
      <p className="text-body text-ink-muted">VPN del atraso: cuánto valor se pierde hoy si la obra se atrasa o se rediseña. <HelpTip label="VPN del atraso" text={GLOSSARY.delayVpn} /> Valores ilustrativos <StatusBadge status="supuesto" />.</p>
      {vpn ? (
        <VpnRange vpn={vpn} stale={stale} />
      ) : <p className="text-body text-ink-subtle">Calcula para ver entre qué valores queda el proyecto si se atrasa.</p>}
      <button ref={btnRef} type="button" onClick={() => { if (!p.loading) p.onCompute(); }} aria-disabled={p.loading || undefined} aria-busy={p.loading} className="btn btn-secondary btn-sm w-full">
        {p.loading ? "Calculando…" : "Calcular pérdida estimada"}
      </button>
      {stale && <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-body font-medium text-warning"><IconInfo className="shrink-0" /> Cambiaste los supuestos: vuelve a calcular.</p>}
      <details className="text-body">
        <summary className="label cursor-pointer text-title font-semibold text-ink">Supuestos que puedes cambiar</summary>
        <div className="mt-2 space-y-2.5">
          {FIELDS.map((f) => {
            const displayValue = f.k === "discount_rate_annual" ? fmt(r[f.k] * 100, 1) : fmt(r[f.k], f.d);
            return <div key={f.k}>
              <span className="flex items-baseline justify-between gap-2"><span className="text-ink-muted">{f.label} {f.help && <HelpTip label={f.label} text={f.help} />}</span><span><b className="font-semibold text-ink">{displayValue}</b> <span className="text-ink-subtle">{f.unit}</span></span></span>
              <input aria-label={f.label} aria-valuetext={f.k === "discount_rate_annual" ? `${displayValue} %` : undefined} type="range" min={f.min} max={f.max} step={f.step} value={r[f.k]} className="mt-0.5 w-full" onChange={(e) => p.onChange({ ...r, [f.k]: Number(e.target.value) })} />
            </div>;
          })}
          <label className="flex items-center gap-2 text-ink-muted"><input type="checkbox" checked={r.is_cancelled} onChange={(e) => p.onChange({ ...r, is_cancelled: e.target.checked })} /> Proyecto cancelado</label>
        </div>
      </details>
    </div>
  );
}
