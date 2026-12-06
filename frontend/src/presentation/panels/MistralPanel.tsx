import { useState } from "react";
import type { ProposalPatch } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";

const List = ({ title, items }: { title: string; items: string[] }) => (
  <div>
    <h4 className="text-sm font-semibold text-slate-200">{title}</h4>
    {items.length ? <ul className="list-disc pl-5 text-sm text-slate-300">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      : <p className="text-sm text-slate-500">Ninguno informado.</p>}
  </div>
);

export function MistralPanel(p: {
  draft: ProposalPatch | null; confirmed: boolean; drafting: boolean; simulating: boolean;
  onDraft: (prompt: string, pdf: File | null) => void; onConfirm: (v: boolean) => void; onSimulate: () => void;
}) {
  const [prompt, setPrompt] = useState("Propón un ajuste de verdes y desfase que reduzca la demora sin trasladar cola a los accesos transversales.");
  const [pdf, setPdf] = useState<File | null>(null);
  return (
    <section className="rounded-lg border border-slate-700 bg-slate-900 p-4">
      <h2 className="text-lg font-semibold">Borrador de propuesta (Mistral)</h2>
      <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3}
        className="mt-2 w-full rounded border border-slate-600 bg-slate-800 p-2 text-sm" />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <input type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} className="text-sm" />
        <button onClick={() => p.onDraft(prompt, pdf)} disabled={p.drafting || !prompt.trim()}
          className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium hover:bg-violet-500 disabled:opacity-50">
          {p.drafting ? "Generando…" : "Generar borrador"}
        </button>
      </div>
      {p.draft && (
        <div className="mt-4 space-y-3 rounded border border-amber-700 bg-amber-950/30 p-3">
          <div className="flex items-center gap-2"><h3 className="font-semibold">{p.draft.name}</h3><StatusBadge status="supuesto" /></div>
          <p className="text-sm text-slate-300">{p.draft.summary}</p>
          <p className="text-xs text-slate-400">
            {p.draft.signal_overrides.length} cambios de verde · {p.draft.lane_overrides.length} cambios de pistas ·
            offsets: {Object.entries(p.draft.offset_overrides).map(([k, v]) => `${k}=${v}s`).join(", ") || "—"}
          </p>
          <List title="Supuestos" items={p.draft.assumptions} />
          <List title="Brechas de datos" items={p.draft.data_gaps} />
          <List title="Páginas fuente" items={p.draft.source_pages} />
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={p.confirmed} onChange={(e) => p.onConfirm(e.target.checked)} />
            Confirmo revisión humana de supuestos y brechas
          </label>
          <button onClick={p.onSimulate} disabled={!p.confirmed || p.simulating}
            className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40">
            {p.simulating ? "Simulando…" : "Simular borrador confirmado"}
          </button>
          {!p.confirmed && <p className="text-xs text-amber-400">Propuesta no aprobada: requiere confirmación explícita antes de simular.</p>}
        </div>
      )}
    </section>
  );
}
