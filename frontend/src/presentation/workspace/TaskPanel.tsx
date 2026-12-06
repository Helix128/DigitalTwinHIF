import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DraftPipeline, ProjectDetail, ProposalPatch, SavedProposal } from "../../domain/types";
import { EditableStudyButton } from "../user/EditableStudyButton";
import { StudyGuide } from "./StudyGuide";
import { IconInfo, IconPlay } from "../ui/icons";

const PLACEHOLDER = "Describe qué quieres probar, p. ej.: más verde para salir por Nueva Tajamar en hora punta. Las cifras las calcula el simulador.";

const modelLabel = (m?: string | null) => (!m ? null : /inkling/i.test(m) ? "Inkling 2 Mini" : /mistral/i.test(m) ? "Mistral" : m);
function provenance(p: DraftPipeline | null): string {
  const text = modelLabel(p?.text_model), ocr = modelLabel(p?.ocr_model);
  if (!text && !ocr) return "Redactado por el asistente IA";
  if (ocr && text) return `Leído por ${ocr} → redactado por ${text}`;
  return `Redactado por ${text ?? ocr}`;
}

const List = ({ title, items }: { title: string; items: string[] }) => (
  <div>
    <p className="label text-[0.8125rem] font-semibold text-ink">{title}</p>
    {items.length ? <ul className="list-disc pl-5 text-[0.8125rem] text-ink-muted">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      : <p className="text-[0.8125rem] text-ink-subtle">Ninguno informado.</p>}
  </div>
);

interface Props {
  caseReady: boolean; caseSummary: string | null; suggestions: { items: string[]; label: string; loading: boolean };
  defaultProposal: ProposalPatch | null; usedProposal: string; hasResult: boolean;
  draft: ProposalPatch | null; pipeline: DraftPipeline | null; confirmed: boolean; drafting: boolean; simulating: boolean;
  onDraft: (prompt: string, pdf: File | null) => void; onConfirm: (v: boolean) => void;
  onSimulateDraft: () => void; onSimulateDefault: () => void; onDemo: () => void;
  extra?: ReactNode; project: ProjectDetail | null; onReload: (sp: SavedProposal) => void; onRefine: (instruccion: string) => void;
}

/** Panel TAREA: ¿Qué quieres probar? (IA primero) → atajo con la propuesta del caso. Un solo botón primario por estado. */
export function TaskPanel(p: Props) {
  const [prompt, setPrompt] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [refineText, setRefineText] = useState("");
  const [refining, setRefining] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState(0);
  useEffect(() => {
    setStage(0);
    if (!p.drafting || !pdf) return;
    const t = window.setTimeout(() => setStage(1), 3000);
    return () => window.clearTimeout(t);
  }, [p.drafting, pdf]);

  const hasText = prompt.trim().length > 0;
  const primary: "draft" | "simDraft" | "default" | null = p.draft ? (p.confirmed ? "simDraft" : null) : hasText ? "draft" : p.hasResult ? null : "default";
  const cls = (k: string) => `btn ${primary === k ? "btn-primary" : "btn-secondary"} w-full`;
  const dp = p.defaultProposal;
  const usedName = p.usedProposal === "default_proposal" ? dp?.name ?? "propuesta del caso" : p.usedProposal;
  const stageText = p.drafting ? (pdf && stage === 0 ? "Leyendo PDF con Mistral…" : "Redactando borrador con Inkling 2 Mini…") : null;

  const pick = (s: string) => setPrompt(s);

  return (
    <div className="space-y-5 p-4">
      {p.caseSummary && <p className="line-clamp-3 text-[0.8125rem] text-ink-muted" title={p.caseSummary}>{p.caseSummary}</p>}
      <StudyGuide />
      <section aria-labelledby="task-step-define">
        <h3 id="task-step-define" className="label font-semibold text-ink">1. Definir intervención</h3>
        <label id="task-q" htmlFor="ai-prompt" className="label block text-[1rem] font-semibold text-ink">¿Qué quieres probar?</label>
        <textarea id="ai-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder={PLACEHOLDER}
          disabled={!p.caseReady}
          className="field mt-2 min-h-[6.5rem] w-full p-2.5 text-sm leading-relaxed" />
        <div className="mt-2" aria-label="Sugerencias">
          {p.suggestions.loading ? (
            <div aria-hidden className="space-y-1.5">{[0, 1, 2].map((i) => <div key={i} className="h-7 animate-pulse rounded-control bg-surface-sunken" style={{ width: `${88 - i * 14}%` }} />)}</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {p.suggestions.items.map((t) => (
                <button key={t} type="button" onClick={() => pick(t)} disabled={!p.caseReady}
                  className="rounded-control border border-line-strong px-2 py-1 text-left text-[0.8125rem] leading-snug text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-45">{t}</button>
              ))}
            </div>
          )}
          {p.suggestions.label && !p.suggestions.loading && <p className="mt-1 text-[0.75rem] text-ink-subtle">{p.suggestions.label}</p>}
        </div>
        <div className="mt-3 flex items-center gap-2 text-[0.8125rem]">
          <label className="btn btn-ghost btn-sm cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
            <input ref={file} type="file" accept="application/pdf" className="sr-only" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} />
            Adjuntar PDF <span className="sr-only">(opcional, documento de respaldo)</span>
          </label>
          <span className="min-w-0 flex-1 truncate text-ink-subtle" title={pdf?.name}>{pdf ? pdf.name : "Sin archivo"}</span>
          {pdf && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPdf(null)} aria-label="Quitar PDF">Quitar</button>}
        </div>
        {!p.draft && (
          <button type="button" className={`${cls("draft")} mt-3`} disabled={p.drafting || !hasText || !p.caseReady} aria-busy={p.drafting}
            onClick={() => p.onDraft(prompt, pdf)}>
            {p.drafting ? "Redactando…" : "Redactar borrador"}
          </button>
        )}
        <div aria-live="polite" className="min-h-0">
          {stageText && <p className="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-muted"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-accent" />{stageText}</p>}
        </div>

        {p.draft && (
          <div className="mt-3 space-y-2.5 border-t border-line pt-3">
            <div>
              <p className="font-semibold text-ink">{p.draft.name}</p>
              <p className="label mt-0.5 inline-block rounded-[3px] bg-warning-soft px-1.5 text-[0.75rem] font-semibold text-warning">Borrador de IA, no aprobado</p>
            </div>
            <p className="text-sm text-ink-muted">{p.draft.summary}</p>
            <p className="text-[0.8125rem] text-ink-subtle">
              {p.draft.signal_overrides.length} cambios de verde, {p.draft.lane_overrides.length} de pistas.
              Desfases <HelpTip label="desfase" text={GLOSSARY.offset} />: {Object.entries(p.draft.offset_overrides).map(([k, v]) => `${k}=${v}s`).join(", ") || "sin cambios"}
            </p>
            <p className="text-[0.8125rem] text-ink-subtle">{provenance(p.pipeline)} · la IA no calcula cifras: las calcula el simulador.</p>
            <details open className="space-y-1.5">
              <summary className="label cursor-pointer text-[0.8125rem] font-semibold text-ink">Supuestos y brechas a revisar</summary>
              <div className="mt-1.5 space-y-1.5">
                <List title="Supuestos" items={p.draft.assumptions} />
                <List title="Brechas de datos" items={p.draft.data_gaps} />
                <List title="Páginas fuente" items={p.draft.source_pages} />
              </div>
            </details>
            <label className="flex items-start gap-2 text-sm font-medium">
              <input type="checkbox" className="mt-1" checked={p.confirmed} onChange={(e) => p.onConfirm(e.target.checked)} />
              Confirmo revisión humana de supuestos y brechas
            </label>
            <button type="button" className={cls("simDraft")} onClick={p.onSimulateDraft} disabled={!p.confirmed || p.simulating} aria-busy={p.simulating}>
              {p.simulating ? "Simulando…" : "Simular borrador confirmado"}
            </button>
            {!p.confirmed && <p className="flex items-center gap-1.5 text-[0.8125rem] text-warning"><IconInfo className="shrink-0" /> Requiere tu confirmación antes de simular.</p>}
          </div>
        )}
      </section>

      <section aria-labelledby="task-step-simulate" className="border-t border-line pt-4">
        <h3 id="task-step-simulate" className="label text-[0.9375rem] font-semibold text-ink">2. Simular o ajustar</h3>
        {dp && <p className="mt-1 text-[0.8125rem] text-ink-muted"><b className="font-semibold text-ink">{dp.name}</b>. {dp.summary}</p>}
        <button type="button" className={`${cls("default")} mt-2.5`} disabled={!p.caseReady || p.simulating} aria-busy={p.simulating} onClick={p.onSimulateDefault}>
          <IconPlay width={14} height={14} />{p.simulating ? "Simulando…" : "Simular propuesta por defecto"}
        </button>
        {p.hasResult && <p className="mt-2 text-[0.8125rem] text-ink-subtle">En simulación: {usedName}. Una propuesta simulada no es una medida aprobada.</p>}
        <button type="button" className="btn btn-ghost btn-sm mt-2 w-full" disabled={!p.caseReady || p.simulating} onClick={p.onDemo}
          title="Simula la propuesta por defecto, enciende capas (edificios, recorridos, PC207), consulta fuentes públicas y calcula la pérdida estimada">
          Simular y consultar contexto
        </button>
      </section>

      <details className="space-y-4 border-t border-line pt-4">
        <summary className="label cursor-pointer font-semibold text-ink">3. Herramientas avanzadas</summary>
        {p.extra}
      </details>

      {p.project && !p.project.editable && (
        <section aria-label="Guardar el estudio" className="space-y-2 border-t border-line pt-4">
          <p className="text-sm text-ink-muted">Crea una copia para guardar propuestas, corridas y calibraciones de este estudio.</p>
          <EditableStudyButton key={p.project.id} study={p.project} />
        </section>
      )}
      {p.project && p.project.documents.length > 0 && (
        <details className="border-t border-line pt-4">
          <summary className="label cursor-pointer font-semibold text-ink">Documentos del proyecto</summary>
          <ul className="mt-2 space-y-2 text-sm">
            {p.project.documents.map((doc) => (
              <li key={doc.url}>
                <a className="underline" href={doc.url} target="_blank" rel="noreferrer">{doc.title}</a>
                <p className="text-ink-muted">{doc.source} · {doc.status} · consultado {doc.fetched_at}</p>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!!p.project?.runs.length && (
        <details className="border-t border-line pt-4">
          <summary className="label cursor-pointer font-semibold text-ink">Historial de corridas ({p.project.runs.length})</summary>
          <ul className="mt-2 space-y-2 text-sm">
            {[...p.project.runs].reverse().map((run) => (
              <li key={run.id}>{run.created_at.slice(0, 10)} · {run.label} · {run.proposal_ref}
                {run.metrics.delta_delay_veh_min != null && <> · Δ {run.metrics.delta_delay_veh_min.toLocaleString("es-CL", { maximumFractionDigits: 1 })} veh·min (supuesto) <HelpTip label="vehículo-minuto" text={GLOSSARY.vehicleMinutes} /></>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {p.project?.editable && (
        <section aria-label="Propuestas probadas" className="border-t border-line pt-4">
          <p className="label text-[0.9375rem] font-semibold text-ink">Propuestas probadas</p>
          {p.project.saved_proposals.length === 0 ? <p className="mt-1 text-[0.8125rem] text-ink-subtle">Aún ninguna. Cada propuesta que simules se guarda aquí con su corrida.</p> : (
            <ul className="mt-1 border-t border-line">
              {[...p.project.saved_proposals].reverse().map((sp, i) => (
                <li key={`${sp.created_at}-${i}`} className="flex items-center gap-2 border-b border-line py-1.5 text-[0.8125rem]">
                  <span className="min-w-0 flex-1"><span className="block truncate text-ink" title={sp.label}>{sp.label}</span>
                    <span className="text-ink-subtle">{sp.origin === "ia" ? "Borrador de IA" : sp.origin === "caso" ? "del caso" : sp.origin === "optimizador" ? "optimizador" : "manual"} · {sp.created_at.slice(0, 10)}</span></span>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={p.simulating} onClick={() => p.onReload(sp)}>Recargar</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {p.caseReady && (p.hasResult || p.draft) && (
        <section aria-label="Refinar propuesta" className="border-t border-line pt-4">
          {!refining ? (
            <button type="button" className="btn btn-ghost btn-sm w-full" onClick={() => setRefining(true)} disabled={p.drafting}>Refinar con IA la propuesta actual</button>
          ) : (
            <div>
              <label htmlFor="refine" className="label text-[0.9375rem] font-semibold text-ink">¿Qué quieres ajustar?</label>
              <textarea id="refine" rows={2} value={refineText} onChange={(e) => setRefineText(e.target.value)} className="field mt-1.5 w-full p-2 text-sm" placeholder="p. ej.: menos verde a la calle transversal" />
              <button type="button" className="btn btn-secondary mt-2 w-full" disabled={p.drafting || !refineText.trim()} aria-busy={p.drafting}
                onClick={() => { p.onRefine(refineText); setRefineText(""); setRefining(false); }}>{p.drafting ? "Redactando…" : "Redactar ajuste"}</button>
              <p className="mt-1 text-[0.75rem] text-ink-subtle">El ajuste queda como borrador: tú lo confirmas y el simulador lo mide.</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
