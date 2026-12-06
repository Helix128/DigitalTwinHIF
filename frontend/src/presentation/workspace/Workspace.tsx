import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, navigate, useRoute } from "../../application/router";
import { useAppState } from "../../application/useAppState";
import { readyLayer } from "../../application/contextLayers";
import { useSuggestions } from "../../application/useSuggestions";
import { linkCodes } from "../../application/labels";
import { effectiveHighlight, shouldClearOnEscape } from "../../application/selection";
import { withViewTransition } from "../ui/viewTransition";
import { ComparisonMap } from "../map/ComparisonMap";
import { ExecutiveBriefButton } from "../panels/ExecutiveBriefButton";
import { TaskPanel } from "./TaskPanel";
import { AnswerPanel } from "./AnswerPanel";
import { NewProjectDialog } from "./NewProjectDialog";
import { IconAlert, IconCheck, IconClose, IconColumns, IconMaximize, IconPanelLeft, IconPanelRight } from "../ui/icons";
import { TabList } from "./Tabs";
import { Tag } from "./Surface";
import { PanelSplitter } from "./PanelSplitter";
import { usePanelLayout } from "./usePanelLayout";
import { RAIL, mapOnly as isMapOnly, toggleFocus, togglePanel, type Side } from "./panelLayout";
import { SHORTCUTS_KEY, shortcutFor } from "./shortcutPolicy";
import { RemusLockup } from "../../components/brand/RemusMark";
import { LoadingBanner, LoadingBar } from "../ui/Loading";
import { OptimizerPanel } from "./OptimizerPanel";
import { CalibrationPanel } from "./CalibrationPanel";

const caseLabel = (id: string) => id.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

const readShortcuts = () => { try { return window.localStorage.getItem(SHORTCUTS_KEY) !== "off"; } catch { return true; } };

/** Mesa de trabajo: tarea (izq.) · escenario con mapas (centro) · respuesta (der.). En pantallas angostas: mapa arriba y hoja Probar/Resultado. */
export function Workspace() {
  const { query } = useRoute();
  const s = useAppState(query.get("p"));
  const current = s.comparisons[s.selected] ?? null;
  const [hoverLink, setHoverLink] = useState<string | null>(null);
  const [selectedLink, setSelectedLinkRaw] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null);
  // Abrir o cerrar la ficha del tramo se funde (View Transition); sin soporte o con movimiento reducido, directo.
  const setSelectedLink = (id: string | null) => {
    if (id === selectedLink) return;
    if ((id === null) === (selectedLink === null)) setSelectedLinkRaw(id);
    else withViewTransition(() => setSelectedLinkRaw(id), flushSync, "sheet");
  };
  const [clockS, setClockS] = useState<number | null>(null);
  const [wizard, setWizard] = useState(() => query.get("nuevo") === "1");
  const [sheet, setSheet] = useState<"probar" | "resultado">("probar");
  const { layout, viewport, update } = usePanelLayout();
  const [shortcuts, setShortcuts] = useState(readShortcuts);
  const [taskTab, setTaskTab] = useState<"probar" | "ajustar" | "proyecto">("probar");
  const leftBtn = useRef<HTMLButtonElement>(null);
  const rightBtn = useRef<HTMLButtonElement>(null);
  const codes = useMemo(() => linkCodes(s.detail?.network.links.map((l) => l.id) ?? []), [s.detail]);
  const mine = (s.projects ?? []).filter((p) => p.kind === "user");
  const curProj = s.projects?.find((p) => p.id === s.projectId) ?? null;
  const selectValue = s.entryNotFound ? "" : !s.projects ? s.caseId ?? "" : curProj?.kind === "user" ? curProj.id : s.caseId ?? "";
  // Con integridad inválida no se envían deltas ni alertas al backend/IA.
  const suggestions = useSuggestions(s.detail, s.projectId, curProj?.kind === "user", s.integrity.valid ? s.comparisons[s.comparisons.length > 1 ? 1 : 0] ?? null : null);
  const busySim = !!s.busy.simulate;
  const hasResult = s.comparisons.length > 0;
  // En pantallas angostas, al llegar la respuesta se muestra sola.
  useEffect(() => { if (hasResult) setSheet("resultado"); }, [hasResult]);
  useEffect(() => { setSheet("probar"); setSelectedLinkRaw(null); setSelectedEvent(null); setClockS(null); }, [s.caseId]);
  // El reloj pertenece a la timeline vigente: al cambiar las comparaciones (o si no hay timeline) se reinicia.
  const hasTimeline = (current?.base.timeline.length ?? 0) > 0;
  useEffect(() => { setClockS(null); }, [s.comparisons, hasTimeline]);

  /** En pantallas angostas las dos hojas son paneles de pestañas (aria-controls de la hoja apunta a un role=tabpanel); en escritorio siguen siendo regiones. */
  const narrow = viewport < 1024;
  const sheetPanel = (k: "probar" | "resultado") => (narrow ? { role: "tabpanel" as const, "aria-labelledby": `sheet-tab-${k}` } : {});
  const mapOnly = isMapOnly(layout);
  const { left: leftOpen, right: rightOpen } = layout;

  /** Si el foco está dentro de un panel que se va a ocultar, lo lleva al control que lo reabre. */
  const rescueFocus = (hide: Side[]) => {
    const a = document.activeElement;
    for (const side of hide) {
      const panel = document.getElementById(side === "left" ? "panel-intervencion" : "panel-resultados");
      if (panel && a && panel.contains(a)) { (side === "left" ? leftBtn : rightBtn).current?.focus(); return; }
    }
  };
  const toggleSide = (side: Side) => {
    if (side === "left" ? leftOpen : rightOpen) rescueFocus([side]);
    update((l) => togglePanel(l, side));
  };
  const focusMode = () => {
    if (!mapOnly) rescueFocus(["left", "right"]);
    update(toggleFocus);
  };
  const setShortcutsPersist = (v: boolean) => { setShortcuts(v); try { window.localStorage.setItem(SHORTCUTS_KEY, v ? "on" : "off"); } catch { /* sin almacenamiento */ } };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const act = shortcutFor({
        key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, repeat: e.repeat, defaultPrevented: e.defaultPrevented,
        tag: el?.tagName ?? "", editable: !!el?.isContentEditable, inDialog: !!el?.closest?.('[role="dialog"],[aria-modal="true"]'),
        enabled: shortcuts, dialogOpen: wizard,
      });
      if (act === "toggle-left") toggleSide("left");
      else if (act === "toggle-right") toggleSide("right");
      else if (act === "toggle-focus") focusMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Escape limpia la selección coordinada (tramo + hito) salvo que otro control lo consuma (campos, diálogos, burbujas de ayuda).
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!shouldClearOnEscape({
        key: e.key, defaultPrevented: e.defaultPrevented, tag: el?.tagName ?? "", inputType: (el as HTMLInputElement | null)?.type, editable: !!el?.isContentEditable,
        inDialog: !!el?.closest?.('[role="dialog"],[aria-modal="true"]'), popupOpen: !!document.querySelector('[role="tooltip"]'),
        hasSelection: selectedLink !== null || selectedEvent !== null,
      })) return;
      setSelectedLink(null); setSelectedEvent(null);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  });

  const goTo = (target: "propuesta") => {
    if (target !== "propuesta") return;
    if (!leftOpen) update((l) => ({ ...l, left: true, prev: null }));
    setTaskTab("probar"); setSheet("probar");
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("propuesta")?.scrollIntoView({ block: "start" })));
  };

  const choose = (value: string) => { s.clearEntryNotFound(); s.selectEntry(value); navigate(`/mesa?p=${encodeURIComponent(value)}`, { replace: true }); };
  const entryOptions = s.projects ? (
    <>
      {/* Las demos usan `label` (sin texto interno) para que el nombre del caso exista una sola vez como texto de página: el del título del escenario. */}
      <optgroup label="Estudios base">
        {s.projects.filter((p) => p.kind === "demo").map((p) => <option key={p.id} value={p.base_case_id} label={p.name} />)}
      </optgroup>
      {mine.length > 0 && <optgroup label="Mis proyectos">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
    </>
  ) : s.caseIds.map((id) => <option key={id} value={id}>{caseLabel(id)}</option>);

  const leftPx = leftOpen ? layout.leftW : RAIL;
  const rightPx = rightOpen ? layout.rightW : RAIL;
  const gridVars = { "--pl": `${leftPx}px`, "--pr": `${rightPx}px` } as React.CSSProperties;
  // Cableado con ComparisonMap (línea B) y `onToggleFocus` (línea E, «Ampliar mapa»; hoy se ignora): foco = colapsar ambos paneles y restaurar la disposición previa exacta.
  const mapBridge = { selectedLinkId: selectedLink, onSelectLink: setSelectedLink, selectedEventId: selectedEvent, onSelectEvent: setSelectedEvent, comparisonValid: s.integrity.valid, focused: mapOnly, onClockChange: (tS: number) => setClockS(tS), onToggleFocus: focusMode };

  const panelControls = (
    <div role="group" aria-label="Paneles laterales" className="hidden shrink-0 items-center gap-1 lg:inline-flex">
      <button ref={leftBtn} type="button" onClick={() => toggleSide("left")} aria-expanded={leftOpen} aria-controls="panel-intervencion"
        title={`${leftOpen ? "Ocultar" : "Mostrar"} panel de intervención ([)`} className={`btn btn-sm ${leftOpen ? "btn-secondary" : "btn-ghost"}`}>
        <IconPanelLeft /><span>Intervención</span>
      </button>
      <button type="button" onClick={focusMode} aria-pressed={mapOnly} title={mapOnly ? "Restaurar paneles (F)" : "Solo mapa (F)"}
        className="btn btn-ghost btn-sm">
        {mapOnly ? <IconColumns /> : <IconMaximize />}<span className="hidden xl:inline">{mapOnly ? "Paneles" : "Solo mapa"}</span>
      </button>
      <button ref={rightBtn} type="button" onClick={() => toggleSide("right")} aria-expanded={rightOpen} aria-controls="panel-resultados"
        title={`${rightOpen ? "Ocultar" : "Mostrar"} panel de resultados (])`} className={`btn btn-sm ${rightOpen ? "btn-secondary" : "btn-ghost"}`}>
        <IconPanelRight /><span>Resultados</span>
      </button>
      <button type="button" onClick={() => setShortcutsPersist(!shortcuts)} aria-pressed={shortcuts} className="btn btn-ghost btn-sm"
        title="Atajos de una tecla: [ ] y F. Se desactivan solos con foco en campos o diálogos.">
        <span>Atajos {shortcuts ? "sí" : "no"}</span>
      </button>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-surface">
      <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface-elevated px-3 py-1.5 sm:min-h-12 sm:flex-nowrap sm:py-1 sm:px-4">
        <Link to="/" className="flex items-center gap-2 text-ink" aria-label="Remus, ir al inicio">
          <span aria-hidden="true"><RemusLockup height={26} /></span>
          <span className="sr-only">REMUS, ir al inicio</span>
        </Link>
        <label className="flex min-w-0 flex-1 items-center gap-2 text-sm sm:flex-none">
          <span className="label text-ink-muted">{s.projects ? "Proyecto" : "Caso"}</span>
          <select value={selectValue} onChange={(e) => { if (e.target.value) choose(e.target.value); }} className="field label min-h-8 min-w-0 flex-1 truncate px-2 text-[0.9375rem] sm:max-w-[18rem] sm:flex-none">
            {s.entryNotFound && <option value="">Elige un caso o proyecto</option>}
            {entryOptions}
          </select>
        </label>
        {s.projects && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setWizard(true)}>Nuevo proyecto</button>}
        <nav aria-label="Principal" className="flex items-center gap-1 sm:ml-auto">
          <Link to="/proyectos" className="btn btn-ghost btn-sm">Proyectos</Link>
        </nav>
        <ExecutiveBriefButton s={s} />
        <Link to="/admin" className="text-[0.75rem] text-ink-subtle underline-offset-2 hover:text-ink hover:underline" title="Zona del operador del sistema">Administración</Link>
        {Object.values(s.busy).some(Boolean) && <LoadingBar label="Actividad del modelo" className="pointer-events-none absolute inset-x-0 bottom-0" />}
      </header>

      {s.entryNotFound && (
        <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-warning/50 bg-warning-soft px-4 py-2 text-sm text-ink">
          <IconAlert className="shrink-0 text-warning" />
          <span className="min-w-0 flex-1">El proyecto «{s.entryNotFound}» no existe. No se cargó ningún caso.</span>
          <label className="flex items-center gap-2"><span className="label text-ink-muted">Elegir caso</span>
            <select value="" onChange={(e) => { if (e.target.value) choose(e.target.value); }} className="field label min-h-8 px-2 text-[0.875rem]">
              <option value="">Elige un caso o proyecto</option>
              {entryOptions}
            </select>
          </label>
          <button type="button" onClick={s.clearEntryNotFound} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
        </div>
      )}
      {s.notice && (
        <div role="status" className="flex shrink-0 items-start gap-2 border-b border-positive/40 bg-positive-soft px-4 py-2 text-sm text-ink">
          <IconCheck className="mt-0.5 shrink-0 text-positive" /> <span className="min-w-0 flex-1">{s.notice}</span>
          <button type="button" onClick={s.clearNotice} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
        </div>
      )}
      {s.error && (
        <div role="alert" className="flex shrink-0 items-start gap-2 border-b border-negative/40 bg-negative-soft px-4 py-2 text-sm text-ink">
          <IconAlert className="mt-0.5 shrink-0 text-negative" /> <span className="min-w-0 flex-1">{s.error}</span>
          <button type="button" onClick={s.clearError} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
        </div>
      )}

      <div style={gridVars} className="relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[58dvh_auto_minmax(0,1fr)] lg:grid-cols-[var(--pl)_minmax(0,1fr)_var(--pr)] lg:grid-rows-1">
        <main aria-label="Escenario" className="order-1 flex min-h-0 min-w-0 flex-col lg:order-2 lg:border-x lg:border-line">
          <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
            {s.detail ? (
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <h1 className="truncate font-display text-[1rem] font-semibold text-ink">{s.detail.name}</h1>
                {(s.projectDetail?.assumption_overrides?.length ?? 0) > 0 && (
                  <button type="button" className="shrink-0 rounded-control bg-accent-soft px-1.5 text-[0.75rem] font-semibold text-ink underline" onClick={() => { update((l) => ({ ...l, left: true, prev: null })); setTaskTab("ajustar"); setSheet("probar"); requestAnimationFrame(() => { document.getElementById("calib")?.scrollIntoView({ block: "start" }); }); }}>
                    {s.projectDetail!.assumption_overrides!.length} supuestos ajustados
                  </button>
                )}
              </div>
            ) : (s.busy.cases || s.busy.case) ? (
              <div className="min-w-0 flex-1"><LoadingBanner compact title="Cargando caso y red vial…" detail="Preparando intersecciones, pistas y capas geográficas." /></div>
            ) : <p className="min-w-0 flex-1 text-sm text-ink-muted" aria-live="polite">Elige un caso en la barra superior.</p>}
            {panelControls}
          </div>
          <div className="min-h-0 flex-1">
            {s.detail && (
              <ComparisonMap network={s.detail.network} comparison={current} simulating={busySim}
                buildingsGeoJson={readyLayer(s.layers.buildings)?.fc ?? null}
                censoGeoJson={readyLayer(s.layers.censo)?.fc ?? null}
                busRoutesGeoJson={readyLayer(s.layers.bus)?.fc ?? null}
                waysGeoJson={readyLayer(s.layers.ways)?.fc ?? null}
                stopsGeoJson={readyLayer(s.layers.stops)?.fc ?? null}
                contextVisible={s.ctxVisible} onContextVisibleChange={s.setCtxVisible}
                layerStatus={s.layers} highlightId={hoverLink} onHoverLink={setHoverLink}
                {...mapBridge} />
            )}
          </div>
        </main>

        <TabList id="sheet" label="Hoja de trabajo" tabs={[{ key: "probar", label: "Probar" }, { key: "resultado", label: "Resultado" }] as { key: "probar" | "resultado"; label: string }[]}
          value={sheet} onChange={setSheet} controls={{ probar: "sheet-panel-probar", resultado: "sheet-panel-resultado" }}
          className="order-2 flex border-y border-line bg-surface-elevated lg:hidden"
          tabClass={(sel) => `label min-h-11 flex-1 border-b-2 text-[0.9375rem] ${sel ? "border-accent font-semibold text-ink" : "border-transparent text-ink-muted"}`} />

        <aside id="panel-intervencion" aria-label="Intervención" className={`order-3 min-h-0 overscroll-contain bg-surface-elevated lg:order-1 lg:block ${leftOpen ? "overflow-y-auto" : "overflow-y-auto lg:overflow-hidden"} ${sheet === "probar" ? "block" : "hidden"}`}>
          {!leftOpen && (
            <div aria-hidden className="hidden h-full flex-col items-center py-3 lg:flex">
              <span className="label select-none text-2xs font-semibold tracking-wider text-ink-muted [writing-mode:vertical-rl] rotate-180">INTERVENCIÓN</span>
            </div>
          )}
          <div id="sheet-panel-probar" {...sheetPanel("probar")} className={leftOpen ? "" : "lg:hidden"}>
            <TaskPanel caseReady={!!s.detail} caseSummary={s.detail?.summary ?? null} suggestions={suggestions} defaultProposal={s.detail?.default_proposal ?? null} usedProposal={s.usedProposal} hasResult={hasResult}
              draft={s.draft} pipeline={s.pipeline} confirmed={s.confirmed} drafting={!!s.busy.draft} simulating={busySim}
              activeTab={taskTab} onTabChange={setTaskTab}
              onDraft={s.requestDraft} onConfirm={s.setConfirmed} onSimulateDraft={s.simulateConfirmedDraft}
              onSimulateDefault={() => s.simulate(null)} onDemo={s.presetDemo} extra={<><OptimizerPanel detail={s.detail} running={!!s.busy.optimize} simulating={busySim} result={s.optResult} onRun={s.optimize} /><CalibrationPanel caseId={s.caseId} projectId={s.projectId} detail={s.detail} project={s.projectDetail} applying={!!s.busy.calib} simulating={busySim} onApply={s.applyCalibration} /></>} project={s.projectDetail} onReload={s.reloadSaved} onRefine={s.requestRefine} />
          </div>
        </aside>

        <aside id="panel-resultados" aria-label="Resultados" className={`order-4 min-h-0 overscroll-contain bg-surface-elevated lg:order-3 lg:block ${rightOpen ? "overflow-y-auto" : "overflow-y-auto lg:overflow-hidden"} ${sheet === "resultado" ? "block" : "hidden"}`}>
          {!rightOpen && (
            <div aria-hidden className="hidden h-full flex-col items-center gap-3 py-3 lg:flex">
              {hasResult && <Tag tone="accent" className="!px-1">listo</Tag>}
              <span className="label select-none text-2xs font-semibold tracking-wider text-ink-muted [writing-mode:vertical-rl]">RESULTADOS</span>
            </div>
          )}
          <div id="sheet-panel-resultado" {...sheetPanel("resultado")} className={rightOpen ? "" : "lg:hidden"}>
            <AnswerPanel comparisons={s.comparisons} selected={s.selected} onSelect={s.setSelected} simulating={busySim}
              integrity={s.integrity} onResimulate={() => void s.simulate(null)}
              codes={codes} highlightId={effectiveHighlight(hoverLink, selectedLink)} onHoverLink={setHoverLink} selectedLinkId={selectedLink} onSelectLink={setSelectedLink} clockS={clockS} onGoTo={goTo}
              vpnReq={s.vpnReq} vpnUsedReq={s.vpnUsedReq} vpn={s.vpn} vpnLoading={!!s.busy.vpn} onVpnChange={s.setVpnReq} onVpnCompute={() => s.computeVpn()}
              evidence={s.evidence} evidenceLoading={!!s.busy.croma} onLoadEvidence={() => s.loadCroma()}
              pack={s.pack} gathering={!!s.busy.gather} onGather={s.gatherEvidence} />
          </div>
        </aside>

        <PanelSplitter side="left" layout={layout} viewport={viewport} update={update} controls="panel-intervencion" label="de intervención" />
        <PanelSplitter side="right" layout={layout} viewport={viewport} update={update} controls="panel-resultados" label="de resultados" />
      </div>
      {wizard && s.projects && <NewProjectDialog projects={s.projects} busy={!!s.busy.project} onClose={() => { setWizard(false); if (query.get("nuevo")) navigate(query.get("p") ? `/mesa?p=${encodeURIComponent(query.get("p")!)}` : "/mesa", { replace: true }); }} onCreate={s.createProject} />}
    </div>
  );
}
