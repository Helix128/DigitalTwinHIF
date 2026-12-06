import { SIMULATION_STATUS } from "../../application/labels";
import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";
import { useRef, useState, type ReactNode } from "react";
import type { DraftPipeline, ProjectDetail, ProposalPatch, SavedProposal } from "../../domain/types";
import { EditableStudyButton } from "../user/EditableStudyButton";
import { IconInfo, IconPlay } from "../ui/icons";
import { LoadingBanner, SkeletonLines, Spinner } from "../ui/Loading";
import { PANEL, Tag } from "./Surface";
import { TabList, TabPanel } from "./Tabs";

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
    <p className="label text-[0.75rem] font-semibold text-ink">{title}</p>
    {items.length ? <ul className="list-disc pl-4 text-[0.75rem] text-ink-muted">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      : <p className="text-[0.75rem] text-ink-subtle">Ninguno informado.</p>}
  </div>
);

export type TaskTab = "probar" | "ajustar" | "proyecto";

interface Props {
  caseReady: boolean; caseSummary: string | null; suggestions: { items: string[]; label: string; loading: boolean };
  defaultProposal: ProposalPatch | null; usedProposal: string; hasResult: boolean;
  draft: ProposalPatch | null; pipeline: DraftPipeline | null; confirmed: boolean; drafting: boolean; simulating: boolean;
  activeTab?: TaskTab; onTabChange?: (tab: TaskTab) => void;
  onDraft: (prompt: string, pdf: File | null) => void; onConfirm: (v: boolean) => void;
  onSimulateDraft: () => void; onSimulateDefault: () => void; onDemo: () => void;
  extra?: ReactNode; project: ProjectDetail | null; onReload: (sp: SavedProposal) => void; onRefine: (instruccion: string) => void;
}

/** Panel INTERVENCIÓN: 3 pestañas limpias (Probar / Ajustar / Proyecto), 1 sola acción Verdigris primaria por estado. */
export function TaskPanel(p: Props) {
  const [localTab, setLocalTab] = useState<TaskTab>("probar");
  const tab = p.activeTab ?? localTab;
  const setTab = p.onTabChange ?? setLocalTab;

  const [prompt, setPrompt] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [refineText, setRefineText] = useState("");
  const [refining, setRefining] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [aiOpen, setAiOpen] = useState(false);

  const hasText = prompt.trim().length > 0;
  const primary: "draft" | "simDraft" | "default" | null = p.draft ? (p.confirmed ? "simDraft" : null) : hasText ? "draft" : p.hasResult ? null : "default";
  const cls = (k: string) => `btn ${primary === k ? "btn-primary" : "btn-secondary"} w-full`;
  const dp = p.defaultProposal;
  const usedName = p.usedProposal === "default_proposal" ? dp?.name ?? "propuesta del estudio" : p.usedProposal;
  // Sin etapas reales: texto único y progreso indeterminado (hallazgo #14).
  const stageText = p.drafting ? (pdf ? "Leyendo el PDF y redactando el borrador…" : "Redactando el borrador…") : null;
  const showAi = aiOpen || hasText || !!p.draft || p.drafting;

  return (
    <div className="flex flex-col">
      <TabList id="task" label="Secciones de intervención" tabs={[{ key: "probar", label: "Probar" }, { key: "ajustar", label: "Ajustar" }, { key: "proyecto", label: "Proyecto" }] as { key: TaskTab; label: string }[]}
        value={tab} onChange={setTab} className="grid grid-cols-3 border-b border-line bg-surface px-2" />

      <TabPanel id="task" tabKey={tab} className="space-y-4 p-3.5">
        {p.caseSummary && <p className="line-clamp-2 rounded-control border border-line bg-surface px-2.5 py-2 text-[0.75rem] leading-relaxed text-ink-muted" title={p.caseSummary}>{p.caseSummary}</p>}

        {tab === "probar" && (
          <div className="space-y-4">
            <section id="propuesta" aria-labelledby="task-step-simulate" className={`${PANEL} scroll-mt-12`}>
              <h3 id="task-step-simulate" className="label text-[0.875rem] font-semibold text-ink">Propuesta del estudio</h3>
              {dp && <p className="mt-1 text-[0.75rem] leading-relaxed text-ink-muted"><b className="font-semibold text-ink">{dp.name}</b>. {dp.summary}</p>}
              <button type="button" className={`${cls("default")} mt-2.5`} disabled={!p.caseReady || p.simulating} aria-busy={p.simulating} onClick={p.onSimulateDefault}>
                {p.simulating ? <Spinner /> : <IconPlay width={14} height={14} />}{p.simulating ? "Simulando…" : "Simular propuesta del estudio"}
              </button>
              {p.hasResult && <p className="mt-2 text-[0.75rem] text-ink-subtle">En simulación: {usedName}. Una propuesta simulada no es una medida aprobada.</p>}
              <button type="button" className="btn btn-ghost btn-sm mt-1.5 w-full" disabled={!p.caseReady || p.simulating} onClick={p.onDemo}
                title="Simula la propuesta del estudio, enciende capas del mapa, consulta fuentes públicas y calcula el costo del atraso">
                Simular con contexto y fuentes
              </button>
            </section>

            <section aria-labelledby="task-step-define" className={PANEL}>
              <div className="flex items-center justify-between gap-2">
                <h3 id="task-step-define" className="label text-[0.875rem] font-semibold text-ink">Otra intervención (opcional)</h3>
                {!showAi && <button type="button" className="btn btn-secondary btn-sm" aria-expanded={false} aria-controls="ai-box" onClick={() => setAiOpen(true)} disabled={!p.caseReady}>Redactar con IA o documento</button>}
              </div>
              {!showAi && <p className="mt-1 text-[0.75rem] text-ink-muted">Describe un cambio o adjunta un PDF y la IA redacta un borrador que tú revisas. Las cifras las calcula el simulador.</p>}
              <div id="ai-box" hidden={!showAi}>
                <span className="mt-1 block text-[0.6875rem] text-ink-subtle">Borrador asistido por IA (Mistral + Inkling)</span>
                <label htmlFor="ai-prompt" className="mt-1 block text-[0.75rem] text-ink-muted">¿Qué quieres probar en esta red?</label>
                <textarea id="ai-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder={PLACEHOLDER}
                  disabled={!p.caseReady}
                  className="field mt-1.5 min-h-[5.5rem] w-full p-2 text-[0.8125rem] leading-relaxed" />

                <div className="mt-2" aria-label="Sugerencias">
                  {p.suggestions.loading ? (
                    <SkeletonLines lines={3} />
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {p.suggestions.items.map((t) => (
                        <button key={t} type="button" onClick={() => setPrompt(t)} disabled={!p.caseReady}
                          className="rounded-control border border-line-strong px-2 py-1 text-left text-[0.75rem] leading-snug text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-45">{t}</button>
                      ))}
                    </div>
                  )}
                  {p.suggestions.label && !p.suggestions.loading && <p className="mt-1 text-[0.6875rem] text-ink-subtle">{p.suggestions.label}</p>}
                </div>

                <div className="mt-2.5 flex items-center gap-2 text-[0.75rem]">
                  <label className="btn btn-ghost btn-sm cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
                    <input ref={file} type="file" accept="application/pdf" className="sr-only" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} />
                    Adjuntar PDF <span className="sr-only">(opcional, documento de respaldo)</span>
                  </label>
                  <span className="min-w-0 flex-1 truncate text-ink-subtle" title={pdf?.name}>{pdf ? pdf.name : "Sin archivo"}</span>
                  {pdf && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPdf(null)} aria-label="Quitar PDF">Quitar</button>}
                </div>

                {!p.draft && (
                  <button type="button" className={`${cls("draft")} mt-2.5`} disabled={p.drafting || !hasText || !p.caseReady} aria-busy={p.drafting}
                    onClick={() => p.onDraft(prompt, pdf)}>
                    {p.drafting && <Spinner />}
                    {p.drafting ? "Redactando…" : "Redactar borrador"}
                  </button>
                )}
                <div aria-live="polite" className="min-h-0">
                  {stageText && <LoadingBanner compact className="mt-2.5" title={stageText} detail="Sin porcentaje: el servidor no informa etapas. Los cálculos de tráfico se ejecutan luego en el simulador." />}
                </div>

                {p.draft && (
                  <div className="mt-3 space-y-2 border-t border-line pt-2.5">
                    <div>
                      <p className="text-[0.875rem] font-semibold text-ink">{p.draft.name}</p>
                      <Tag tone="warning" className="mt-0.5 text-[0.6875rem]">Borrador de IA, no aprobado</Tag>
                    </div>
                    <p className="text-[0.8125rem] text-ink-muted">{p.draft.summary}</p>
                    <p className="text-[0.75rem] text-ink-subtle">
                      {p.draft.signal_overrides.length} cambios de verde, {p.draft.lane_overrides.length} de pistas.
                      Desfases <HelpTip label="desfase" text={GLOSSARY.offset} />: {Object.entries(p.draft.offset_overrides).map(([k, v]) => `${k}=${v}s`).join(", ") || "sin cambios"}
                    </p>
                    <p className="text-[0.75rem] text-ink-subtle">{provenance(p.pipeline)} · la IA no calcula cifras: las calcula el simulador.</p>
                    <details open className="space-y-1.5">
                      <summary className="label cursor-pointer text-[0.75rem] font-semibold text-ink">Supuestos y brechas a revisar</summary>
                      <div className="mt-1 space-y-1.5">
                        <List title="Supuestos" items={p.draft.assumptions} />
                        <List title="Brechas de datos" items={p.draft.data_gaps} />
                        <List title="Páginas fuente" items={p.draft.source_pages} />
                      </div>
                    </details>
                    <label className="flex items-start gap-2 text-[0.8125rem] font-medium">
                      <input type="checkbox" className="mt-0.5" checked={p.confirmed} onChange={(e) => p.onConfirm(e.target.checked)} />
                      Confirmo revisión humana de supuestos y brechas
                    </label>
                    <button type="button" className={cls("simDraft")} onClick={p.onSimulateDraft} disabled={!p.confirmed || p.simulating} aria-busy={p.simulating}>
                      {p.simulating && <Spinner />}
                      {p.simulating ? "Simulando…" : "Simular borrador confirmado"}
                    </button>
                    {!p.confirmed && <p className="flex items-center gap-1.5 text-[0.75rem] text-warning"><IconInfo className="shrink-0" /> Requiere tu confirmación antes de simular.</p>}
                  </div>
                )}
              </div>
            </section>

            {p.caseReady && (p.hasResult || p.draft) && (
              <section aria-label="Refinar propuesta" className={PANEL}>
                {!refining ? (
                  <button type="button" className="btn btn-ghost btn-sm w-full" onClick={() => setRefining(true)} disabled={p.drafting}>Refinar con IA la propuesta actual</button>
                ) : (
                  <div>
                    <label htmlFor="refine" className="label text-[0.875rem] font-semibold text-ink">¿Qué quieres ajustar?</label>
                    <textarea id="refine" rows={2} value={refineText} onChange={(e) => setRefineText(e.target.value)} className="field mt-1.5 w-full p-2 text-[0.8125rem]" placeholder="p. ej.: menos verde a la calle transversal" />
                    <button type="button" className="btn btn-secondary mt-2 w-full" disabled={p.drafting || !refineText.trim()} aria-busy={p.drafting}
                      onClick={() => { p.onRefine(refineText); setRefineText(""); setRefining(false); }}>{p.drafting ? "Redactando…" : "Redactar ajuste"}</button>
                    <p className="mt-1 text-[0.6875rem] text-ink-subtle">El ajuste queda como borrador: tú lo confirmas y el simulador lo mide.</p>
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {tab === "ajustar" && (
          <div className="space-y-4">
            {p.extra}
          </div>
        )}

        {tab === "proyecto" && (
          <div className="space-y-4">
            {p.project && !p.project.editable && (
              <section aria-label="Guardar el estudio" className={`${PANEL} space-y-2`}>
                <p className="text-[0.8125rem] text-ink-muted">Crea una copia editable para guardar propuestas, corridas y calibraciones de este estudio.</p>
                <EditableStudyButton key={p.project.id} study={p.project} />
              </section>
            )}

            <section aria-label="Documentos del proyecto" className={PANEL}>
              <p className="label text-[0.875rem] font-semibold text-ink">Documentos del proyecto</p>
              {p.project && p.project.documents.length > 0 ? (
                <ul className="mt-2 space-y-2 text-[0.8125rem]">
                  {p.project.documents.map((doc) => (
                    <li key={doc.url} className="border-t border-line pt-1.5 first:border-t-0 first:pt-0">
                      <a className="underline" href={doc.url} target="_blank" rel="noreferrer">{doc.title}</a>
                      <p className="text-[0.75rem] text-ink-muted">{doc.source} · {doc.status} · {doc.fetched_at}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-1 text-[0.75rem] text-ink-subtle">Sin documentos adjuntos en este estudio.</p>}
            </section>

            {p.project?.editable && (
              <section aria-label="Propuestas probadas" className={PANEL}>
                <p className="label text-[0.875rem] font-semibold text-ink">Propuestas probadas</p>
                {p.project.saved_proposals.length === 0 ? <p className="mt-1 text-[0.75rem] text-ink-subtle">Aún ninguna. Cada propuesta que simules se guarda aquí con su corrida.</p> : (
                  <ul className="mt-1.5 border-t border-line">
                    {[...p.project.saved_proposals].reverse().map((sp, i) => (
                      <li key={`${sp.created_at}-${i}`} className="flex items-center gap-2 border-b border-line py-1.5 text-[0.75rem]">
                        <span className="min-w-0 flex-1"><span className="block truncate text-ink" title={sp.label}>{sp.label}</span>
                          <span className="text-ink-subtle">{sp.origin === "ia" ? "Borrador de IA" : sp.origin === "caso" ? "del estudio" : sp.origin === "optimizador" ? "optimizador" : "manual"} · {sp.created_at.slice(0, 10)}</span></span>
                        <button type="button" className="btn btn-secondary btn-sm" disabled={p.simulating} onClick={() => p.onReload(sp)}>Recargar</button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {!!p.project?.runs.length && (
              <section aria-label="Historial de corridas" className={PANEL}>
                <p className="label text-[0.875rem] font-semibold text-ink">Historial de corridas ({p.project.runs.length})</p>
                <ul className="mt-1.5 space-y-1.5 text-[0.75rem]">
                  {[...p.project.runs].reverse().map((run) => (
                    <li key={run.id} className="border-t border-line pt-1.5 first:border-t-0 first:pt-0 text-ink-muted">
                      <span className="text-ink">{run.created_at.slice(0, 10)} · {run.label}</span> · {run.proposal_ref}
                      {run.metrics.delta_delay_veh_min != null && <> · Δ {run.metrics.delta_delay_veh_min.toLocaleString("es-CL", { maximumFractionDigits: 1 })} veh·min ({SIMULATION_STATUS}, salida del modelo) <HelpTip label="vehículo-minuto" text={GLOSSARY.vehicleMinutes} /></>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </TabPanel>
    </div>
  );
}
