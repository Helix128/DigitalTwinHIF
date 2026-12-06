import type { EvidenceRecord } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";

export function CromaPanel(p: { records: EvidenceRecord[]; loading: boolean; onLoad: () => void }) {
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Evidencia Croma en vivo</h2>
        <button onClick={p.onLoad} disabled={p.loading}
          className="rounded bg-sky-600 px-3 py-1.5 text-sm font-medium hover:bg-sky-500 disabled:opacity-50">
          {p.loading ? "Consultando…" : "Consultar Croma"}
        </button>
      </div>
      {p.records.length === 0 && <p className="mt-2 text-sm text-slate-400">Sin consulta aún. Croma solo aporta antecedentes y normativa publicada.</p>}
      <ul className="mt-3 space-y-2">
        {p.records.map((r) => (
          <li key={r.id} className="rounded border border-slate-700 p-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{r.metric}</span>
              <StatusBadge status={r.status} />
              {r.cached && <span className="rounded bg-slate-700 px-1.5 py-0.5 text-xs text-slate-200">cached</span>}
              <span className="text-xs text-slate-500">vía {r.via}</span>
            </div>
            <p className="text-slate-300">{r.value} <span className="text-slate-500">· {r.unit} · {r.period} · {r.geography}</span></p>
            <a href={r.source_url} target="_blank" rel="noreferrer" className="break-all text-xs text-sky-400 underline">
              {r.source_name} — {r.source_url}
            </a>
            <p className="text-xs text-slate-500">Obtenido: {r.fetched_at}</p>
            {r.notes && <p className="text-xs text-slate-400">{r.notes}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
