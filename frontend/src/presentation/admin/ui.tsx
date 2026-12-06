import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LoadingBanner, SkeletonLines } from "../ui/Loading";

/** Carga una sección; `reload` vuelve a pedir sin parpadeo. */
export function useLoad<T>(fn: () => Promise<T>, onAuthLost: () => void) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(async () => {
    try { setData(await fn()); setError(null); }
    catch (e) {
      const err = e as { status?: number; message?: string };
      if (err.status === 401) onAuthLost();
      else setError(err.message ?? "Error desconocido");
    } finally { setLoading(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void run(); }, [run]);
  return { data, error, loading, reload: run, setData };
}

export function Section({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <header>
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <p className="text-sm text-ink-muted">{hint}</p>
      </header>
      {children}
    </section>
  );
}

export function Loadable<T>({ state, children }: { state: { data: T | null; error: string | null; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.error && !state.data) {
    return (
      <div className="rounded-md border border-line bg-negative-soft p-3 text-sm text-negative">
        <p>{state.error}</p>
        <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={state.reload}>Reintentar</button>
      </div>
    );
  }
  if (!state.data) {
    return (
      <LoadingBanner title="Cargando panel de administración…" detail="Consultando cuotas, caché y estado de servicios.">
        <SkeletonLines lines={3} className="mt-3" />
      </LoadingBanner>
    );
  }
  return <>{children(state.data)}</>;
}

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface-elevated p-4">
      {title && <h3 className="label mb-2 text-sm font-semibold text-ink">{title}</h3>}
      {children}
    </div>
  );
}

export function Table({ head, rows, empty = "Sin datos." }: { head: { label: string; num?: boolean }[]; rows: ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-ink-subtle">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table w-full text-sm">
        <thead><tr>{head.map((h) => <th key={h.label} scope="col" className={`text-left ${h.num ? "num" : ""}`}>{h.label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={head[j]?.num ? "num" : ""}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const hot = pct >= 80;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-2 w-full min-w-24 overflow-hidden rounded-full bg-surface-sunken">
      <div className={`h-full ${hot ? "bg-negative" : "bg-accent"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

const ST: Record<string, string> = {
  observado: "bg-positive-soft text-positive", publicado: "bg-accent-soft text-accent",
  estimado: "bg-warning-soft text-warning", supuesto: "bg-surface-sunken text-ink-muted",
};
export function Badge({ children, tone }: { children: ReactNode; tone?: string }) {
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${tone ?? "bg-surface-sunken text-ink-muted"}`}>{children}</span>;
}
export const StateBadge = ({ estado }: { estado?: string | null }) => estado ? <Badge tone={ST[estado]}>{estado}</Badge> : <span className="text-ink-subtle">—</span>;
