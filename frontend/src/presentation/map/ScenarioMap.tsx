import { useEffect, useRef } from "react";
import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
// MapLibre 6 deriva la URL del worker de import.meta.url (./maplibre-gl-worker.mjs), que no existe tras el bundle:
// sin esto el worker falla ("Worker failed to load") y no se dibuja NINGUNA fuente GeoJSON. Vite copia el worker y da su URL.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
setWorkerUrl(maplibreWorkerUrl);
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import type { Network } from "../../domain/types";
import { LOCAL_STYLE, REMOTE_STYLE, type MapFrame } from "./mapData";
import { CONTEXT_LAYER_KEYS, CONTEXT_LAYER_LABEL, type ContextLayerKey } from "../../application/contextLayers";

/** Capas contextuales de Pass 1 (GET /api/cases/{id}/layers/{name}); null/undefined ⇒ sin datos. */
export type { ContextLayerKey };
export type ContextGeoJson = FeatureCollection | null | undefined;
export type ContextVisibility = Partial<Record<ContextLayerKey, boolean>>;
export const CONTEXT_LAYERS: { key: ContextLayerKey; label: string }[] =
  CONTEXT_LAYER_KEYS.map((key) => ({ key, label: CONTEXT_LAYER_LABEL[key] }));

interface Props {
  network: Network; frame: MapFrame; title: string;
  onReady?: (m: MlMap) => void; onUserMove?: (m: MlMap) => void;
  buildingsGeoJson?: ContextGeoJson; censoGeoJson?: ContextGeoJson; busRoutesGeoJson?: ContextGeoJson; waysGeoJson?: ContextGeoJson;
  contextVisible?: ContextVisibility;
}

const SRC = ["links", "nodes", "ext"] as const;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const CTX_SRC: Record<ContextLayerKey, string> = { buildings: "ctx-buildings", censo: "ctx-censo", bus: "ctx-bus", ways: "ctx-ways" };
/** Capas MapLibre por clave contextual (para alternar visibilidad). */
const CTX_LAYERS: Record<ContextLayerKey, string[]> = {
  buildings: ["ctx-buildings-fill"], censo: ["ctx-censo-fill", "ctx-censo-line"], bus: ["ctx-bus-line"], ways: ["ctx-ways-line"],
};

function ensureLayers(map: MlMap) {
  for (const s of SRC) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  for (const s of Object.values(CTX_SRC)) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  if (map.getLayer("links")) return;
  // Contexto primero: queda debajo de colas y alertas.
  map.addLayer({ id: "ctx-censo-fill", type: "fill", source: CTX_SRC.censo, layout: { visibility: "none" },
    paint: { "fill-color": "#38bdf8", "fill-opacity": 0.12 } });
  map.addLayer({ id: "ctx-censo-line", type: "line", source: CTX_SRC.censo, layout: { visibility: "none" },
    paint: { "line-color": "#38bdf8", "line-width": 1, "line-opacity": 0.6 } });
  map.addLayer({ id: "ctx-ways-line", type: "line", source: CTX_SRC.ways, layout: { visibility: "none" },
    paint: { "line-color": "#64748b", "line-width": 1.2, "line-opacity": 0.8 } });
  map.addLayer({ id: "ctx-buildings-fill", type: "fill", source: CTX_SRC.buildings, layout: { visibility: "none" },
    paint: { "fill-color": "#94a3b8", "fill-opacity": 0.35, "fill-outline-color": "#cbd5e1" } });
  map.addLayer({ id: "ctx-bus-line", type: "line", source: CTX_SRC.bus, layout: { visibility: "none", "line-cap": "round" },
    // Color oficial del recorrido si viene en la capa (Red Movilidad); si no, amarillo.
    paint: { "line-color": ["coalesce", ["get", "color"], "#facc15"], "line-width": 2.5, "line-dasharray": [2, 1.5], "line-opacity": 0.85 } });
  map.addLayer({ id: "links-alert", type: "line", source: "links", filter: ["==", ["get", "spill"], true],
    paint: { "line-color": "#ef4444", "line-width": 16, "line-opacity": 0.55, "line-blur": 2 } });
  map.addLayer({ id: "links", type: "line", source: "links", layout: { "line-cap": "round" },
    paint: {
      "line-width": ["+", 3, ["*", 7, ["get", "ratio"]]],
      "line-color": ["interpolate", ["linear"], ["get", "ratio"], 0, "#22c55e", 0.5, "#f59e0b", 1, "#dc2626"],
    } });
  map.addLayer({ id: "nodes", type: "circle", source: "nodes",
    paint: { "circle-radius": 6, "circle-color": "#e2e8f0", "circle-stroke-color": "#0f172a", "circle-stroke-width": 2 } });
  map.addLayer({ id: "ext", type: "circle", source: "ext",
    paint: { "circle-radius": ["min", 26, ["+", 6, ["/", ["get", "e"], 12]]], "circle-color": "#a855f7", "circle-opacity": 0.55,
      "circle-stroke-color": "#d8b4fe", "circle-stroke-width": 1.5 } });
}

export function ScenarioMap(props: Props) {
  const { network, frame, title, buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, contextVisible } = props;
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const ctx: Record<ContextLayerKey, ContextGeoJson> = { buildings: buildingsGeoJson, censo: censoGeoJson, bus: busRoutesGeoJson, ways: waysGeoJson };
  const ctxRef = useRef({ data: ctx, visible: contextVisible ?? {} });
  ctxRef.current = { data: ctx, visible: contextVisible ?? {} };
  const cb = useRef({ onReady: props.onReady, onUserMove: props.onUserMove });
  cb.current = { onReady: props.onReady, onUserMove: props.onUserMove };

  const push = (map: MlMap) => {
    if (!map.getSource("links")) return;
    (map.getSource("links") as GeoJSONSource).setData(frameRef.current.links);
    (map.getSource("nodes") as GeoJSONSource).setData(frameRef.current.nodes);
    (map.getSource("ext") as GeoJSONSource).setData(frameRef.current.ext);
  };

  const pushContext = (map: MlMap) => {
    const { data, visible } = ctxRef.current;
    for (const k of CONTEXT_LAYERS.map((c) => c.key)) {
      const src = map.getSource(CTX_SRC[k]) as GeoJSONSource | undefined;
      if (!src) return;
      const fc = data[k];
      src.setData(fc ?? EMPTY);
      const vis = fc && visible[k] ? "visible" : "none";
      for (const id of CTX_LAYERS[k]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  };

  useEffect(() => {
    if (!box.current) return;
    const el = box.current;
    const map = new MapLibreMap({
      container: el, style: REMOTE_STYLE,
      center: [network.center.lon, network.center.lat], zoom: 15.2, attributionControl: false,
    });
    mapRef.current = map;
    // Fallback offline solo si el estilo remoto NO llegó a cargar: un 404 de tile/glyph posterior no borra el mapa base.
    let fellBack = false, styleReady = false;
    const fallback = () => { if (fellBack || styleReady) return; fellBack = true; map.setStyle(LOCAL_STYLE); };
    const timer = window.setTimeout(fallback, 4000);
    map.on("error", fallback);
    map.on("style.load", () => { styleReady = true; ensureLayers(map); push(map); pushContext(map); });
    map.on("move", (e: { originalEvent?: unknown }) => { if (e.originalEvent) cb.current.onUserMove?.(map); });
    // El contenedor cambia de tamaño al alternar lado-a-lado ↔ toggle (o al pasar de display:none a visible):
    // sin resize() MapLibre queda con canvas 0×0 o estirado.
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (el.clientWidth > 0 && el.clientHeight > 0) map.resize(); });
    });
    ro.observe(el);
    const blink = window.setInterval(() => {
      if (map.getLayer("links-alert")) {
        const on = Math.floor(Date.now() / 500) % 2 === 0;
        map.setPaintProperty("links-alert", "line-opacity", on ? 0.7 : 0.15);
      }
    }, 500);
    cb.current.onReady?.(map);
    return () => {
      ro.disconnect(); cancelAnimationFrame(raf);
      window.clearTimeout(timer); window.clearInterval(blink); map.remove(); mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id]);

  useEffect(() => { if (mapRef.current) push(mapRef.current); }, [frame]);
  useEffect(() => { if (mapRef.current) pushContext(mapRef.current); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson,
      contextVisible?.buildings, contextVisible?.censo, contextVisible?.bus, contextVisible?.ways]);

  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden rounded-lg border border-slate-700">
      {/* Inline a propósito: maplibre-gl.css (sin @layer) fija `.maplibregl-map{position:relative}` y vence a las
          utilidades de Tailwind 4 (en @layer) → `absolute inset-0` quedaba anulado y el mapa medía 0 px de alto. */}
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <span className="absolute left-2 top-2 z-10 rounded bg-slate-900/80 px-2 py-1 text-xs font-semibold text-slate-100">{title}</span>
    </div>
  );
}
