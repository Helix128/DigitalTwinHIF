import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from "react";
import type { Map as MlMap } from "maplibre-gl";
import type { ComparisonResult, Network } from "../../domain/types";
import { buildFrame, spilloverLinkIds } from "./mapData";
import type { ContextLayers, ContextLayerState, StopCard } from "../../application/contextLayers";
import type { LayerMetadata, SimulationRunResult } from "../../domain/types";
import { fmt } from "../../application/labels";
import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";
import { IconAlert } from "../ui/icons";
import { CONTEXT_LAYERS, ScenarioMap, type ContextGeoJson, type ContextLayerKey, type ContextVisibility } from "./ScenarioMap";

type Mode = "side" | "toggle";
interface Props {
  network: Network; comparison: ComparisonResult | null; defaultMode?: Mode;
  /** Capas Pass 1: null/undefined ⇒ toggle deshabilitado (motivo según `layerStatus`). */
  buildingsGeoJson?: ContextGeoJson; censoGeoJson?: ContextGeoJson; busRoutesGeoJson?: ContextGeoJson; waysGeoJson?: ContextGeoJson;
  stopsGeoJson?: ContextGeoJson;
  /** Visibilidad controlada desde el estado de la app (el botón "Preparar Demo" enciende capas). */
  contextVisible: ContextVisibility; onContextVisibleChange: Dispatch<SetStateAction<ContextVisibility>>;
  /** Estado de carga y procedencia por capa (etiqueta del toggle y leyenda de fuentes). */
  layerStatus?: ContextLayers;
}

export function ComparisonMap(props: Props) {
  const { network, comparison, buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, layerStatus } = props;
  const [mode, setMode] = useState<Mode>(props.defaultMode ?? "side");
  const { contextVisible: ctxVisible, onContextVisibleChange: setCtxVisible } = props;
  const ctxData: Record<ContextLayerKey, ContextGeoJson> = {
    buildings: buildingsGeoJson, censo: censoGeoJson, bus: busRoutesGeoJson, ways: waysGeoJson, stops: stopsGeoJson,
  };
  const stopsSt = layerStatus?.stops;
  const stop = stopsSt?.status === "ready" && ctxVisible.stops ? { card: stopsSt.layer.stop ?? null, meta: stopsSt.layer.meta } : null;
  const [idx, setIdx] = useState(0);
  const [show, setShow] = useState<"base" | "proposal">("base");
  const maps = useRef<{ base?: MlMap; proposal?: MlMap }>({});
  const syncing = useRef(false);

  const timeline = comparison?.base.timeline ?? [];
  const hasTl = timeline.length > 0;
  const safeIdx = Math.min(idx, Math.max(0, timeline.length - 1));
  const alertIds = useMemo(() => spilloverLinkIds(comparison), [comparison]);
  const rejected = !!comparison && (comparison.proposal_rejected_for_spillover || comparison.spillover_alerts.length > 0);

  const baseFrame = useMemo(() => buildFrame(network, comparison?.base ?? null, safeIdx, new Set()), [network, comparison, safeIdx]);
  const propFrame = useMemo(() => buildFrame(network, comparison?.proposal ?? null, safeIdx, alertIds), [network, comparison, safeIdx, alertIds]);

  const sync = (from: "base" | "proposal") => (m: MlMap) => {
    if (syncing.current) return;
    const other = maps.current[from === "base" ? "proposal" : "base"];
    if (!other) return;
    syncing.current = true;
    other.jumpTo({ center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() });
    syncing.current = false;
  };
  const reg = (k: "base" | "proposal") => (m: MlMap) => { maps.current[k] = m; };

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

  const layerProps = { buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, contextVisible: ctxVisible };
  const visibleSources = CONTEXT_LAYERS.filter(({ key }) => ctxData[key] && ctxVisible[key])
    .map(({ key, label }) => ({ key, label, st: layerStatus?.[key] }));
  const t = hasTl ? timeline[safeIdx].time_s : 0;
  const mapBase = <ScenarioMap key="b" network={network} frame={baseFrame} title="Base (supuesto)" {...layerProps} onReady={reg("base")} onUserMove={sync("base")} />;
  const mapProp = <ScenarioMap key="p" network={network} frame={propFrame} title="Propuesta (supuesto)" {...layerProps} onReady={reg("proposal")} onUserMove={sync("proposal")} />;

  return (
    <section className="flex flex-col gap-2">
      {rejected && (
        <div role="alert" className="flex items-start gap-2 rounded-control border border-negative/70 bg-negative-soft px-3 py-2 text-sm text-ink">
          <IconAlert className="mt-0.5 shrink-0 text-negative" />
          <span><b className="font-semibold text-negative">Alerta de derrame:</b> {comparison?.proposal_rejected_for_spillover ? "propuesta rechazada por traslado de cola. " : ""}
            {comparison?.spillover_alerts.map((a) => a.link_name).join(" · ")}</span>
        </div>
      )}
      {comparison && <DecisionStrip c={comparison} />}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Modo de vista" className="flex gap-1 rounded-control border border-line p-0.5">
          {(["side", "toggle"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
              className={`rounded-control px-3 py-1 text-sm transition-colors ${mode === m ? "bg-accent font-semibold text-accent-ink" : "bg-surface-sunken text-ink-muted hover:bg-surface-hover hover:text-ink"}`}>
              {m === "side" ? "Lado a lado" : "Alternar"}
            </button>
          ))}
        </div>
        {mode === "toggle" && (
          <div role="group" aria-label="Escenario visible" className="flex gap-1 rounded-control border border-line p-0.5">
            {(["base", "proposal"] as const).map((k) => (
              <button key={k} onClick={() => setShow(k)} aria-pressed={show === k}
                className={`rounded-control px-3 py-1 text-sm transition-colors ${show === k ? "bg-accent font-semibold text-accent-ink" : "bg-surface-sunken text-ink-muted hover:bg-surface-hover hover:text-ink"}`}>
                {k === "base" ? "Base" : "Propuesta"}
              </button>
            ))}
          </div>
        )}
        <div role="group" aria-label="Capas contextuales" className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-1 text-ink-subtle">Capas:</span>
          {CONTEXT_LAYERS.map(({ key, label }) => {
            const available = !!ctxData[key];
            const st = layerStatus?.[key];
            const why = unavailableReason(st);
            const meta = st?.status === "ready" ? st.layer.meta : null;
            return (
              <label key={key} title={available ? (meta ? `${meta.source_name ?? st?.status} · ${meta.status ?? "estado no informado"}` : undefined) : why}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${available
                  ? `cursor-pointer ${ctxVisible[key] ? "border-accent/60 bg-accent-soft text-ink" : "border-line-strong text-ink-muted hover:bg-surface-hover"}`
                  : "cursor-not-allowed border-line text-ink-subtle"}`}>
                <input type="checkbox" disabled={!available} checked={available && !!ctxVisible[key]}
                  onChange={(e) => setCtxVisible((v) => ({ ...v, [key]: e.target.checked }))} />
                {label}
                {available && st?.status === "ready" && <span className="text-ink-subtle">{st.layer.fc.features.length}</span>}
                {!available && <em className={`not-italic ${st?.status === "error" ? "text-negative" : "text-ink-subtle"}`}>· {why}</em>}
              </label>
            );
          })}
        </div>
      </div>
      {/* Árbol estable (mismos wrappers en ambos modos): cambiar de modo solo cambia clases, nunca remonta MapLibre. */}
      {/* Lado a lado se apila bajo 640 px para no aplastar los lienzos; cada mapa conserva alto propio. */}
      <div className={`grid gap-2 ${mode === "side" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"}`}>
        <div key="b" className={mode === "toggle" && show !== "base" ? "hidden" : "h-[320px] min-w-0 sm:h-[420px]"}>{mapBase}</div>
        <div key="p" className={mode === "toggle" && show !== "proposal" ? "hidden" : "h-[320px] min-w-0 sm:h-[420px]"}>{mapProp}</div>
      </div>
      <MapLegend />
      {stop?.card && <StopCardView card={stop.card} meta={stop.meta} />}
      <div className="text-xs text-ink-muted">
        {!comparison ? (
          <p className="rounded-control border border-dashed border-line-strong px-3 py-2 text-ink-muted">Ejecuta una simulación para activar la línea de tiempo</p>
        ) : hasTl ? (
          <label className="flex items-center gap-3">
            <span className="w-32 shrink-0 text-ink">t = {t} s <em className="not-italic text-ink-subtle">(supuesto)</em></span>
            <input type="range" min={0} max={timeline.length - 1} value={safeIdx} onChange={(e) => setIdx(Number(e.target.value))} className="w-full"
              aria-label="Instante de la simulación" />
          </label>
        ) : (
          <p className="text-warning">Esta carga no graba línea de tiempo (solo la carga media): el mapa muestra la cola máxima de cada tramo.</p>
        )}
        {visibleSources.length > 0 && (
          <ul className="mt-2 space-y-0.5 text-ink-subtle" aria-label="Fuentes de capas contextuales">
            {visibleSources.map(({ key, label, st }) => {
              const m = st?.status === "ready" ? st.layer.meta : null;
              return (
                <li key={key}>
                  <b className="font-semibold text-ink-muted">{label}</b>: {m?.source_name ?? "fuente no informada"} · <em>{m?.status ?? "estado no informado"}</em>
                  {m?.fetched_at && <> · obtenido {m.fetched_at}</>}
                  {m?.source_url && <> · <a href={m.source_url} target="_blank" rel="noreferrer" className="break-all text-accent underline hover:text-accent-hover">{m.source_url}</a></>}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function unavailableReason(st: ContextLayerState | undefined): string {
  if (!st || st.status === "loading") return "Cargando capa…";
  if (st.status === "unavailable") return "No disponible en este caso";
  if (st.status === "error") return `Error al cargar: ${st.message}`;
  return "Sin datos";
}

/** Ficha compacta del paradero (dato publicado por Red Movilidad vía Croma; no es aforo). */
function StopCardView({ card, meta }: { card: StopCard; meta: LayerMetadata }) {
  const asOf = typeof meta.as_of === "string" ? meta.as_of.slice(0, 10) : null;
  return (
    <div aria-label={`Ficha paradero ${card.code}`}
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-control border border-[#f97316]/50 bg-surface-sunken px-3 py-2 text-xs text-ink">
      <span className="flex items-center gap-1.5 font-semibold text-ink">
        <span aria-hidden className="inline-block h-3 w-3 rounded-full border-2 border-black bg-[#f97316]" />
        {card.code} · {card.name}
      </span>
      <span className="flex flex-wrap gap-1" aria-label={`${card.routes.length} recorridos`}>
        {card.routes.map((r) => (
          <span key={r.code} title={r.longName ?? undefined} className="rounded-control border border-line-strong px-1.5 py-0.5 font-mono text-ink">{r.code}</span>
        ))}
      </span>
      {card.nearby && (
        <span className="text-ink-muted">
          <span className="inline-block h-2 w-2 rounded-full bg-blue-600 ring-1 ring-white" /> {card.nearby.count} paraderos
          {card.nearby.radiusM !== null && <> en {card.nearby.radiusM} m</>}{card.nearby.reference && <> de {card.nearby.reference}</>}
        </span>
      )}
      <span className="text-ink-subtle">
        <em>{meta.status ?? "estado no informado"}</em> · {meta.source_name ?? "fuente no informada"}{asOf && <> · al {asOf}</>} · no es aforo
      </span>
    </div>
  );
}

const balanced = (r: SimulationRunResult) => r.completed_trips + r.pending_in_network + r.pending_external === r.requested_trips;
const sgn = (n: number, d = 1) => `${n > 0 ? "+" : ""}${fmt(n, d)}`;

/** Veredicto de un vistazo junto al mapa (cifras del modelo, supuesto); el detalle vive en «Resultado de la simulación». */
function DecisionStrip({ c }: { c: ComparisonResult }) {
  const ok = balanced(c.base) && balanced(c.proposal);
  const better = c.delta_delay_veh_min <= 0;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-control bg-surface-sunken px-3 py-2 text-sm md:grid-cols-4" aria-label={`Resumen de ${c.demand_label}`}>
      <div><dt className="text-xs text-ink-subtle">Carga</dt><dd className="font-semibold">{c.demand_label.split("(")[0].trim()}</dd></div>
      <div><dt className="text-xs text-ink-subtle">Demora total</dt>
        <dd className={`font-semibold ${better ? "text-positive" : "text-negative"}`}>{sgn(c.delta_delay_pct)} % <span className="font-normal text-ink-subtle">vs base</span></dd></div>
      <div><dt className="text-xs text-ink-subtle">Viajes completados</dt>
        <dd className={`font-semibold ${c.delta_completed_trips >= 0 ? "text-positive" : "text-negative"}`}>{sgn(c.delta_completed_trips, 0)}</dd></div>
      <div><dt className="text-xs text-ink-subtle">Mismos viajes</dt>
        <dd className={`font-semibold ${ok ? "text-positive" : "text-negative"}`}>{ok ? "balance cuadra" : "balance no cuadra"}</dd></div>
    </dl>
  );
}

const Swatch = ({ className = "", style }: { className?: string; style?: CSSProperties }) =>
  <span aria-hidden className={`inline-block shrink-0 ${className}`} style={style} />;

/**
 * Leyenda permanente pegada bajo los lienzos (nunca encima: no tapa el mapa a 1280×720).
 * Explica cada marca del simulador; pasa el cursor o toca un tramo/cruce para ver su ficha.
 */
function MapLegend() {
  return (
    <div role="group" aria-label="Leyenda del mapa"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-control bg-surface-sunken px-3 py-2 text-xs text-ink-muted">
      <span className="flex items-center gap-1.5">
        <span className="flex flex-col">
          <Swatch className="h-2 w-16 rounded-full" style={{ background: "linear-gradient(90deg,#22c55e,#f59e0b 50%,#dc2626)" }} />
          <span className="mt-0.5 flex w-16 justify-between text-[10px] leading-none text-ink-subtle"><span>0%</span><span>50%</span><span>100%</span></span>
        </span>
        ocupación de cola del tramo
        <HelpTip label="color de los tramos" text={GLOSSARY.queueColor} />
      </span>
      <span className="flex items-center gap-1.5"><Swatch className="legend-pulse h-2.5 w-6 rounded-full bg-[#ef4444]/70 blur-[1px]" /> derrame / traslado de fila</span>
      <span className="flex items-center gap-1.5"><Swatch className="h-3 w-3 rounded-full bg-[#a855f7]/60 ring-1 ring-[#d8b4fe]" /> cola exterior (antes de entrar)</span>
      <span className="flex items-center gap-1.5"><Swatch className="h-2.5 w-2.5 rounded-full bg-[#e2e8f0] ring-2 ring-[#0f172a]" /> cruce semaforizado</span>
      <span className="flex items-center gap-1.5">
        <Swatch className="h-3 w-3 rounded-full bg-[#f97316] ring-2 ring-[#111827]" /> PC207
        <Swatch className="ml-1 h-2.5 w-2.5 rounded-full bg-[#2563eb] ring-1 ring-white" /> paraderos Red
      </span>
      <span className="flex items-center gap-1.5"><Swatch className="w-6 border-t-2 border-dashed border-current" /> recorrido Red (no indica congestión)</span>
      <span className="text-ink-subtle">Pasa el cursor o toca un tramo para ver su cola.</span>
    </div>
  );
}
