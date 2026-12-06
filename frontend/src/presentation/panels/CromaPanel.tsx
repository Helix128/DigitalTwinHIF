import type { EvidenceRecord } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";

export function CromaPanel(p: { records: EvidenceRecord[]; loading: boolean; onLoad: () => void }) {
  return (
    <section className="panel p-4" aria-labelledby="croma-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="croma-title" className="text-lg font-semibold">Evidencia pública (Croma)</h2>
        <button onClick={p.onLoad} disabled={p.loading} className="btn btn-secondary">
          {p.loading ? "Consultando…" : "Consultar Croma"}
        </button>
      </div>
      {p.records.length === 0 && (
        <p className="mt-2 text-sm text-ink-muted">
          Trae recorridos, paraderos y normativa publicados por fuentes oficiales chilenas, con fecha y enlace. No entrega aforos ni pérdidas contables.
        </p>
      )}
      {p.records.length > 0 && (
        <ul tabIndex={0} aria-label="Registros de evidencia Croma" className="mt-2 max-h-[28rem] divide-y divide-line overflow-y-auto pr-1">
          {p.records.map((r) => (
            <li key={r.id} className="py-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{r.metric}</span>
                <StatusBadge status={r.status} />
                {r.cached && <span className="rounded-full border border-line-strong px-2 py-px text-[11px] text-ink-muted">en caché</span>}
              </div>
              <p className="mt-1 text-ink">{r.value} <span className="text-ink-subtle">{r.unit} · {r.period} · {r.geography}</span></p>
              <a href={r.source_url} target="_blank" rel="noreferrer" className="mt-1 block break-all text-xs text-accent underline hover:text-accent-hover">
                {r.source_name} — {r.source_url}
              </a>
              <p className="mt-1 text-xs text-ink-subtle">Obtenido {r.fetched_at} vía {r.via}</p>
              {r.notes && <p className="mt-1 text-xs text-ink-muted">{r.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
