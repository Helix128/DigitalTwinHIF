import { useState } from "react";
import type { ComparisonResult, ExplainResult } from "../../domain/types";
import { ApiError, api } from "../../infrastructure/api/client";

const cache = new Map<string, ExplainResult>();
/** Resumen sin la línea de tiempo (pesada): solo cifras del simulador. */
const slim = (c: ComparisonResult) => {
  const strip = <T extends object>(r: T) => { const { timeline: _t, ...rest } = r as T & { timeline?: unknown }; void _t; return rest; };
  return { ...c, base: strip(c.base), proposal: strip(c.proposal) };
};
const keyOf = (c: ComparisonResult) => [c.demand_label, c.base.demand_fingerprint, c.proposal.demand_fingerprint, c.base.total_delay_veh_min, c.proposal.total_delay_veh_min, c.delta_delay_pct, c.spillover_alerts.length].join("|");
const sourceText = (s: ExplainResult["source"]) => s === "plantilla" ? "Texto de plantilla con cifras del simulador" : `Redactado por ${s === "inkling" ? "Inkling 2 Mini" : "Mistral"} con cifras del simulador`;

/** "Explícamelo simple": texto, puntos y advertencias; cacheado por resultado. */
export function ExplainBox({ c }: { c: ComparisonResult }) {
  const k = keyOf(c);
  const [r, setR] = useState<ExplainResult | null>(cache.get(k) ?? null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    const hit = cache.get(k);
    if (hit) { setR(hit); return; }
    setLoading(true); setErr(null);
    try { const x = await api.explain(slim(c)); cache.set(k, x); setR(x); }
    catch (e) { setErr(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Esta función aún no está disponible en el servidor." : "No pude explicarlo ahora. Reintenta en un momento."); }
    finally { setLoading(false); }
  };
  return (
    <div className="mt-2">
      {!r && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void go()} disabled={loading} aria-busy={loading}>{loading ? "Explicando…" : "Explícamelo simple"}</button>}
      <div aria-live="polite">
        {loading && <p className="mt-1 flex items-center gap-2 text-[0.8125rem] text-ink-muted"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-accent" />Redactando la explicación…</p>}
        {err && <p role="alert" className="mt-1 border-l-2 border-negative bg-negative-soft px-2 py-1 text-[0.8125rem] text-ink">{err}</p>}
        {r && (
          <div className="border-l-2 border-accent bg-surface-sunken px-3 py-2 text-[0.8125rem]">
            <p className="font-semibold text-ink">{r.veredicto}</p>
            {r.texto && <p className="mt-1 text-ink-muted">{r.texto}</p>}
            {r.puntos.length > 0 && <ul className="mt-1 list-disc pl-5 text-ink-muted">{r.puntos.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            {r.advertencias.length > 0 && <ul className="mt-1 list-disc pl-5 text-warning">{r.advertencias.map((x, i) => <li key={i}>{x}</li>)}</ul>}
            <p className="mt-1 text-[0.75rem] text-ink-subtle">{sourceText(r.source)}. No es una medida aprobada.</p>
          </div>
        )}
      </div>
    </div>
  );
}
