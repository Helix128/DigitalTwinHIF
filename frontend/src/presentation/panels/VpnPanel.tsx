import type { DelayVpnRequest } from "../../domain/types";
import { GLOSSARY } from "../../application/glossary";
import { fmt } from "../../application/labels";
import { StatusBadge } from "../dashboard/StatusBadge";
import { HelpTip } from "../ui/HelpTip";
import { IconInfo } from "../ui/icons";

type NumKey = { [K in keyof DelayVpnRequest]: DelayVpnRequest[K] extends number ? K : never }[keyof DelayVpnRequest];
const FIELDS: { k: NumKey; label: string; min: number; max: number; step: number; d: number }[] = [
  { k: "capex_musd", label: "Inversión (CAPEX, MUSD)", min: 10, max: 500, step: 5, d: 0 },
  { k: "annual_net_cashflow_musd", label: "Flujo neto anual (MUSD)", min: 1, max: 100, step: 1, d: 0 },
  { k: "operating_years", label: "Años de operación", min: 1, max: 40, step: 1, d: 0 },
  { k: "discount_rate_annual", label: "Tasa de descuento anual", min: 0.01, max: 0.2, step: 0.005, d: 3 },
  { k: "delay_months", label: "Atraso (meses)", min: 0, max: 60, step: 1, d: 0 },
  { k: "monthly_holding_cost_musd", label: "Costo mensual de espera (MUSD)", min: 0, max: 3, step: 0.05, d: 2 },
  { k: "redesign_cost_musd", label: "Costo de rediseño (MUSD)", min: 0, max: 100, step: 1, d: 0 },
  { k: "salvage_value_musd", label: "Valor residual (MUSD)", min: 0, max: 200, step: 5, d: 0 },
];

/** true si los sliders cambiaron después del último cálculo de VPN. */
const changed = (a: DelayVpnRequest | null, b: DelayVpnRequest | null) => !!a && !!b && JSON.stringify(a) !== JSON.stringify(b);

export function VpnPanel(p: {
  req: DelayVpnRequest | null; usedReq: DelayVpnRequest | null; hasResult: boolean; loading: boolean;
  onChange: (r: DelayVpnRequest) => void; onCompute: () => void;
}) {
  if (!p.req) return null;
  const r = p.req;
  const stale = p.hasResult && changed(r, p.usedReq);
  return (
    <section className="panel p-4" aria-labelledby="vpn-title">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="vpn-title" className="text-lg font-semibold">Costo del atraso (VPN B2B)</h2>
        <StatusBadge status="supuesto" />
        <HelpTip label="rango VPN B2B" text={GLOSSARY.vpn} />
      </div>
      <p className="mt-1 text-sm text-ink-muted">Ajusta los supuestos del proyecto y calcula cuánto valor se pierde si la obra se atrasa o se rediseña. Son valores ilustrativos, no una pérdida auditada.</p>
      <div className="mt-4 grid gap-x-5 gap-y-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.k} className="text-sm">
            <span className="flex items-baseline justify-between gap-2">
              <span className="text-ink-muted">{f.label}</span>
              <b className="font-semibold text-ink">{fmt(r[f.k], f.d)}</b>
            </span>
            <input type="range" min={f.min} max={f.max} step={f.step} value={r[f.k]} className="mt-1 w-full"
              onChange={(e) => p.onChange({ ...r, [f.k]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-ink-muted">
        <input type="checkbox" checked={r.is_cancelled} onChange={(e) => p.onChange({ ...r, is_cancelled: e.target.checked })} />
        Proyecto cancelado
      </label>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button onClick={p.onCompute} disabled={p.loading} className="btn btn-primary">
          {p.loading ? "Calculando…" : "Calcular VPN"}
        </button>
        {stale && (
          <p role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs font-medium text-warning">
            <IconInfo className="shrink-0" /> Parámetros modificados — presiona Calcular VPN
          </p>
        )}
        {!p.hasResult && !p.loading && <p className="text-xs text-ink-subtle">El rango aparece junto a los resultados de la simulación.</p>}
      </div>
    </section>
  );
}
