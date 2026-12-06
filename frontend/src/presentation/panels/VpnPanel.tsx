import type { DelayVpnRequest } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";

type NumKey = { [K in keyof DelayVpnRequest]: DelayVpnRequest[K] extends number ? K : never }[keyof DelayVpnRequest];
const FIELDS: { k: NumKey; label: string; min: number; max: number; step: number }[] = [
  { k: "capex_musd", label: "CAPEX (MUSD)", min: 10, max: 500, step: 5 },
  { k: "annual_net_cashflow_musd", label: "Flujo neto anual (MUSD)", min: 1, max: 100, step: 1 },
  { k: "operating_years", label: "Años de operación", min: 1, max: 40, step: 1 },
  { k: "discount_rate_annual", label: "Tasa de descuento anual", min: 0.01, max: 0.2, step: 0.005 },
  { k: "delay_months", label: "Atraso (meses)", min: 0, max: 60, step: 1 },
  { k: "monthly_holding_cost_musd", label: "Costo mensual de espera (MUSD)", min: 0, max: 3, step: 0.05 },
  { k: "redesign_cost_musd", label: "Costo de rediseño (MUSD)", min: 0, max: 100, step: 1 },
  { k: "salvage_value_musd", label: "Valor residual (MUSD)", min: 0, max: 200, step: 5 },
];

export function VpnPanel(p: {
  req: DelayVpnRequest | null; loading: boolean; onChange: (r: DelayVpnRequest) => void; onCompute: () => void;
}) {
  if (!p.req) return null;
  const r = p.req;
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <div className="flex items-center gap-2"><h2 className="text-lg font-semibold">Calculadora B2B · VPN por atraso</h2><StatusBadge status="supuesto" /></div>
      <p className="text-xs text-slate-400">Parámetros ilustrativos editables; no son pérdida auditada.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.k} className="text-sm">
            <span className="flex justify-between"><span>{f.label}</span><b>{r[f.k]}</b></span>
            <input type="range" min={f.min} max={f.max} step={f.step} value={r[f.k]} className="w-full"
              onChange={(e) => p.onChange({ ...r, [f.k]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={r.is_cancelled} onChange={(e) => p.onChange({ ...r, is_cancelled: e.target.checked })} />
        Proyecto cancelado
      </label>
      <button onClick={p.onCompute} disabled={p.loading}
        className="mt-3 rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500 disabled:opacity-50">
        {p.loading ? "Calculando…" : "Calcular VPN"}
      </button>
    </section>
  );
}
