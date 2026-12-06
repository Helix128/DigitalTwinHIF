import { useState } from "react";
import type { ComparisonResult, ExplainResult } from "../../domain/types";
import { ApiError } from "../../infrastructure/api/client";
import { useApi } from "../../application/ApiContext";
import { LoadingBanner, Spinner } from "../ui/Loading";

const cache = new Map<string, ExplainResult>();
/** Resumen sin la línea de tiempo (pesada): solo cifras del simulador. */
const slim = (c: ComparisonResult) => {
  const strip = <T extends object>(r: T) => { const { timeline: _t, ...rest } = r as T & { timeline?: unknown }; void _t; return rest; };
  return { ...c, base: strip(c.base), proposal: strip(c.proposal) };
};
const keyOf = (c: ComparisonResult) => [c.demand_label, c.base.demand_fingerprint, c.proposal.demand_fingerprint, c.base.total_delay_veh_min, c.proposal.total_delay_veh_min, c.delta_delay_pct, c.spillover_alerts.length].join("|");
const sourceText = (s: ExplainResult["source"]) => s === "plantilla" ? "Resumen automático · cifras del simulador" : `${s === "inkling" ? "Inkling 2 Mini" : "Mistral"} · cifras del simulador`;

/** "Explícamelo simple": titular, resumen, puntos, siguiente paso y advertencias plegadas; cacheado por resultado. */
export function ExplainBox({ c }: { c: ComparisonResult }) {
  const api = useApi();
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
      {!r && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void go()} disabled={loading} aria-busy={loading}>{loading && <Spinner />}{loading ? "Explicando…" : "Explícamelo simple"}</button>}
      <div aria-live="polite">
        {loading && <LoadingBanner compact className="mt-2" title="Redactando explicación en lenguaje claro…" />}
        {err && <p role="alert" className="mt-1 rounded-control border border-negative/30 bg-negative-soft px-2 py-1 text-body text-ink">{err}</p>}
        {r && (
          <div className="rounded-control border border-line bg-surface-sunken px-3 py-2 text-body">
            <p className="label text-micro font-semibold uppercase tracking-wider text-ink-muted">Borrador de IA · revísalo antes de usarlo</p>
            <p className="mt-1 font-semibold text-ink">{r.titular}</p>
            <p className="mt-1 text-ink-muted">{r.resumen}</p>
            {r.puntos.length > 0 && <ul className="mt-1.5 list-disc pl-5 text-ink-muted">{r.puntos.slice(0, 3).map((x, i) => <li key={i}>{x}</li>)}</ul>}
            {r.que_hacer && <p className="mt-1.5 text-ink"><span className="font-semibold">Siguiente paso: </span>{r.que_hacer}</p>}
            {r.advertencias.length > 0 && (
              <details className="mt-1.5 text-warning">
                <summary className="cursor-pointer text-meta">Ten en cuenta ({r.advertencias.length})</summary>
                <ul className="mt-1 list-disc pl-5">{r.advertencias.slice(0, 2).map((x, i) => <li key={i}>{x}</li>)}</ul>
              </details>
            )}
            <p className="mt-1.5 text-meta text-ink-subtle">{sourceText(r.source)}</p>
          </div>
        )}
      </div>
    </div>
  );
}
