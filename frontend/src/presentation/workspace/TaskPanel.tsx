import { useEffect, useMemo, useRef, useState } from "react";
import { SIMULATION_STATUS } from "../../application/labels";
import { GLOSSARY } from "../../application/glossary";
import { aiExamples } from "../../application/aiExamples";
import type { CaseDetail, DraftPipeline, ProjectDetail, ProposalPatch, SavedProposal } from "../../domain/types";
import { copy } from "../copy/workspace";
import { ActionBar, type BarAction } from "../ui/ActionBar";
import { Button } from "../ui/Button";
import { HelpTip } from "../ui/HelpTip";
import { IconInfo, IconPlay } from "../ui/icons";
import { LoadingBanner, SkeletonLines } from "../ui/Loading";
import { Section } from "../ui/Section";
import { EditableStudyButton } from "../user/EditableStudyButton";
import { AdjustPanel, type AdjustProps } from "./AdjustPanel";
import { planProbar } from "./probarPlan";
import { Tag } from "./Surface";
import { TabList, TabPanel } from "./Tabs";

const c = copy.probar;
const modelLabel = (m?: string | null) => (!m ? null : /inkling/i.test(m) ? "Inkling 2 Mini" : /mistral/i.test(m) ? "Mistral" : m);
function provenance(p: DraftPipeline | null): string {
  const text = modelLabel(p?.text_model), ocr = modelLabel(p?.ocr_model);
  if (!text && !ocr) return c.viaDefault;
  if (ocr && text) return c.viaBoth(ocr, text);
  return c.viaOne((text ?? ocr)!);
}

const List = ({ title, items }: { title: string; items: string[] }) => (
  <div>
    <p className="label text-meta font-semibold text-ink">{title}</p>
    {items.length ? <ul className="list-disc pl-4 text-meta text-ink-muted">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
      : <p className="text-meta text-ink-subtle">{c.none}</p>}
  </div>
);

export type TaskTab = "probar" | "ajustar" | "proyecto";

type AdjustPassthrough = Omit<AdjustProps, "detail" | "project" | "selectedLinkId" | "onSelectLink" | "simulating">;
interface Props {
  caseReady: boolean; caseSummary: string | null; detail?: CaseDetail | null; suggestions: { items: string[]; label: string; loading: boolean };
  defaultProposal: ProposalPatch | null; usedProposal: string; hasResult: boolean;
  draft: ProposalPatch | null; pipeline: DraftPipeline | null; confirmed: boolean; drafting: boolean; simulating: boolean;
  activeTab?: TaskTab; onTabChange?: (tab: TaskTab) => void;
  onDraft: (prompt: string, pdf: File | null) => void; onConfirm: (v: boolean) => void;
  onSimulateDraft: () => void; onSimulateDefault: () => void; onDemo: () => void;
  adjust: AdjustPassthrough; selectedLinkId?: string | null; onSelectLink?: (id: string | null) => void;
  project: ProjectDetail | null; onReload: (sp: SavedProposal) => void; onRefine: (instruccion: string) => void;
}

/** Panel INTERVENCIÓN: Probar / Ajustar / Proyecto. Resumen del caso una vez en la cabecera; una sola acción primaria por estado; un único aviso de procedencia al pie. */
export function TaskPanel(p: Props) {
  const [localTab, setLocalTab] = useState<TaskTab>("probar");
  const tab = p.activeTab ?? localTab;
  const setTab = p.onTabChange ?? setLocalTab;

  const [prompt, setPrompt] = useState("");
  const [pdf, setPdf] = useState<File | null>(null);
  const [refineText, setRefineText] = useState("");
  const [refining, setRefining] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  // Al abrir «Redactar con IA» el botón desaparece: el foco pasa al campo para no caer a <body>.
  useEffect(() => { if (aiOpen) promptRef.current?.focus(); }, [aiOpen]);
  const examples = useMemo(() => aiExamples(p.detail ?? null), [p.detail]);

  const hasText = prompt.trim().length > 0;
  const dp = p.defaultProposal;
  const usedName = p.usedProposal === "default_proposal" ? dp?.name ?? "propuesta del estudio" : p.usedProposal;
  const stageText = p.drafting ? (pdf ? c.readingPdf : c.writing) : null;
  const showAi = aiOpen || hasText || !!p.draft || p.drafting;

  const plan = planProbar({ caseReady: p.caseReady, hasText, hasDraft: !!p.draft, confirmed: p.confirmed, hasResult: p.hasResult, refining, refineText });
  const busyAny = p.simulating || p.drafting;
  const doRefine = () => { p.onRefine(refineText); setRefineText(""); setRefining(false); };
  const actions: Record<string, { label: string; run: () => void; busy?: boolean; icon?: React.ReactNode; title?: string }> = {
    simDefault: { label: p.simulating ? c.simulating : c.simulate, run: p.onSimulateDefault, busy: p.simulating, icon: <IconPlay width={14} height={14} /> },
    demo: { label: c.demo, run: p.onDemo, title: c.demoHint },
    draft: { label: p.drafting ? c.drafting : c.draft, run: () => p.onDraft(prompt, pdf), busy: p.drafting },
    simDraft: { label: p.simulating ? c.simulating : c.simDraft, run: p.onSimulateDraft, busy: p.simulating },
    refineOpen: { label: c.refineOpen, run: () => setRefining(true) },
    refine: { label: p.drafting ? c.drafting : c.refine, run: doRefine, busy: p.drafting },
  };
  const pr = actions[plan.primary];
  const more: BarAction[] = plan.more.map((k) => ({ key: k, label: actions[k].label, onClick: actions[k].run, title: actions[k].title, disabled: !p.caseReady || busyAny }));

  return (
    <div id="panel-intervencion" tabIndex={-1} className="flex flex-col outline-none">
      {p.caseSummary && <div className="border-b border-line px-3.5 py-2"><p className="line-clamp-2 text-meta text-ink-muted" title={p.caseSummary}>{p.caseSummary}</p></div>}
      <TabList id="task" label={copy.tabs.label} tabs={[{ key: "probar", label: copy.tabs.probar }, { key: "ajustar", label: copy.tabs.ajustar }, { key: "proyecto", label: copy.tabs.proyecto }] as { key: TaskTab; label: string }[]}
        value={tab} onChange={setTab} className="grid grid-cols-3 border-b border-line bg-surface px-2" />

      <TabPanel id="task" tabKey={tab} className="space-y-4 p-3.5">
        {tab === "probar" && (
          <>
            <Section id="propuesta" title={c.studyTitle} className="scroll-mt-12"
              help={dp ? <><b className="font-semibold text-ink">{dp.name}</b>. {dp.summary}</> : undefined}>
              {p.hasResult && <p className="text-meta text-ink-subtle">{c.inSimulation(usedName)}</p>}
            </Section>

            <Section title={c.otherTitle} help={!showAi ? c.otherHelp : undefined}
              actions={!showAi && <Button size="sm" aria-expanded={false} aria-controls="ai-box" disabled={!p.caseReady} onClick={() => setAiOpen(true)}>{c.aiOpen}</Button>}>
              <div id="ai-box" hidden={!showAi} className="space-y-2.5">
                <p className="text-meta text-ink-subtle">{c.aiLabel}</p>
                <div>
                  <label htmlFor="ai-prompt" className="block text-body text-ink-muted">{c.promptLabel}</label>
                  <textarea id="ai-prompt" ref={promptRef} value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder={c.promptPlaceholder(examples.prompt)} disabled={!p.caseReady}
                    className="field mt-1.5 min-h-[5.5rem] w-full p-2 text-body" />
                </div>
                <div aria-label={c.suggestions}>
                  {p.suggestions.loading ? <SkeletonLines lines={3} /> : (
                    <div className="flex flex-wrap gap-1">
                      {p.suggestions.items.map((t) => (
                        <button key={t} type="button" onClick={() => setPrompt(t)} disabled={!p.caseReady}
                          className="rounded-control border border-line-strong px-2 py-1 text-left text-meta text-ink-muted hover:bg-surface-hover hover:text-ink disabled:opacity-45">{t}</button>
                      ))}
                    </div>
                  )}
                  {p.suggestions.label && !p.suggestions.loading && <p className="mt-1 text-meta text-ink-subtle">{p.suggestions.label}</p>}
                </div>
                <div className="flex items-center gap-2 text-meta">
                  <label className="btn btn-ghost btn-sm cursor-pointer text-body has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
                    <input ref={file} type="file" accept="application/pdf" className="sr-only" onChange={(e) => setPdf(e.target.files?.[0] ?? null)} />
                    {c.attach} <span className="sr-only">{c.attachSr}</span>
                  </label>
                  <span className="min-w-0 flex-1 truncate text-ink-subtle" title={pdf?.name}>{pdf ? pdf.name : c.noFile}</span>
                  {pdf && <Button variant="ghost" size="sm" onClick={() => setPdf(null)} aria-label={c.removePdfLabel}>{c.removePdf}</Button>}
                </div>
                <div aria-live="polite">{stageText && <LoadingBanner compact title={stageText} detail={c.draftingDetail} />}</div>

                {p.draft && (
                  <div className="space-y-2 border-t border-line pt-2.5">
                    <div>
                      <p className="text-title text-ink">{p.draft.name}</p>
                      <Tag tone="warning" className="mt-0.5">{c.draftBadge}</Tag>
                    </div>
                    <p className="text-body text-ink-muted">{p.draft.summary}</p>
                    <p className="text-meta text-ink-subtle">
                      {c.draftCounts(p.draft.signal_overrides.length, p.draft.lane_overrides.length)}{" "}
                      {c.offsets} <HelpTip label="desfase" text={GLOSSARY.offset} />: {Object.entries(p.draft.offset_overrides).map(([k, v]) => `${k}=${v}s`).join(", ") || c.offsetsNone}
                    </p>
                    <p className="text-meta text-ink-subtle">{provenance(p.pipeline)}</p>
                    <details open className="space-y-1.5">
                      <summary className="label cursor-pointer text-meta font-semibold text-ink">{c.reviewTitle}</summary>
                      <div className="mt-1 space-y-1.5">
                        <List title={c.assumptions} items={p.draft.assumptions} />
                        <List title={c.gaps} items={p.draft.data_gaps} />
                        <List title={c.pages} items={p.draft.source_pages} />
                      </div>
                    </details>
                    <label className="flex items-start gap-2 text-body font-medium">
                      <input type="checkbox" className="mt-0.5" checked={p.confirmed} onChange={(e) => p.onConfirm(e.target.checked)} />
                      {c.confirm}
                    </label>
                    {!p.confirmed && <p className="flex items-center gap-1.5 text-meta text-warning"><IconInfo className="shrink-0" /> {c.needConfirm}</p>}
                  </div>
                )}
              </div>
            </Section>

            {refining && (
              <Section title={c.refineLabel} bare={false}>
                <label htmlFor="refine" className="sr-only">{c.refineLabel}</label>
                <textarea id="refine" rows={2} value={refineText} onChange={(e) => setRefineText(e.target.value)} className="field w-full p-2 text-body" placeholder={c.refinePlaceholder(examples.refine)} />
                <p className="mt-1 text-meta text-ink-subtle">{c.refineNote}</p>
                <Button variant="ghost" size="sm" className="mt-1" onClick={() => { setRefining(false); setRefineText(""); }}>Cancelar</Button>
              </Section>
            )}

            <ActionBar sticky moreLabel={c.moreActions}
              primary={{ label: pr.label, onClick: pr.run, busy: pr.busy, icon: pr.icon, title: pr.title, disabled: plan.primaryDisabled || (busyAny && !pr.busy) }}
              more={more} />
          </>
        )}

        {tab === "ajustar" && (
          <AdjustPanel {...p.adjust} detail={p.detail ?? null} project={p.project} simulating={p.simulating}
            selectedLinkId={p.selectedLinkId ?? null} onSelectLink={p.onSelectLink ?? (() => {})} />
        )}

        {tab === "proyecto" && (
          <>
            {p.project && !p.project.editable && (
              <Section title="Guardar el estudio" help={copy.proyecto.saveCopy}>
                <EditableStudyButton key={p.project.id} study={p.project} />
              </Section>
            )}

            <Section title={copy.proyecto.docs}>
              {p.project && p.project.documents.length > 0 ? (
                <ul className="space-y-2 text-body">
                  {p.project.documents.map((doc) => (
                    <li key={doc.url} className="border-t border-line pt-1.5 first:border-t-0 first:pt-0">
                      <a className="underline" href={doc.url} target="_blank" rel="noreferrer">{doc.title}</a>
                      <p className="text-meta text-ink-muted">{doc.source} · {doc.status} · {doc.fetched_at}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-meta text-ink-subtle">{copy.proyecto.noDocs}</p>}
            </Section>

            {p.project?.editable && (
              <Section title={copy.proyecto.tried}>
                {p.project.saved_proposals.length === 0 ? <p className="text-meta text-ink-subtle">{copy.proyecto.noTried}</p> : (
                  <ul className="border-t border-line">
                    {[...p.project.saved_proposals].reverse().map((sp, i) => (
                      <li key={`${sp.created_at}-${i}`} className="flex items-center gap-2 border-b border-line py-1.5 text-meta">
                        <span className="min-w-0 flex-1"><span className="block truncate text-ink" title={sp.label}>{sp.label}</span>
                          <span className="text-ink-subtle">{copy.proyecto.origin[sp.origin] ?? copy.proyecto.origin.manual} · {sp.created_at.slice(0, 10)}</span></span>
                        <Button size="sm" disabled={p.simulating} onClick={() => p.onReload(sp)}>{copy.proyecto.reload}</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {!!p.project?.runs.length && (
              <Section title={copy.proyecto.runs(p.project.runs.length)}>
                <ul className="space-y-1.5 text-meta">
                  {[...p.project.runs].reverse().map((run) => (
                    <li key={run.id} className="border-t border-line pt-1.5 first:border-t-0 first:pt-0 text-ink-muted">
                      <span className="text-ink">{run.created_at.slice(0, 10)} · {run.label}</span> · {run.proposal_ref}
                      {run.metrics.delta_delay_veh_min != null && <> · Δ {run.metrics.delta_delay_veh_min.toLocaleString("es-CL", { maximumFractionDigits: 1 })} veh·min ({SIMULATION_STATUS}, salida del modelo) <HelpTip label="vehículo-minuto" text={GLOSSARY.vehicleMinutes} /></>}
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}
      </TabPanel>
      <p className="border-t border-line px-3.5 py-2 text-meta text-ink-subtle">{copy.provenance}</p>
    </div>
  );
}
