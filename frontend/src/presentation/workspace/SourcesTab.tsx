import type { EvidenceRecord } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";
import { cleanSource, host } from "../../application/labels";

/** Pestaña Fuentes públicas (Croma): recorridos, paraderos y normativa con fecha y enlace. */
export function SourcesTab(p: { records: EvidenceRecord[]; loading: boolean; onLoad: () => void }) {
  return (
    <div>
      <p className="text-[0.8125rem] text-ink-muted">Recorridos, paraderos y normativa publicados por fuentes oficiales chilenas, con fecha y enlace. No incluye aforos ni pérdidas contables.</p>
      <button type="button" onClick={p.onLoad} disabled={p.loading} aria-busy={p.loading} className="btn btn-secondary btn-sm mt-2">
        {p.loading ? "Consultando…" : "Consultar fuentes públicas"}
      </button>
      {p.records.length > 0 ? (
        <ul aria-label="Registros de evidencia Croma" className="mt-3 border-t border-line">
          {p.records.map((r) => (
            <li key={r.id} className="border-b border-line py-2.5 text-[0.8125rem]">
              <p className="flex flex-wrap items-center gap-2"><span className="font-semibold text-ink">{r.metric}</span><StatusBadge status={r.status} />
                {r.cached && <span className="label rounded-full border border-line-strong px-1.5 text-2xs text-ink-muted">en caché</span>}</p>
              <p className="mt-0.5 text-ink">{r.value} <span className="text-ink-subtle">{r.unit} · {r.period} · {r.geography}</span></p>
              <p className="mt-0.5 text-ink-muted" title={r.source_name}>{cleanSource(r.source_name)} · <a href={r.source_url} target="_blank" rel="noreferrer" title={r.source_url}>{host(r.source_url)}</a></p>
              <p className="mt-0.5 text-ink-subtle">Obtenido {r.fetched_at} vía {r.via}</p>
              {r.notes && <p className="mt-0.5 text-ink-muted">{r.notes}</p>}
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-[0.8125rem] text-ink-subtle">Aún sin registros. El Executive Brief cita los que consultes.</p>}
    </div>
  );
}
