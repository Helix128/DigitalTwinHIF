import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Map as MlMap } from "maplibre-gl";
import type { ComparisonResult, Network } from "../../domain/types";
import { buildFrame, spilloverLinkIds } from "./mapData";
import type { ContextLayers, ContextLayerState, StopCard } from "../../application/contextLayers";
import type { LayerMetadata } from "../../domain/types";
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
        <div role="alert" className="rounded-md border border-red-500 bg-red-950/70 px-3 py-2 text-sm font-semibold text-red-200">
          ⚠ Alerta de derrame: {comparison?.proposal_rejected_for_spillover ? "propuesta rechazada por traslado de cola. " : ""}
          {comparison?.spillover_alerts.map((a) => a.link_name).join(" · ")}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Modo de vista" className="flex gap-1">
          {(["side", "toggle"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m}
              className={`rounded px-3 py-1 ${mode === m ? "bg-sky-700 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>
              {m === "side" ? "Lado a lado" : "Alternar"}
            </button>
          ))}
        </div>
        {mode === "toggle" && (
          <div role="group" aria-label="Escenario visible" className="flex gap-1">
            {(["base", "proposal"] as const).map((k) => (
              <button key={k} onClick={() => setShow(k)} aria-pressed={show === k}
                className={`rounded px-3 py-1 ${show === k ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300"}`}>
                {k === "base" ? "Base" : "Propuesta"}
              </button>
            ))}
          </div>
        )}
        <span className="mx-1 text-slate-600">|</span>
        <div role="group" aria-label="Capas contextuales" className="flex flex-wrap gap-2 text-xs">
          {CONTEXT_LAYERS.map(({ key, label }) => {
            const available = !!ctxData[key];
            const st = layerStatus?.[key];
            const why = unavailableReason(st);
            const meta = st?.status === "ready" ? st.layer.meta : null;
            return (
              <label key={key} title={available ? (meta ? `${meta.source_name ?? st?.status} · ${meta.status ?? "estado no informado"}` : undefined) : why}
                className={`flex items-center gap-1 rounded px-2 py-1 ring-1 ring-slate-700 ${available ? "text-slate-200" : "cursor-not-allowed text-slate-500"}`}>
                <input type="checkbox" disabled={!available} checked={available && !!ctxVisible[key]}
                  onChange={(e) => setCtxVisible((v) => ({ ...v, [key]: e.target.checked }))} />
                {label}
                {available && st?.status === "ready" && <span className="text-slate-500"> · {st.layer.fc.features.length}</span>}
                {!available && <em className={`not-italic ${st?.status === "error" ? "text-red-400" : "text-amber-400/80"}`}> · {why}</em>}
              </label>
            );
          })}
        </div>
      </div>
      {/* Árbol estable (mismos wrappers en ambos modos): cambiar de modo solo cambia clases, nunca remonta MapLibre. */}
      <div className={`grid h-[420px] gap-2 ${mode === "side" ? "grid-cols-2" : "grid-cols-1"}`}>
        <div key="b" className={mode === "toggle" && show !== "base" ? "hidden" : "h-full min-w-0"}>{mapBase}</div>
        <div key="p" className={mode === "toggle" && show !== "proposal" ? "hidden" : "h-full min-w-0"}>{mapProp}</div>
      </div>
      {stop?.card && <StopCardView card={stop.card} meta={stop.meta} />}
      <div className="text-xs text-slate-300">
        {hasTl ? (
          <label className="flex items-center gap-3">
            <span className="w-28 shrink-0">t = {t} s · <em>supuesto</em></span>
            <input type="range" min={0} max={timeline.length - 1} value={safeIdx} onChange={(e) => setIdx(Number(e.target.value))} className="w-full" />
          </label>
        ) : (
          <p className="text-amber-300">Sin línea de tiempo en esta carga (solo se graba en carga media): se muestran colas máximas por tramo.</p>
        )}
        <p className="mt-1 text-slate-400">Color/ancho = cola ÷ capacidad de almacenamiento (verde→rojo). Círculos violeta = cola exterior. Halo rojo = derrame.
          {ctxVisible.bus && ctxData.bus && <> Línea <b>discontinua</b> = recorrido Red con su color oficial (no indica congestión).</>}
          {ctxVisible.stops && ctxData.stops && <> Círculo naranjo = PC207; azules = paraderos cercanos (clic para ficha).</>}</p>
        {visibleSources.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-slate-400" aria-label="Fuentes de capas contextuales">
            {visibleSources.map(({ key, label, st }) => {
              const m = st?.status === "ready" ? st.layer.meta : null;
              return (
                <li key={key}>
                  <b className="text-slate-300">{label}</b>: {m?.source_name ?? "fuente no informada"} · <em>{m?.status ?? "estado no informado"}</em>
                  {m?.fetched_at && <> · obtenido {m.fetched_at}</>}
                  {m?.source_url && <> · <a href={m.source_url} target="_blank" rel="noreferrer" className="break-all text-sky-400 underline">{m.source_url}</a></>}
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
      className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-orange-500/60 bg-slate-950/60 px-3 py-2 text-xs text-slate-200">
      <span className="flex items-center gap-1.5 font-semibold text-orange-300">
        <span aria-hidden className="inline-block h-3 w-3 rounded-full border-2 border-slate-900 bg-orange-500" />
        {card.code} · {card.name}
      </span>
      <span className="flex flex-wrap gap-1" aria-label={`${card.routes.length} recorridos`}>
        {card.routes.map((r) => (
          <span key={r.code} title={r.longName ?? undefined} className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-100">{r.code}</span>
        ))}
      </span>
      {card.nearby && (
        <span className="text-slate-400">
          <span className="inline-block h-2 w-2 rounded-full bg-blue-600 ring-1 ring-white" /> {card.nearby.count} paraderos
          {card.nearby.radiusM !== null && <> en {card.nearby.radiusM} m</>}{card.nearby.reference && <> de {card.nearby.reference}</>}
        </span>
      )}
      <span className="text-slate-500">
        <em>{meta.status ?? "estado no informado"}</em> · {meta.source_name ?? "fuente no informada"}{asOf && <> · al {asOf}</>} · no es aforo
      </span>
    </div>
  );
}
