import { useEffect, useMemo, useState } from "react";
import {
  buildAdjustModel, deriveAssumptionsFromDetail, describeManualParam, focusForLink, focusForParam, GROUP_ORDER, hasSignalPlans,
  overrideChips, parseDrafts, type AdjustElement, type ElementGroup,
} from "../../application/adjustModel";
import { orderTabs, showEmptyIntersections } from "../../application/adjustFocus";
import { linkCodes } from "../../application/labels";
import { visibleSpecs } from "../../application/variablesModel";
import type { AssumptionSpec, BaseTipo, CaseDetail, OptimizeOptions, OptimizeResult, ProjectDetail, VariablesPayload } from "../../domain/types";
import { api, type Accepted } from "../../infrastructure/api/client";
import { StatusBadge } from "../dashboard/StatusBadge";
import { copy } from "../copy/workspace";
import { optionsUseCopy as u } from "../copy/optionsUse";
import { ActionBar } from "../ui/ActionBar";
import { Button } from "../ui/Button";
import { LoadingBanner } from "../ui/Loading";
import { Section } from "../ui/Section";
import { AdjustAi } from "./AdjustAi";
import { AdjustElements } from "./AdjustElements";
import { AdjustOptimizer } from "./AdjustOptimizer";
import { AdjustOptions } from "./AdjustOptions";
import { AdjustVariables } from "./AdjustVariables";
import { TabList, TabPanel } from "./Tabs";

export interface AdjustProps {
  caseId: string | null; projectId: string | null; detail: CaseDetail | null; project: ProjectDetail | null;
  applying: boolean; simulating: boolean; onApply: (a: Accepted[]) => Promise<boolean>;
  /** Quita un ajuste aplicado y re-simula con la misma demanda. */
  onRemove?: (parametro: string) => Promise<boolean>;
  optRunning: boolean; optResult: OptimizeResult | null; onOptimize: (o: OptimizeOptions) => void;
  /** Selección coordinada con el mapa: el tramo elegido allí se enfoca aquí, y elegir uno aquí lo resalta allí. */
  selectedLinkId: string | null; onSelectLink: (id: string | null) => void;
}

const t = copy.ajustar;
const MAX_CHIPS = 3;

/**
 * «Ajustar» por elementos viales: supuestos ya ajustados, selector de tipo de elemento (Intersecciones, Calles y pistas, Demanda),
 * lista de elementos y editor. Cada tipo es una sección independiente: se pueden sumar tipos u objetivos sin tocar los demás.
 */
export function AdjustPanel(p: AdjustProps) {
  const [mode, setMode] = useState<"manual" | "ia">("manual");
  const [group, setGroup] = useState<ElementGroup | null>(null);
  const [openKey, setOpenKey] = useState<Record<string, string | null>>({});
  const [catalog, setCatalog] = useState<AssumptionSpec[] | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [allChips, setAllChips] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const overrides = p.project?.assumption_overrides ?? [];
  const [vars, setVars] = useState<VariablesPayload | null>(null);
  const allSpecs = useMemo(() => catalog ?? deriveAssumptionsFromDetail(p.detail), [catalog, p.detail]);
  const overridden = useMemo(() => new Set(overrides.map((o) => o.parametro)), [overrides]);
  const specs = useMemo(() => visibleSpecs(allSpecs, vars?.items ?? null, overridden), [allSpecs, vars, overridden]);
  const model = useMemo(() => buildAdjustModel(specs, p.detail), [specs, p.detail]);
  const codes = useMemo(() => linkCodes(p.detail?.network.links.map((l) => l.id) ?? []), [p.detail]);
  const plans = hasSignalPlans(p.detail);

  // Catálogo del servidor (GET assumptions); sin él o vacío, el derivado local del caso.
  useEffect(() => {
    setDrafts({}); setConfirmed(false);
    if (!p.projectId) { setCatalog(null); return; }
    let live = true;
    setLoadingCatalog(true);
    api.getProjectAssumptions(p.projectId)
      .then((items) => { if (live) setCatalog(items.length > 0 ? items : null); })
      .catch(() => { if (live) setCatalog(null); })
      .finally(() => { if (live) setLoadingCatalog(false); });
    return () => { live = false; };
  }, [p.projectId, p.caseId, overrides.length]);

  // Variables activas del proyecto (registro por familia). Sin proyecto o si falla, se muestra todo como antes.
  useEffect(() => {
    if (!p.projectId) { setVars(null); return; }
    let live = true;
    api.getVariables(p.projectId).then((r) => { if (live) setVars(r); }).catch(() => { if (live) setVars(null); });
    return () => { live = false; };
  }, [p.projectId, p.caseId]);

  // Pestañas: los tipos con parámetros; Intersecciones siempre que haya caso (estado vacío honesto si no hay planes).
  const baseTipo: BaseTipo | "" = p.project?.base_tipo ?? "";
  const tabs = orderTabs(baseTipo, GROUP_ORDER.filter((g) => model.groups.some((x) => x.group === g) || (g === "intersections" && !!p.detail && showEmptyIntersections(baseTipo))));
  const active: ElementGroup = group && tabs.includes(group) ? group : tabs[0];

  // Selección coordinada: un tramo elegido en el mapa abre su editor en «Calles y pistas».
  const focus = focusForLink(model, p.selectedLinkId);
  const focusKey = focus ? `${focus.group}:${focus.key}` : null;
  useEffect(() => {
    if (!focus) return;
    setMode("manual"); setGroup(focus.group); setOpenKey((o) => ({ ...o, [focus.group]: focus.key }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  const { valid, errors } = useMemo(() => parseDrafts(specs, drafts), [specs, drafts]);
  const hasErrors = Object.keys(errors).length > 0;

  const open = (el: AdjustElement | null, g: ElementGroup) => {
    setOpenKey((o) => ({ ...o, [g]: el?.key ?? null }));
    if (g === "links") p.onSelectLink(el?.linkId ?? null);
  };
  const edit = (parametro: string) => {
    const f = focusForParam(model, parametro);
    if (!f) return;
    setMode("manual"); setGroup(f.group); setOpenKey((o) => ({ ...o, [f.group]: f.key }));
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>(`input[data-param="${CSS.escape(parametro)}"]`)?.focus());
  };

  const applyManual = async () => {
    if (valid.length === 0 || hasErrors) return;
    const reason = note.trim() || "Ajuste manual del usuario";
    const accepted: Accepted[] = valid.map(({ spec, value }) => ({ parametro: spec.parametro, valor_sugerido: value, razonamiento: reason, citas: [], confianza: "alta", source: "manual" }));
    if (await p.onApply(accepted)) { setDrafts({}); setNote(""); setConfirmed(false); }
  };

  const remove = async (parametro: string) => {
    if (!p.onRemove || removing) return;
    setRemoving(parametro);
    try { await p.onRemove(parametro); } finally { setRemoving(null); }
  };

  const chips = overrideChips(overrides, p.detail);
  const shown = allChips ? chips : chips.slice(0, MAX_CHIPS);
  /** Con un plan optimizado ya mostrado y nada editado, no se ofrece un «Aplicar 0 ajustes». */
  const planShown = !!p.optResult && !p.optRunning;
  const editable = !!p.projectId && !!p.project?.editable;
  const els = model.groups.find((g) => g.group === active)?.elements ?? [];

  return (
    <div id="calib" className="space-y-4">
      <Section title={t.title} help={t.help}
        actions={mode === "manual" && <Button variant="secondary" size="sm" disabled={!p.caseId} onClick={() => setMode("ia")}>{t.ai.open}</Button>}>
        {chips.length > 0 && (
          <div className="mb-3">
            <p className="label text-body font-semibold text-ink">{t.adjustedTitle} <span className="font-normal text-ink-subtle">({chips.length})</span></p>
            <ul className="mt-1 divide-y divide-line border-y border-line">
              {shown.map((c) => (
                <li key={c.parametro} className="flex items-center gap-2 py-1.5 text-body">
                  <span className="min-w-0 flex-1">
                    <span className="block text-ink">{c.label}</span>
                    <span className="flex flex-wrap items-center gap-1.5"><b className="num font-semibold">{c.value} {c.unit}</b><StatusBadge status={c.status} />{c.manual && <span className="text-meta text-ink-subtle">manual</span>}</span>
                  </span>
                  {mode === "manual" && <Button variant="ghost" size="sm" onClick={() => edit(c.parametro)} aria-label={`${t.edit}: ${c.label}`}>{t.edit}</Button>}
                  {mode === "manual" && p.onRemove && editable && (
                    <Button variant="ghost" size="sm" busy={removing === c.parametro} disabled={(!!removing && removing !== c.parametro) || p.applying || p.simulating}
                      onClick={() => void remove(c.parametro)} aria-label={u.removeAria(c.label)} title={u.removeHelp}>{removing === c.parametro ? u.removing : u.remove}</Button>
                  )}
                </li>
              ))}
            </ul>
            {chips.length > MAX_CHIPS && <Button variant="ghost" size="sm" className="mt-1" aria-expanded={allChips} onClick={() => setAllChips((v) => !v)}>{allChips ? t.adjustedShowLess : t.adjustedShowAll(chips.length)}</Button>}
          </div>
        )}

        {mode === "manual" && p.projectId && vars && (
          <AdjustVariables projectId={p.projectId} editable={!!p.project?.editable} payload={vars} onChange={setVars} disabled={p.applying || p.simulating} />
        )}

        {mode === "ia" ? (
          <AdjustAi caseId={p.caseId} projectId={p.projectId} detail={p.detail} applying={p.applying} simulating={p.simulating} editable={editable} onApply={p.onApply} onBack={() => setMode("manual")} />
        ) : tabs.length === 0 ? (
          <p className="text-body text-ink-muted">{t.noGroups}</p>
        ) : (
          <>
            <TabList id="adjust" label={t.elementsLabel} tabs={tabs.map((g) => ({ key: g, label: t.groups[g] }))} value={active} onChange={setGroup}
              className="grid auto-cols-fr grid-flow-col border-b border-line" />
            <TabPanel id="adjust" tabKey={active} className="pt-3">
              {loadingCatalog && <LoadingBanner compact title={t.loadingCatalog} />}
              {active === "intersections" && !plans ? (
                <div role="status" className="rounded-control border border-dashed border-line-strong px-3 py-2.5">
                  <p className="text-body font-semibold text-ink">{t.noPlans}</p>
                  <p className="mt-0.5 text-meta text-ink-muted">{t.noPlansHelp}</p>
                </div>
              ) : (
                <>
                  {active === "intersections" && p.detail && (
                    <AdjustOptimizer detail={p.detail} running={p.optRunning} simulating={p.simulating} result={p.optResult} onRun={p.onOptimize} />
                  )}
                  <AdjustElements elements={els} detail={p.detail} drafts={drafts} errors={errors} idPrefix={`adj-${active}`}
                    openKey={openKey[active] ?? null} onOpen={(el) => open(el, active)} codes={active === "links" ? codes : undefined}
                    onDraft={(k, v) => setDrafts((d) => ({ ...d, [k]: v }))}
                    onReset={(k) => setDrafts((d) => { const x = { ...d }; delete x[k]; return x; })} />
                </>
              )}
            </TabPanel>
          </>
        )}
      </Section>

      {mode === "manual" && p.caseId && <AdjustOptions caseId={p.caseId} detail={p.detail} applying={p.applying} simulating={p.simulating} onApply={p.onApply} />}

      {mode === "manual" && model.readOnly.length > 0 && (
        <p className="text-meta text-ink-subtle"><span className="font-semibold">{t.notModeled}:</span> {model.readOnly.map((s) => describeManualParam(s.parametro, p.detail)).join(" · ")}</p>
      )}

      {mode === "manual" && tabs.length > 0 && valid.length === 0 && planShown && (
        <p role="status" className="text-meta text-ink-muted">{t.planShown}</p>
      )}
      {mode === "manual" && tabs.length > 0 && !(valid.length === 0 && planShown) && (
        <ActionBar sticky
          primary={{ label: p.applying ? t.applying : t.apply(valid.length), onClick: () => void applyManual(), busy: p.applying, disabled: !confirmed || valid.length === 0 || hasErrors || p.simulating }}
          note={valid.length > 0 ? (
            <div className="space-y-2">
              <div>
                <label htmlFor="adj-note" className="label block text-body font-semibold text-ink">{t.noteLabel}</label>
                <input id="adj-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.notePlaceholder} className="field mt-1 w-full px-2 py-1 text-body" />
              </div>
              <label className="flex items-start gap-2 text-body font-medium"><input type="checkbox" className="mt-0.5" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{t.confirm}</label>
            </div>
          ) : <p className="text-meta text-ink-subtle">{t.nothingToApply}</p>} />
      )}
      {mode === "manual" && !editable && tabs.length > 0 && <p className="text-meta text-ink-subtle">{t.demoCopy}</p>}
    </div>
  );
}
