import { useState } from "react";
import type { ProposalPatch } from "../../domain/types";
import { StatusBadge } from "../dashboard/StatusBadge";
import { IconInfo } from "../ui/icons";

const List = ({ title, items }: { title: string; items: string[] }) => (
  <div>
    <h4 className="text-sm font-semibold text-ink">{title}</h4>
    {items.length ? <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink-muted">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      : <p className="mt-1 text-sm text-ink-subtle">Ninguno informado.</p>}
  </div>
);

export function MistralPanel(p: {
  draft: ProposalPatch | null; confirmed: boolean; drafting: boolean; simulating: boolean;
  onDraft: (prompt: string, pdf: File | null) => void; onConfirm: (v: boolean) => void; onSimulate: () => void;
}) {
  const [prompt, setPrompt] = useState("Propón un ajuste de verdes y desfase que reduzca la demora sin trasladar cola a los accesos transversales.");
  const [pdf, setPdf] = useState<File | null>(null);
  return (
    <section className="panel p-4" aria-labelledby="mistral-title">
      <h2 id="mistral-title" className="text-lg font-semibold">Borrador de propuesta con IA (Mistral)</h2>
      <p className="mt-1 text-sm text-ink-muted">La IA redacta el cambio de semáforos o pistas; el simulador lo mide. Nada se simula sin tu confirmación.</p>
      <label className="mt-3 block text-sm text-ink-muted" htmlFor="mistral-prompt">Qué quieres lograr</label>
      <textarea id="mistral-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3}
        className="field mt-1 w-full p-2 text-sm leading-relaxed" />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="text-sm text-ink-muted">
          <span className="sr-only">Documento de respaldo en PDF (opcional)</span>
          <input type="file" accept="application/pdf" onChange={(e) => setPdf(e.target.files?.[0] ?? null)}
            className="max-w-full text-sm file:mr-3 file:rounded-control file:border file:border-line-strong file:bg-surface-sunken file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink hover:file:bg-surface-hover" />
        </label>
        <button onClick={() => p.onDraft(prompt, pdf)} disabled={p.drafting || !prompt.trim()} className="btn btn-secondary">
          {p.drafting ? "Generando…" : "Generar borrador"}
        </button>
      </div>
      {p.draft && (
        <div className="mt-4 space-y-3 rounded-control border border-warning/40 bg-warning-soft p-3">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{p.draft.name}</h3><StatusBadge status="supuesto" /></div>
          <p className="text-sm text-ink-muted">{p.draft.summary}</p>
          <p className="text-xs text-ink-subtle">
            {p.draft.signal_overrides.length} cambios de verde, {p.draft.lane_overrides.length} cambios de pistas.
            Desfases: {Object.entries(p.draft.offset_overrides).map(([k, v]) => `${k}=${v}s`).join(", ") || "sin cambios"}
          </p>
          <List title="Supuestos" items={p.draft.assumptions} />
          <List title="Brechas de datos" items={p.draft.data_gaps} />
          <List title="Páginas fuente" items={p.draft.source_pages} />
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={p.confirmed} onChange={(e) => p.onConfirm(e.target.checked)} />
            Confirmo revisión humana de supuestos y brechas
          </label>
          <button onClick={p.onSimulate} disabled={!p.confirmed || p.simulating} className="btn btn-primary">
            {p.simulating ? "Simulando…" : "Simular borrador confirmado"}
          </button>
          {!p.confirmed && <p className="flex items-center gap-1.5 text-xs text-warning"><IconInfo className="shrink-0" /> Propuesta no aprobada: requiere confirmación explícita antes de simular.</p>}
        </div>
      )}
    </section>
  );
}
