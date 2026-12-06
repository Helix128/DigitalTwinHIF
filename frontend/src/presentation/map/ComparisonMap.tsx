import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import type { Map as MlMap } from "maplibre-gl";
import type { ComparisonResult, Network } from "../../domain/types";
import { FlowModel, type HorizonAlerts } from "./flow/model";
import type { MapFrame } from "./mapData";
import { deriveEvents, pointAt } from "../../application/timeline/events";
import { eventsForLink, linkForEvent, reconcileEvent } from "../../application/selection";
import { withViewTransition } from "../ui/viewTransition";
import { useFlowPlayback } from "./flow/useFlowPlayback";
import { FlowPlayer, LinkPicker, LinkSheetView } from "./flow/FlowPlayer";
import { buildRedCoverageGeoJson, readyLayer, RED_COVERAGE_RADIUS_M, type ContextLayers, type ContextLayerState, type StopCard } from "../../application/contextLayers";
import type { LayerMetadata } from "../../domain/types";
import { cleanSource, host, linkCodes } from "../../application/labels";
import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";
import { Disclosure } from "../ui/Disclosure";
import { progressLabel, useOsmCity, type OsmProgress } from "../../application/osm/useOsmCity";
import { SIMULATION_STATUS } from "../../application/labels";
import { BUILDING_TONES } from "./city3d/extrusion";
import { MAP } from "./palette";
import { CONTEXT_LAYERS, ScenarioMap, type ContextGeoJson, type ContextLayerKey, type ContextVisibility } from "./ScenarioMap";

type Mode = "side" | "toggle";
type View = "flat" | "city";
export type MapViewport = { bbox: [number, number, number, number]; zoom: number };
export type CameraPresetKey = "iso" | "corredor" | "planta";
export const CAMERA_PRESETS: readonly { key: CameraPresetKey; label: string; pitch: number; bearing: number }[] = [
  { key: "iso", label: "Isométrica", pitch: 55, bearing: -20 },
  { key: "corredor", label: "Corredor", pitch: 66, bearing: 15 },
  { key: "planta", label: "Planta", pitch: 0, bearing: 0 },
];

export function readMapViewport(m: MlMap): MapViewport | null {
  const b = m.getBounds?.();
  if (!b) return null;
  const sw = b.getSouthWest(), ne = b.getNorthEast();
  const zoom = m.getZoom();
  if (!Number.isFinite(sw.lng) || !Number.isFinite(sw.lat) || !Number.isFinite(ne.lng) || !Number.isFinite(ne.lat) || !Number.isFinite(zoom)) return null;
  return { bbox: [sw.lng, sw.lat, ne.lng, ne.lat], zoom };
}

export function countFrameCars(frame: MapFrame): number {
  let queued = 0;
  for (const f of frame.links.features) {
    if (f.properties?.instant === true) {
      queued += Math.max(0, Math.round(Number(f.properties.q) || 0));
    }
  }
  return Math.min(3000, queued + frame.particles.features.length);
}

export function osmSourceSummary(p: OsmProgress & { sources?: readonly string[] }): string {
  const srcList = Array.isArray(p.sources) && p.sources.length > 0 ? p.sources.join("+") : null;
  if (p.phase === "idle") return "OSM en espera";
  if (p.phase === "loading") return `${srcList ?? "OSM"} ${p.done}/${p.total}`;
  if (p.phase === "done") return srcList ?? `OSM ${p.done}/${p.total}`;
  if (p.phase === "partial") return `${srcList ?? "OSM"} ${p.done}/${p.total} parcial`;
  if (p.phase === "fallback") return srcList ?? "Capa del caso";
  return srcList ?? "Sin OSM";
}
const LS_VIEW = "remus.map.view", LS_LAYOUT = "remus.map.layout";
function stored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try { const v = localStorage.getItem(key); return allowed.includes(v as T) ? (v as T) : fallback; } catch { return fallback; }
}
function persist(key: string, v: string) { try { localStorage.setItem(key, v); } catch { /* almacenamiento no disponible */ } }
interface Props {
  network: Network; comparison: ComparisonResult | null; simulating?: boolean;
  /** Capas Pass 1: null/undefined ⇒ toggle deshabilitado (motivo según `layerStatus`). */
  buildingsGeoJson?: ContextGeoJson; censoGeoJson?: ContextGeoJson; busRoutesGeoJson?: ContextGeoJson; waysGeoJson?: ContextGeoJson;
  stopsGeoJson?: ContextGeoJson; redCoverageGeoJson?: ContextGeoJson;
  /** Visibilidad controlada desde el estado de la app («Preparar demo completa» enciende capas). */
  contextVisible: ContextVisibility; onContextVisibleChange: Dispatch<SetStateAction<ContextVisibility>>;
  /** Estado de carga y procedencia por capa (etiqueta del toggle y lista de fuentes). */
  layerStatus?: ContextLayers;
  highlightId: string | null; onHoverLink: (id: string | null) => void;
  /** Viñeta de la lámina: va pegada a las convenciones, antes de fichas y fuentes. */
  footer?: ReactNode;
  /** Controles de paneles laterales (solo desktop) inyectados en la barra del mapa. */
  panelControls?: ReactNode;
  /** Tramo seleccionado (controlado). Si se omite, el estado es interno. Resalta el tramo en ambos mapas y abre su ficha del instante. */
  selectedLinkId?: string | null;
  onSelectLink?: (id: string | null) => void;
  /** Hito seleccionado de la línea de tiempo (controlado; si se omite, estado interno). Seleccionar un hito con tramos selecciona su tramo. */
  selectedEventId?: string | null;
  onSelectEvent?: (id: string | null) => void;
  /** Se invoca al cambiar la muestra vigente del reloj (no a cada cuadro): `tS` = reloj (s), `horizonS` = horizonte de la corrida (s). */
  onClockChange?: (tS: number, horizonS: number) => void;
  /** Integridad de la comparación (AppState.integrity.valid): con false el reproductor no emite hitos comparativos. */
  comparisonValid?: boolean;
  /** Controles del contenedor al final de la barra (solo mapa, paneles, ayuda): un único sitio para mostrar u ocultar paneles. */
  toolbarEnd?: ReactNode;
  /** «Saltar al panel»: el contenedor abre y enfoca el panel de intervención. */
  onSkipToPanel?: () => void;
}

export function ComparisonMap(props: Props) {
  const { network, comparison, buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, redCoverageGeoJson, layerStatus, highlightId, onHoverLink } = props;
  const [mode, setModeState] = useState<Mode>(() => stored<Mode>(LS_LAYOUT, ["side", "toggle"], typeof window !== "undefined" && window.innerWidth < 640 ? "toggle" : "side"));
  // Cambios de vista con View Transition (fundido de la región del mapa); sin soporte o con movimiento reducido, directo.
  const setMode = (m: Mode) => withViewTransition(() => { setModeState(m); persist(LS_LAYOUT, m); }, flushSync, "map");
  const [view, setViewState] = useState<View>(() => stored<View>(LS_VIEW, ["flat", "city"], "flat"));
  const setView = (v: View) => withViewTransition(() => { setViewState(v); persist(LS_VIEW, v); }, flushSync, "map");
  const maps = useRef<{ base?: MlMap; proposal?: MlMap }>({});
  const [viewport, setViewport] = useState<MapViewport | null>(null);
  const vpTimer = useRef<number | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  // Props `viewport` y `getVectorMap` para streaming dinámico y fallback de teselas vectoriales en `useOsmCity`.
  const osm = useOsmCity({
    network,
    enabled: view === "city",
    viewport,
    getVectorMap: () => maps.current.base ?? maps.current.proposal ?? null,
    fallbackBuildings: buildingsGeoJson,
  } as Parameters<typeof useOsmCity>[0]);
  const { contextVisible: ctxVisible, onContextVisibleChange: setCtxVisible } = props;
  const effectiveRedCoverageGeoJson = useMemo<ContextGeoJson>(() => {
    if (redCoverageGeoJson !== undefined) return redCoverageGeoJson;
    const fromState = readyLayer(layerStatus?.redCoverage)?.fc;
    if (fromState) return fromState;
    if (!stopsGeoJson) return null;
    const derived = buildRedCoverageGeoJson(stopsGeoJson);
    return derived.features.length > 0 ? derived : null;
  }, [redCoverageGeoJson, layerStatus?.redCoverage, stopsGeoJson]);
  const ctxData: Record<ContextLayerKey, ContextGeoJson> = {
    buildings: buildingsGeoJson, censo: censoGeoJson, bus: busRoutesGeoJson, ways: waysGeoJson, stops: stopsGeoJson, redCoverage: effectiveRedCoverageGeoJson,
  };
  const stopsSt = layerStatus?.stops;
  const stop = stopsSt?.status === "ready" && ctxVisible.stops ? { card: stopsSt.layer.stop ?? null, meta: stopsSt.layer.meta } : null;
  const [show, setShow] = useState<"base" | "proposal">("base");
  const [cameraPreset, setCameraPreset] = useState<CameraPresetKey | null>(null);
  const cameraPresetRef = useRef(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const syncing = useRef(false);

  const baseModel = useMemo(() => new FlowModel(network, comparison?.base ?? null), [network, comparison]);
  const propModel = useMemo(() => new FlowModel(network, comparison?.proposal ?? null), [network, comparison]);
  const hasTl = baseModel.hasTimeline;
  const gridRef = useRef<HTMLDivElement>(null);
  const playback = useFlowPlayback(baseModel.duration, comparison, gridRef);
  // Alertas de horizonte (máximos de la corrida): se dibujan aparte del estado del instante, en ambos mapas.
  const alerts = useMemo<HorizonAlerts>(() => new Map((comparison?.spillover_alerts ?? []).map((a) => [a.link_id, a])), [comparison]);
  const [eventLocal, setEventLocal] = useState<string | null>(null);
  const [linkSel, setLinkSel] = useState<string | null>(null);
  const selectedLink = props.selectedLinkId !== undefined ? props.selectedLinkId : linkSel;
  const selectLink = (id: string | null) => { setLinkSel(id); props.onSelectLink?.(id); };
  const link = selectedLink ? network.links.find((l) => l.id === selectedLink) : undefined;
  // Selección coordinada: los hitos que aluden al tramo seleccionado se marcan en la línea de tiempo; elegir un hito elige su tramo.
  const events = useMemo(() => comparison ? deriveEvents(comparison, network, props.comparisonValid ?? true) : [], [comparison, network, props.comparisonValid]);
  const storedEvent = props.selectedEventId !== undefined ? props.selectedEventId : eventLocal;
  const eventSel = reconcileEvent(events, storedEvent, selectedLink);
  const relatedEventIds = useMemo(() => new Set(eventsForLink(events, selectedLink)), [events, selectedLink]);
  const pickEvent = (id: string | null) => {
    setEventLocal(id); props.onSelectEvent?.(id);
    if (!id) return;
    const next = linkForEvent(events.find((e) => e.id === id), selectedLink);
    if (next !== selectedLink) selectLink(next);
  };
  const codes = useMemo(() => linkCodes(network.links.map((l) => l.id)), [network]);
  const selectedLabel = link ? `${codes.get(link.id) ?? ""} ${link.name}`.trim() : "";

  // Mismo t en ambos mapas (misma demanda ⇒ mismos instantes de timeline).
  const particles = hasTl && !playback.reducedMotion;
  const hideBase = mode === "toggle" && show !== "base";
  const hideProp = mode === "toggle" && show !== "proposal";
  const hideBaseRef = useRef(hideBase);
  hideBaseRef.current = hideBase;
  // El mapa oculto (modo Alternar) no recalcula ni empuja geometrías: conserva su último cuadro.
  const lastFrames = useRef<{ base?: MapFrame; proposal?: MapFrame }>({});
  const frameFor = (key: "base" | "proposal", model: FlowModel, hidden: boolean): MapFrame => {
    const prev = lastFrames.current[key];
    if (hidden && prev) return prev;
    return (lastFrames.current[key] = model.frame(playback.t, alerts, particles));
  };
  const baseFrame = frameFor("base", baseModel, hideBase);
  const propFrame = frameFor("proposal", propModel, hideProp);

  // Notifica solo cuando cambia la muestra vigente (las métricas del instante son de muestra, no de cuadro).
  const clockCb = useRef(props.onClockChange);
  clockCb.current = props.onClockChange;
  const sampleT = comparison ? pointAt(comparison.base.timeline, playback.t)?.time_s : undefined;
  const horizonS = comparison?.base.horizon_s ?? 0;
  useEffect(() => { if (sampleT !== undefined) clockCb.current?.(playback.t, horizonS); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sampleT, horizonS, comparison]);

  const commitViewport = (m: MlMap) => {
    const next = readMapViewport(m);
    if (!next) return;
    setViewport((prev) => {
      if (prev && Math.abs(prev.zoom - next.zoom) < 0.02 && prev.bbox.every((v, i) => Math.abs(v - next.bbox[i]) < 1e-5)) return prev;
      return next;
    });
  };
  const scheduleViewport = (m: MlMap, delayMs = 280) => {
    if (vpTimer.current !== null) window.clearTimeout(vpTimer.current);
    if (viewRef.current !== "city") return;
    if (delayMs <= 0) { vpTimer.current = null; commitViewport(m); return; }
    vpTimer.current = window.setTimeout(() => { vpTimer.current = null; if (viewRef.current === "city") commitViewport(m); }, delayMs);
  };
  const attachedVp = useRef(new WeakSet<MlMap>());
  useEffect(() => () => { if (vpTimer.current !== null) window.clearTimeout(vpTimer.current); }, []);

  const sync = (from: "base" | "proposal") => (m: MlMap) => {
    if (syncing.current) return;
    const activeKey = cameraPresetRef.current;
    if (activeKey) {
      const p = CAMERA_PRESETS.find((x) => x.key === activeKey);
      if (p && (Math.abs(m.getPitch() - p.pitch) > 2 || Math.abs(m.getBearing() - p.bearing) > 2)) {
        setCameraPreset(null);
      }
    }
    const other = maps.current[from === "base" ? "proposal" : "base"];
    if (other) {
      syncing.current = true;
      other.jumpTo({ center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() });
      syncing.current = false;
    }
    if (viewRef.current === "city") scheduleViewport(m);
  };
  const reg = (k: "base" | "proposal") => (m: MlMap) => {
    maps.current[k] = m;
    if (!attachedVp.current.has(m)) {
      attachedVp.current.add(m);
      m.on("moveend", () => {
        if (viewRef.current !== "city") return;
        const active = (hideBaseRef.current ? maps.current.proposal : maps.current.base) ?? m;
        if (m === active) scheduleViewport(m);
      });
    }
    if (viewRef.current === "city" && (k === "base" ? !hideBaseRef.current : hideBaseRef.current)) {
      scheduleViewport(m, 0);
    }
  };
  useEffect(() => { setCameraPreset(null); }, [view, network.id]);
  useEffect(() => {
    if (view !== "city") {
      if (vpTimer.current !== null) { window.clearTimeout(vpTimer.current); vpTimer.current = null; }
      setViewport(null);
      return;
    }
    const active = (hideBase ? maps.current.proposal : maps.current.base) ?? maps.current.base ?? maps.current.proposal;
    if (active) scheduleViewport(active, 0);
  }, [view, network.id, mode, show, hideBase]);

  const applyCameraPreset = (preset: (typeof CAMERA_PRESETS)[number]) => {
    setCameraPreset(preset.key);
    const target = { pitch: preset.pitch, bearing: preset.bearing };
    for (const m of [maps.current.base, maps.current.proposal]) {
      if (!m) continue;
      if (playback.reducedMotion) m.jumpTo(target);
      else m.easeTo({ ...target, duration: 500 });
    }
  };
  const visibleCars = countFrameCars(hideBase ? propFrame : baseFrame);

  // Al cambiar de modo o pestaña: resize explícito (además del ResizeObserver de cada mapa)
  // y re-sincronizar la cámara del mapa recién visible con la del otro.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const { base, proposal } = maps.current;
      base?.resize(); proposal?.resize();
      const from = mode === "toggle" && show === "proposal" ? base : proposal;
      const to = from === base ? proposal : base;
      if (from && to) to.jumpTo({ center: from.getCenter(), zoom: from.getZoom(), bearing: from.getBearing(), pitch: from.getPitch() });
    });
    return () => cancelAnimationFrame(raf);
  }, [mode, show]);

  const layerProps = { view3d: view === "city", city: osm.scene, buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, redCoverageGeoJson: effectiveRedCoverageGeoJson, contextVisible: ctxVisible, highlightId: highlightId ?? selectedLink ?? null, selectedId: selectedLink ?? null, selectedLabel, onHoverLink, onSelectLink: (id: string) => selectLink(id === selectedLink ? null : id) };
  const visibleSources = CONTEXT_LAYERS.filter(({ key }) => ctxData[key] && ctxVisible[key])
    .map(({ key, label }) => ({ key, label, st: layerStatus?.[key] }));
  const mapCell = "min-h-0 min-w-0";

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <button type="button" className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:left-2 focus-visible:top-2 focus-visible:z-30 btn btn-primary btn-sm"
        onClick={() => { if (props.onSkipToPanel) props.onSkipToPanel(); else document.getElementById("panel-intervencion")?.focus(); }}>Saltar al panel</button>
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line px-3 py-1.5 text-body">
        {props.panelControls}
        <Disclosure label="Vista" panelClassName="w-[min(18rem,calc(100vw-2rem))] space-y-2">
          <div className="space-y-1">
            <p className="label text-micro text-ink-muted" id="vista-tipo">Tipo de vista</p>
            <div role="group" aria-labelledby="vista-tipo" className="seg w-full [&>button]:flex-1">
              {(["flat", "city"] as const).map((v) => (
                <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}>{v === "flat" ? "Plano 2D" : "Ciudad 2.5D"}</button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <p className="label text-micro text-ink-muted" id="vista-disp">Disposición de los mapas</p>
            <div role="group" aria-labelledby="vista-disp" className="seg w-full [&>button]:flex-1">
              {(["side", "toggle"] as const).map((m) => (
                <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}>{m === "side" ? "Lado a lado" : "Una vista"}</button>
              ))}
            </div>
          </div>
        </Disclosure>
        {mode === "toggle" && (
          <div role="group" aria-label="Escenario visible" className="seg">
            {(["base", "proposal"] as const).map((k) => (
              <button key={k} type="button" onClick={() => withViewTransition(() => setShow(k), flushSync, "map")} aria-pressed={show === k}>{k === "base" ? "Sin cambio (Base)" : "Con cambio (Propuesta)"}</button>
            ))}
          </div>
        )}
        <Disclosure label="Capas" panelClassName="w-[min(22rem,calc(100vw-2rem))]">
          <LayerToggles ctxData={ctxData} ctxVisible={ctxVisible} setCtxVisible={setCtxVisible} layerStatus={layerStatus} />
        </Disclosure>
        <span className="ml-auto hidden text-meta text-ink-subtle sm:inline">{SIMULATION_STATUS} (salida del modelo), no medición</span>
        {props.toolbarEnd}
      </div>
      {view === "city" && (
        <div className="hud-3d-strip flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1 text-micro">
          <div role="group" aria-label="Cámara 3D" className="seg [&>button]:!px-2 [&>button]:!text-meta">
            {CAMERA_PRESETS.map((preset) => (
              <button key={preset.key} type="button" aria-pressed={cameraPreset === preset.key}
                title={`${preset.label} (inclinación ${preset.pitch}°, rumbo ${preset.bearing}°)`}
                onClick={() => applyCameraPreset(preset)}>
                {preset.label}
              </button>
            ))}
          </div>
          <div role="status" aria-live="polite"
            title={progressLabel(osm.progress) || "Telemetría de escena 2.5D"}
            className="hud-3d-telemetry inline-flex items-center gap-1.5 px-2.5 py-0.5 text-micro text-ink-muted">
            <span className="num text-ink">{osm.progress.buildings.toLocaleString("es-CL")}</span>
            <span>edif.</span>
            <span aria-hidden className="text-line-strong">·</span>
            <span className="num text-ink">{osm.progress.trees.toLocaleString("es-CL")}</span>
            <span>árb.</span>
            <span aria-hidden className="text-line-strong">·</span>
            <span className="num text-ink">{visibleCars.toLocaleString("es-CL")}</span>
            <span>veh.</span>
            <span aria-hidden className="text-line-strong">·</span>
            <span className="num text-ink-subtle">{osmSourceSummary(osm.progress)}</span>
          </div>
        </div>
      )}

      {/* Árbol estable (mismos wrappers en ambos modos): cambiar de modo solo cambia clases, nunca remonta MapLibre. */}
      <div className="@container min-h-[28rem] flex-1 shrink-0" data-vt-region="map">
      <div ref={gridRef} className={`grid h-full gap-2.5 px-2.5 pt-1.5 ${mode === "side" ? "grid-cols-1 grid-rows-2 @[30rem]:grid-cols-2 @[30rem]:grid-rows-1" : "grid-cols-1 grid-rows-1"}`}>
        <div key="b" className={hideBase ? "hidden" : mapCell}>
          <ScenarioMap network={network} frame={baseFrame} title="Sin cambio (Base)" side="left" {...layerProps} onReady={reg("base")} onUserMove={sync("base")} />
        </div>
        <div key="p" className={hideProp ? "hidden" : mapCell}>
          <ScenarioMap network={network} frame={propFrame} title="Con cambio (Propuesta)" side="right" {...layerProps} onReady={reg("proposal")} onUserMove={sync("proposal")} />
        </div>
      </div>
      </div>

      {/* Reproductor inferior del escenario; sincronizado a ambos mapas. */}
      <div className="shrink-0 border-t border-line px-3 py-2">
        <FlowPlayer comparison={comparison} network={network} playback={playback} comparisonValid={props.comparisonValid ?? true} status={!comparison ? "idle" : hasTl ? "ready" : "static"}
          selectedEventId={eventSel} onSelectEvent={pickEvent} events={events} relatedEventIds={relatedEventIds} />
        {comparison && hasTl && (
          <div className="mt-2 space-y-2 border-t border-line pt-2">
            <LinkPicker network={network} value={selectedLink ?? null} onChange={selectLink} />
            <div data-vt-region="sheet">
              {link ? (
                <div key={link.id} className="link-sheet-enter">
                  <LinkSheetView comparison={comparison} link={link} t={playback.t} />
                </div>
              ) : (
                <p className="min-h-[7rem] text-body text-ink-subtle">Elige un tramo (o haz clic en el mapa) para ver su estado en el instante del reloj, su alerta de horizonte y sus máximos. Escape limpia la selección.</p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-1.5 border-t border-line px-3 py-2">
        <MapLegend view3d={view === "city"} osmLabel={view === "city" ? progressLabel(osm.progress) : ""} />
        {props.footer}
        <div className="hidden space-y-1.5 sm:block">
        {stop?.card && <StopCardView card={stop.card} meta={stop.meta} />}
        {visibleSources.length > 0 && (
          <details className="group text-body text-ink-subtle">
            <summary className="label w-fit cursor-pointer text-ink-muted hover:text-ink">Fuentes de las capas visibles ({visibleSources.length})</summary>
            <ul className="mt-1 space-y-0.5" aria-label="Fuentes de capas contextuales">
              {visibleSources.map(({ key, label, st }) => {
                const m = st?.status === "ready" ? st.layer.meta : null;
                return (
                  <li key={key}>
                    <b className="font-medium text-ink-muted">{label}</b>: <span title={m?.notes ?? m?.source_name}>{m?.source_name ? cleanSource(m.source_name) : "fuente no informada"}</span> · <em>{m?.status ?? "estado no informado"}</em>
                    {key === "redCoverage" && <> · radio en línea recta (~5 min a pie), no es aforo</>}
                    {m?.fetched_at && <> · obtenido {m.fetched_at.slice(0, 10)}</>}
                    {m?.source_url && <> · <a href={m.source_url} target="_blank" rel="noreferrer" title={m.source_url}>{host(m.source_url)}</a></>}
                  </li>
                );
              })}
            </ul>
          </details>
        )}
        </div>
      </div>
    </div>
  );
}

function LayerToggles({ ctxData, ctxVisible, setCtxVisible, layerStatus }: {
  ctxData: Record<ContextLayerKey, ContextGeoJson>; ctxVisible: ContextVisibility;
  setCtxVisible: Dispatch<SetStateAction<ContextVisibility>>; layerStatus?: ContextLayers;
}) {
  return (
    <div role="group" aria-label="Capas contextuales" className="flex flex-wrap items-center gap-1.5 text-body">
      
      {CONTEXT_LAYERS.map(({ key, label }) => {
        const available = !!ctxData[key];
        const st = layerStatus?.[key];
        const why = unavailableReason(st);
        const meta = st?.status === "ready" ? st.layer.meta : null;
        const on = available && !!ctxVisible[key];
        return (
          <label key={key} title={available ? (meta ? `${meta.source_name ?? st?.status} · ${meta.status ?? "estado no informado"}` : undefined) : why}
            className={`flex min-h-7 items-center gap-1.5 rounded-control border px-2 ${available
              ? `cursor-pointer ${on ? "border-accent/50 bg-accent-soft text-ink" : "border-line-strong bg-surface-elevated text-ink-muted hover:bg-surface-hover"}`
              : "cursor-not-allowed border-line text-ink-subtle"}`}>
            <input type="checkbox" disabled={!available} checked={on}
              onChange={(e) => setCtxVisible((v) => ({ ...v, [key]: e.target.checked }))} />
            {label}
            {available && st?.status === "ready" && <span className="text-ink-subtle">{st.layer.fc.features.length}</span>}
            {!available && <em className={`not-italic ${st?.status === "error" ? "text-negative" : "text-ink-subtle"}`}>· {why}</em>}
          </label>
        );
      })}
    </div>
  );
}

function unavailableReason(st: ContextLayerState | undefined): string {
  if (!st || st.status === "loading") return "Cargando capa…";
  if (st.status === "unavailable") return "No disponible en este caso";
  if (st.status === "error") return `Error al cargar: ${st.message}`;
  return "Sin datos";
}

/** Ficha compacta del paradero (dato publicado por Red Movilidad; no es aforo). */
function StopCardView({ card, meta }: { card: StopCard; meta: LayerMetadata }) {
  const asOf = typeof meta.as_of === "string" ? meta.as_of.slice(0, 10) : null;
  return (
    <div aria-label={`Ficha paradero ${card.code}`}
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-control border border-line bg-surface-sunken px-3 py-2 text-body text-ink">
      <span className="flex items-center gap-1.5 font-semibold">
        <span aria-hidden className="inline-block h-3 w-3 rounded-full border-2 border-ink" style={{ background: MAP.pc207 }} />
        {card.code} · {card.name}
      </span>
      <span className="flex flex-wrap gap-1" aria-label={`${card.routes.length} recorridos`}>
        {card.routes.map((r) => (
          <span key={r.code} title={r.longName ?? undefined} className="label rounded-control border border-line-strong bg-surface-elevated px-1.5 text-ink">{r.code}</span>
        ))}
      </span>
      {card.nearby && (
        <span className="text-ink-muted">
          <span aria-hidden className="mr-1 inline-block h-2 w-2 rounded-full ring-1 ring-ink" style={{ background: MAP.stop }} />{card.nearby.count} paraderos
          {card.nearby.radiusM !== null && <> en {card.nearby.radiusM} m</>}{card.nearby.reference && <> de {card.nearby.reference}</>}
        </span>
      )}
      <span className="text-ink-subtle">
        <em>{meta.status ?? "estado no informado"}</em> · <span title={meta.source_name}>{meta.source_name ? cleanSource(meta.source_name) : "fuente no informada"}</span>{asOf && <> · al {asOf}</>} · no es aforo
      </span>
    </div>
  );
}

const Swatch = ({ className = "", style }: { className?: string; style?: CSSProperties }) =>
  <span aria-hidden className={`inline-block shrink-0 ${className}`} style={style} />;

/**
 * Convenciones de la lámina: leyenda permanente bajo los lienzos (nunca encima: no tapa el mapa a 1280×720).
 * Explica estado vial, sentidos de circulación (único vs doble sentido) e infraestructura.
 */
function MapLegend({ view3d, osmLabel }: { view3d: boolean; osmLabel: string }) {
  return (
    <details role="group" aria-label="Leyenda del mapa" className="text-body text-ink-muted">
      <summary className="flex w-full cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted hover:text-ink">
        <span className="label font-semibold text-ink">Leyenda y simbología</span>
        <span aria-hidden className="inline-flex items-center gap-2 text-micro text-ink-subtle">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-1.5 w-3 rounded-full bg-positive" /><span className="inline-block h-1.5 w-3 rounded-full bg-warning" /><span className="inline-block h-1.5 w-3 rounded-full bg-negative" />
            libre · congestión · derrame
          </span>
          <span className="inline-flex items-center gap-1">
            <svg width="20" height="10" viewBox="0 0 20 10"><line x1="1" y1="5" x2="19" y2="5" stroke="var(--positive)" strokeWidth="3" strokeLinecap="round" /><path d="M8 2.5L12 5L8 7.5" fill="none" stroke={MAP.travertine} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            1 sentido
          </span>
          <span className="inline-flex items-center gap-1">
            <svg width="20" height="12" viewBox="0 0 20 12"><line x1="1" y1="3" x2="19" y2="3" stroke="var(--positive)" strokeWidth="2.2" strokeLinecap="round" /><line x1="1" y1="9" x2="19" y2="9" stroke="var(--warning)" strokeWidth="2.2" strokeLinecap="round" /><path d="M9 1.3L12 3L9 4.7M11 7.3L8 9L11 10.7" fill="none" stroke={MAP.travertine} strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" /></svg>
            2 sentidos
          </span>
        </span>
      </summary>

      <div className="mt-2 grid grid-cols-1 gap-3 border-t border-line pt-2 md:grid-cols-3">
        <div className="space-y-1.5">
          <p className="label text-micro font-semibold text-ink">Estado vial y colas</p>
          <div className="flex items-center gap-2">
            <span className="flex gap-0.5">
              <Swatch className="h-2 w-6 rounded-full bg-positive" /><Swatch className="h-2 w-6 rounded-full bg-warning" /><Swatch className="h-2 w-6 rounded-full bg-negative" />
            </span>
            <span>Estado del instante: libre · congestión (≥ 50 % del almacenamiento) · derrame (solo si la muestra lo declara)</span>
            <HelpTip label="color de los tramos" text={GLOSSARY.queueColor} />
          </div>
          <div className="flex items-center gap-2">
            <Swatch className="legend-pulse h-2.5 w-7 rounded-full bg-negative/75 blur-[1px]" />
            <span>Derrame en este instante (fila se devuelve)</span>
          </div>
          <div className="flex items-center gap-2">
            <Swatch className="h-2.5 w-7 rounded-full border-2 border-dashed border-ink" />
            <span>Alerta en el horizonte (máximos de la corrida, no es el instante)</span>
          </div>
          <div className="flex items-center gap-2">
            <Swatch className="h-3 w-3 rounded-full border-[1.5px]" style={{ borderColor: MAP.externalStroke, background: `color-mix(in srgb, ${MAP.external} 50%, transparent)` }} />
            <span>Cola fuera de la red modelada</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="label text-micro font-semibold text-ink">Sentido y flujo vehicular</p>
          <div className="flex items-center gap-2">
            <svg aria-hidden width="34" height="12" viewBox="0 0 34 12" className="shrink-0">
              <line x1="2" y1="6" x2="32" y2="6" stroke="var(--positive)" strokeWidth="4.5" strokeLinecap="round" />
              <path d="M9 3.5L13 6L9 8.5M21 3.5L25 6L21 8.5" fill="none" stroke={MAP.travertine} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Sentido único (flujo en 1 dirección)</span>
          </div>
          <div className="flex items-center gap-2">
            <svg aria-hidden width="34" height="16" viewBox="0 0 34 16" className="shrink-0">
              <line x1="2" y1="4" x2="32" y2="4" stroke="var(--positive)" strokeWidth="3" strokeLinecap="round" />
              <line x1="2" y1="12" x2="32" y2="12" stroke="var(--warning)" strokeWidth="3" strokeLinecap="round" />
              <path d="M14 2L18 4L14 6" fill="none" stroke={MAP.travertine} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M20 10L16 12L20 14" fill="none" stroke={MAP.travertine} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Doble sentido (calzadas separadas)</span>
          </div>
          <div className="flex items-center gap-2">
            <svg aria-hidden width="34" height="12" viewBox="0 0 34 12" className="shrink-0">
              <line x1="2" y1="6" x2="32" y2="6" stroke="var(--border-strong)" strokeWidth="2" strokeLinecap="round" />
              <path d="M11 2L19 6L11 10L13.5 6Z" fill="var(--ink)" stroke={MAP.travertine} strokeWidth="1" />
              <path d="M22 2L30 6L22 10L24.5 6Z" fill="var(--negative)" stroke={MAP.travertine} strokeWidth="1" />
            </svg>
            <span>Partículas orientadas (velocidad ∝ flujo)</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="label text-micro font-semibold text-ink">Infraestructura y contexto</p>
          <div className="flex items-center gap-2">
            <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" className="shrink-0">
              <circle cx="8" cy="8" r="6" fill={MAP.travertine} stroke={MAP.signalRing} strokeWidth="1.8" />
              <circle cx="8" cy="5.2" r="1.1" fill="var(--negative)" />
              <circle cx="8" cy="8" r="1.1" fill="var(--warning)" />
              <circle cx="8" cy="10.8" r="1.1" fill="var(--positive)" />
            </svg>
            <span>Cruce semaforizado</span>
          </div>
          <div className="flex items-center gap-2">
            <Swatch className="h-3 w-3 rounded-full border-2 border-ink" style={{ background: MAP.pc207 }} />
            <span>PC207</span>
            <Swatch className="ml-1 h-2.5 w-2.5 rounded-full ring-1 ring-ink" style={{ background: MAP.stop }} />
            <span>Paraderos Red</span>
          </div>
          <div className="flex items-center gap-2">
            <Swatch className="w-7 border-t-2 border-dashed border-current" />
            <span>Recorrido Red (no indica congestión)</span>
          </div>
          <div className="flex items-center gap-2">
            <Swatch className="h-3.5 w-3.5 rounded-full border border-dashed" style={{ borderColor: MAP.coverage, background: `color-mix(in srgb, ${MAP.coverage} 20%, transparent)` }} />
            <span>Cobertura Red ({RED_COVERAGE_RADIUS_M} m, estimado)</span>
          </div>
        </div>
      </div>
      {view3d && (
        <div className="mt-2 space-y-1.5 border-t border-line pt-2" aria-label="Procedencia de la vista Ciudad 2.5D">
          <p className="label text-micro font-semibold text-ink">Ciudad 2.5D · procedencia</p>
          <div className="flex items-center gap-2"><Swatch className="h-3 w-5 rounded-control" style={{ background: BUILDING_TONES.tagged }} /><span>Edificio con altura de OSM: <em>publicado (OSM, colaborativo)</em></span></div>
          <div className="flex items-center gap-2"><Swatch className="h-3 w-5 rounded-control opacity-80" style={{ background: BUILDING_TONES.assumed }} /><span>Edificio sin tag de altura: <em>supuesto: 3 pisos × 3,2 m</em></span></div>
          <div className="flex items-center gap-2"><Swatch className="h-3 w-5 rounded-control" style={{ background: BUILDING_TONES.park }} /><span>Parques, árboles y semáforos: <em>publicado (OSM, colaborativo)</em>. Las cabezas de semáforo son neutras: la línea de tiempo no informa fases.</span></div>
          <p>Vehículos: <em>representación del modelo (estimado), no vehículos observados</em>. Autos detenidos = cola del instante (máx. 3000 por mapa); el estado lo comunican la calzada coloreada y los textos. Calzada sin línea de tiempo: tono neutro.</p>
          {osmLabel && <p className="tabular-nums text-ink-subtle">{osmLabel}. Solo se envía la caja del caso a Overpass; datos © colaboradores de OpenStreetMap (ODbL).</p>}
        </div>
      )}
      <p className="mt-1.5 text-meta text-ink-subtle">Pasa el cursor por una calle para ver sentido, pistas y cola en ambos mapas y en el detalle.</p>
    </details>
  );
}
