import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useRoute } from "../../application/router";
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
import { IconAlert, IconCheck, IconClose, IconColumns, IconHelp, IconMaximize, IconPanelLeft, IconPanelRight } from "../ui/icons";
import { Disclosure } from "../ui/Disclosure";
import { TabList } from "./Tabs";
import { Tag } from "./Surface";
import { PanelSplitter } from "./PanelSplitter";
import { usePanelLayout } from "./usePanelLayout";
import { RAIL, mapOnly as isMapOnly, toggleFocus, togglePanel, type Side } from "./panelLayout";
import { SHORTCUTS_KEY, shortcutFor } from "./shortcutPolicy";
import { RemusLockup } from "../../components/brand/RemusMark";
import { LoadingBanner, LoadingBar } from "../ui/Loading";

const readShortcuts = () => { try { return window.localStorage.getItem(SHORTCUTS_KEY) !== "off"; } catch { return true; } };

/** Mesa de trabajo: tarea (izq.) · escenario con mapas (centro) · respuesta (der.). En pantallas angostas: mapa arriba y hoja Intervención/Resultados. */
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
  const [sheet, setSheet] = useState<"probar" | "resultado">("probar");
  const { layout, viewport, update } = usePanelLayout();
  const [shortcuts, setShortcuts] = useState(readShortcuts);
  const [resizing, setResizing] = useState(false);
  const [taskTab, setTaskTab] = useState<"probar" | "ajustar" | "proyecto">("probar");
  const leftBtn = useRef<HTMLButtonElement>(null);
  const rightBtn = useRef<HTMLButtonElement>(null);
  const codes = useMemo(() => linkCodes(s.detail?.network.links.map((l) => l.id) ?? []), [s.detail]);
  const curProj = s.projects?.find((p) => p.id === s.projectId) ?? null;
  /** Única fuente del título de la mesa (barra superior); el mapa no lo repite. */
  const title = curProj?.name ?? s.detail?.name ?? (s.projects ? "Proyecto" : "Cargando proyecto…");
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
  /** «Saltar al panel»: abre la hoja o el panel si estaban ocultos y mueve el foco al panel de intervención. */
  const skipToPanel = () => {
    setSheet("probar");
    if (!leftOpen) update((l) => togglePanel(l, "left"));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.getElementById("panel-intervencion");
      el?.scrollIntoView({ block: "nearest" });
      el?.focus();
    }));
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
        enabled: shortcuts, dialogOpen: false,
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

  const leftPx = leftOpen ? layout.leftW : RAIL;
  const rightPx = rightOpen ? layout.rightW : RAIL;
  const gridVars = { "--pl": `${leftPx}px`, "--pr": `${rightPx}px` } as React.CSSProperties;
  const mapBridge = { selectedLinkId: selectedLink, onSelectLink: setSelectedLink, selectedEventId: selectedEvent, onSelectEvent: setSelectedEvent, comparisonValid: s.integrity.valid, onClockChange: (tS: number) => setClockS(tS) };

  /** Un solo lugar para mostrar u ocultar paneles: iconos a cada borde de la barra del mapa + «Solo mapa» (que los oculta y restaura ambos). */
  const iconBtn = "btn btn-sm px-1.5";
  const leftToggle = (
    <button ref={leftBtn} type="button" onClick={() => toggleSide("left")} aria-expanded={leftOpen} aria-controls="panel-intervencion"
      aria-label="Panel de intervención" title={`${leftOpen ? "Ocultar" : "Mostrar"} panel de intervención ([)`} className={`hidden lg:inline-flex ${iconBtn} ${leftOpen ? "btn-secondary" : "btn-ghost"}`}>
      <IconPanelLeft />
    </button>
  );
  const toolbarEnd = (
    <div role="group" aria-label="Paneles y ayuda" className="hidden shrink-0 items-center gap-1 lg:inline-flex">
      <button type="button" onClick={focusMode} aria-pressed={mapOnly} title={mapOnly ? "Restaurar paneles (F)" : "Solo mapa: oculta los paneles laterales (F)"}
        className="btn btn-secondary btn-sm">
        {mapOnly ? <IconColumns /> : <IconMaximize />}<span>{mapOnly ? "Mostrar paneles" : "Solo mapa"}</span>
      </button>
      <button ref={rightBtn} type="button" onClick={() => toggleSide("right")} aria-expanded={rightOpen} aria-controls="panel-resultados"
        aria-label="Panel de resultados" title={`${rightOpen ? "Ocultar" : "Mostrar"} panel de resultados (])`} className={`${iconBtn} ${rightOpen ? "btn-secondary" : "btn-ghost"}`}>
        <IconPanelRight />
      </button>
      <Disclosure ariaLabel="Ayuda y atajos" title="Ayuda y atajos" buttonClassName={`${iconBtn} btn-ghost`} icon={<IconHelp />} align="right" panelClassName="w-[min(20rem,calc(100vw-2rem))] space-y-2 text-body">
        <div className="flex items-center justify-between gap-3">
          <span id="atajos-label" className="text-ink">Atajos de teclado</span>
          <button type="button" role="switch" aria-checked={shortcuts} aria-labelledby="atajos-label" onClick={() => setShortcutsPersist(!shortcuts)}
            className={`btn btn-sm ${shortcuts ? "btn-secondary" : "btn-ghost"}`}>
            <span aria-hidden>{shortcuts ? "Activados" : "Desactivados"}</span>
          </button>
        </div>
        <ul className="space-y-0.5 text-meta text-ink-muted">
          <li><kbd className="font-semibold text-ink">[</kbd> oculta o muestra Intervención</li>
          <li><kbd className="font-semibold text-ink">]</kbd> oculta o muestra Resultados</li>
          <li><kbd className="font-semibold text-ink">F</kbd> solo mapa</li>
        </ul>
        <p className="text-meta text-ink-subtle">Los atajos se desactivan solos con el foco en un campo o un diálogo. El reloj de la simulación tiene sus propios atajos, bajo el deslizador.</p>
      </Disclosure>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-surface">
      <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-line bg-surface-elevated px-3 py-1.5 sm:min-h-12 sm:flex-nowrap sm:py-1 sm:px-4">
        <Link to="/" className="flex items-center gap-2 text-ink" aria-label="Remus, ir al inicio">
          <span aria-hidden="true"><RemusLockup height={26} /></span>
          <span className="sr-only">REMUS, ir al inicio</span>
        </Link>
        <h1 className="order-last w-full min-w-0 truncate text-body font-medium text-ink sm:order-none sm:w-auto sm:flex-1" title={title}>{title}</h1>
        <div className="ml-auto flex items-center gap-1 sm:gap-3">
          <nav aria-label="Principal" className="flex items-center gap-1">
            <Link to="/proyectos" className="btn btn-ghost btn-sm">Proyectos</Link>
          </nav>
          <ExecutiveBriefButton s={s} />
          <Link to="/admin" className="hidden text-meta text-ink-subtle underline-offset-2 hover:text-ink hover:underline sm:inline" title="Zona del operador del sistema">Administración</Link>
        </div>
        {Object.values(s.busy).some(Boolean) && <LoadingBar label="Actividad del modelo" className="pointer-events-none absolute inset-x-0 bottom-0" />}
      </header>

      <div style={gridVars} data-resizing={resizing ? "true" : undefined} className="workspace-grid relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[58dvh_auto_minmax(0,1fr)] lg:grid-cols-[var(--pl)_minmax(0,1fr)_var(--pr)] lg:grid-rows-1">
        <main aria-label="Escenario" className="order-1 flex min-h-0 min-w-0 flex-col lg:order-2 lg:border-x lg:border-line">
          {(!s.detail || (s.projectDetail?.assumption_overrides?.length ?? 0) > 0) && (
            <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
              {s.detail ? (
                <button type="button" className="shrink-0 rounded-control bg-accent-soft px-1.5 text-meta font-semibold text-ink underline" onClick={() => { update((l) => ({ ...l, left: true, prev: null })); setTaskTab("ajustar"); setSheet("probar"); requestAnimationFrame(() => { document.getElementById("calib")?.scrollIntoView({ block: "start" }); }); }}>
                  {s.projectDetail!.assumption_overrides!.length} supuestos ajustados
                </button>
              ) : (s.busy.cases || s.busy.case) ? (
                <div className="min-w-0 flex-1"><LoadingBanner compact title="Cargando caso y red vial…" detail="Preparando intersecciones, pistas y capas geográficas." /></div>
              ) : <p className="min-w-0 flex-1 text-body text-ink-muted" aria-live="polite">Elige un caso en la barra superior.</p>}
            </div>
          )}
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
                panelControls={leftToggle} toolbarEnd={toolbarEnd} onSkipToPanel={skipToPanel}
                {...mapBridge} />
            )}
          </div>
        </main>

        <TabList id="sheet" label="Hoja de trabajo" tabs={[{ key: "probar", label: "Intervención" }, { key: "resultado", label: "Resultados" }] as { key: "probar" | "resultado"; label: string }[]}
          value={sheet} onChange={setSheet} controls={{ probar: "sheet-panel-probar", resultado: "sheet-panel-resultado" }}
          className="order-2 flex border-y border-line bg-surface-elevated lg:hidden"
          tabClass={(sel) => `label min-h-11 flex-1 border-b-2 text-title ${sel ? "border-accent text-ink" : "border-transparent font-normal text-ink-muted"}`} />

        <aside id="panel-intervencion" tabIndex={-1} aria-label="Intervención" className={`outline-none order-3 min-h-0 min-w-0 overscroll-contain bg-surface-elevated lg:order-1 lg:block lg:overflow-x-hidden ${leftOpen ? "overflow-y-auto" : "overflow-y-auto lg:overflow-hidden"} ${sheet === "probar" ? "block" : "hidden"}`}>
          {!leftOpen && (
            <div aria-hidden className="panel-rail-enter hidden h-full flex-col items-center py-3 lg:flex">
              <span className="label select-none text-micro font-semibold tracking-wider text-ink-muted [writing-mode:vertical-rl] rotate-180">INTERVENCIÓN</span>
            </div>
          )}
          <div id="sheet-panel-probar" {...sheetPanel("probar")} className={leftOpen ? "" : "lg:hidden"}>
            <TaskPanel caseReady={!!s.detail} suggestions={suggestions} defaultProposal={s.detail?.default_proposal ?? null} usedProposal={s.usedProposal} hasResult={hasResult}
              draft={s.draft} pipeline={s.pipeline} confirmed={s.confirmed} drafting={!!s.busy.draft} simulating={busySim}
              activeTab={taskTab} onTabChange={setTaskTab}
              onDraft={s.requestDraft} onConfirm={s.setConfirmed} onSimulateDraft={s.simulateConfirmedDraft}
              onSimulateDefault={() => s.simulate(null)} onDemo={s.presetDemo} adjust={{ caseId: s.caseId, projectId: s.projectId, applying: !!s.busy.calib, onApply: s.applyCalibration, onRemove: s.removeAdjustment, optRunning: !!s.busy.optimize, optResult: s.optResult, onOptimize: s.optimize }} detail={s.detail} selectedLinkId={selectedLink} onSelectLink={setSelectedLink} project={s.projectDetail} onReload={s.reloadSaved} onRefine={s.requestRefine} />
          </div>
        </aside>

        <aside id="panel-resultados" aria-label="Resultados" className={`order-4 min-h-0 min-w-0 overscroll-contain bg-surface-elevated lg:order-3 lg:block lg:overflow-x-hidden ${rightOpen ? "overflow-y-auto" : "overflow-y-auto lg:overflow-hidden"} ${sheet === "resultado" ? "block" : "hidden"}`}>
          {!rightOpen && (
            <div aria-hidden className="panel-rail-enter hidden h-full flex-col items-center gap-3 py-3 lg:flex">
              {hasResult && <Tag tone="accent" className="!px-1">listo</Tag>}
              <span className="label select-none text-micro font-semibold tracking-wider text-ink-muted [writing-mode:vertical-rl]">RESULTADOS</span>
            </div>
          )}
          <div id="sheet-panel-resultado" {...sheetPanel("resultado")} className={rightOpen ? "" : "lg:hidden"}>
            <AnswerPanel comparisons={s.comparisons} selected={s.selected} onSelect={s.setSelected} simulating={busySim}
              integrity={s.integrity} onResimulate={() => void s.simulate(null)}
              codes={codes} highlightId={effectiveHighlight(hoverLink, selectedLink)} onHoverLink={setHoverLink} selectedLinkId={selectedLink} onSelectLink={setSelectedLink} clockS={clockS} optimized={s.optResult?.comparison ?? null}
              vpnReq={s.vpnReq} vpnUsedReq={s.vpnUsedReq} vpn={s.vpn} vpnLoading={!!s.busy.vpn} onVpnChange={s.setVpnReq} onVpnCompute={() => s.computeVpn()}
              decision={{ decision: s.decision, usedRequest: s.decisionUsed, currentRequest: s.decisionRequest(), loading: !!s.busy.decision, error: s.decisionError, redesignLossPct: s.redesignLossPct, onRedesignLossPct: s.setRedesignLossPct, onCompute: () => void s.computeDecision() }}
              evidence={s.evidence} evidenceLoading={!!s.busy.croma} onLoadEvidence={() => s.loadCroma()}
              pack={s.pack} gathering={!!s.busy.gather} onGather={s.gatherEvidence} />
          </div>
        </aside>

        <PanelSplitter side="left" layout={layout} viewport={viewport} update={update} controls="panel-intervencion" label="de intervención" onDragChange={setResizing} />
        <PanelSplitter side="right" layout={layout} viewport={viewport} update={update} controls="panel-resultados" label="de resultados" onDragChange={setResizing} />
      </div>
      {/* Avisos como toast abajo a la derecha: no empujan la mesa ni tapan la barra Vista/Capas ni el encabezado de Resultados. */}
      {(s.entryNotFound || s.notice || s.error) && (
        <div className="pointer-events-none fixed inset-x-3 bottom-3 z-40 flex flex-col items-stretch gap-2 sm:left-auto sm:right-4 sm:w-[min(26rem,calc(100vw-2rem))]">
          {s.entryNotFound && (
            <div role="alert" className="remus-toast pointer-events-auto flex flex-wrap items-center gap-2 rounded-control border border-warning/50 bg-warning-soft px-3 py-2 text-body text-ink shadow-lg">
              <IconAlert className="shrink-0 text-warning" />
              <span className="min-w-0 flex-1">El proyecto «{s.entryNotFound}» no existe. No se cargó ningún caso.</span>
              <Link to="/proyectos" className="btn btn-secondary btn-sm">Elegir un proyecto</Link>
              <button type="button" onClick={s.clearEntryNotFound} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
            </div>
          )}
          {s.notice && (
            <div role="status" className="remus-toast pointer-events-auto flex items-start gap-2 rounded-control border border-positive/40 bg-positive-soft px-3 py-2 text-body text-ink shadow-lg">
              <IconCheck className="mt-0.5 shrink-0 text-positive" /> <span className="min-w-0 flex-1">{s.notice}</span>
              <button type="button" onClick={s.clearNotice} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
            </div>
          )}
          {s.error && (
            <div role="alert" className="remus-toast pointer-events-auto flex items-start gap-2 rounded-control border border-negative/40 bg-negative-soft px-3 py-2 text-body text-ink shadow-lg">
              <IconAlert className="mt-0.5 shrink-0 text-negative" /> <span className="min-w-0 flex-1">{s.error}</span>
              <button type="button" onClick={s.clearError} className="btn btn-ghost btn-sm" aria-label="Cerrar aviso"><IconClose /></button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
