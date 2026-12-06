import { useEffect, useRef } from "react";
import { Map as MapLibreMap, Popup, setWorkerUrl } from "maplibre-gl";
// MapLibre 6 deriva la URL del worker de import.meta.url (./maplibre-gl-worker.mjs), que no existe tras el bundle:
// sin esto el worker falla ("Worker failed to load") y no se dibuja NINGUNA fuente GeoJSON. Vite copia el worker y da su URL.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
setWorkerUrl(maplibreWorkerUrl);
import "maplibre-gl/dist/maplibre-gl.css";
import type { GeoJSONSource, MapLayerMouseEvent, Map as MlMap } from "maplibre-gl";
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
  stopsGeoJson?: ContextGeoJson;
  contextVisible?: ContextVisibility;
}

const SRC = ["links", "nodes", "ext"] as const;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const CTX_SRC: Record<ContextLayerKey, string> = { buildings: "ctx-buildings", censo: "ctx-censo", bus: "ctx-bus", ways: "ctx-ways", stops: "ctx-stops" };
/** Capas MapLibre por clave contextual (para alternar visibilidad). */
const CTX_LAYERS: Record<ContextLayerKey, string[]> = {
  buildings: ["ctx-buildings-fill"], censo: ["ctx-censo-fill", "ctx-censo-line"], bus: ["ctx-bus-casing", "ctx-bus-line"], ways: ["ctx-ways-line"],
  stops: ["ctx-stops-circle"],
};

/** Paleta contextual según fondo: Positron (claro) o fallback offline oscuro. Probada para proyector 1280×720. */
const THEME = {
  light: { censo: "#0369a1", censoFill: 0.1, ways: "#334155", bld: "#475569", bldOutline: "#1e293b", bldFill: 0.32, casing: "#ffffff" },
  dark: { censo: "#38bdf8", censoFill: 0.12, ways: "#94a3b8", bld: "#94a3b8", bldOutline: "#cbd5e1", bldFill: 0.35, casing: "#0f172a" },
};

/** Popup del paradero con DOM + textContent (sin innerHTML: los textos vienen de una fuente externa). */
function stopPopupNode(p: Record<string, unknown>, fallbackStatus: string): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = "color:#0f172a;font:12px/1.35 system-ui,sans-serif;max-width:220px";
  const line = (text: string, css = "") => { const d = document.createElement("div"); d.textContent = text; d.style.cssText = css; el.appendChild(d); };
  let codes: string[] = [];
  try { const rc = typeof p.route_codes === "string" ? JSON.parse(p.route_codes) : p.route_codes; if (Array.isArray(rc)) codes = rc.map(String); } catch { /* sin recorridos */ }
  line(`${p.code ?? "?"} · ${p.name ?? ""}`, "font-weight:700");
  if (codes.length) line(`Recorridos (${codes.length}): ${codes.join(", ")}`);
  if (typeof p.distance_m === "number") line(`a ${p.distance_m} m del centro de búsqueda de paraderos (ver ficha)`, "color:#475569");
  line(`${p.status ?? fallbackStatus} · Red Movilidad vía Croma · no es aforo`, "color:#475569;font-style:italic");
  return el;
}

/** Ficha del tramo o cruce bajo el cursor (DOM + textContent; cifras del modelo, supuesto). */
function featureTipNode(layer: "links" | "nodes", p: Record<string, unknown>): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = "color:#0f172a;font:12px/1.4 system-ui,sans-serif;max-width:240px;font-variant-numeric:tabular-nums";
  const line = (text: string, css = "") => { const d = document.createElement("div"); d.textContent = text; d.style.cssText = css; el.appendChild(d); };
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : Number(x) || 0);
  if (layer === "nodes") {
    line(String(p.name ?? "Cruce"), "font-weight:700");
    line("Cruce semaforizado modelado", "color:#475569");
    return el;
  }
  const q = num(p.q), cap = num(p.cap), e = num(p.e), ratio = cap > 0 ? q / cap : num(p.ratio);
  const spill = p.spill === true || p.spill === "true";
  const [state, color] = spill ? ["Derrame / Alerta", "#b91c1c"] : ratio >= 0.5 ? ["En congestión", "#b45309"] : ["Fluido", "#15803d"];
  line(String(p.name ?? p.id ?? "Tramo"), "font-weight:700");
  line(`Cola: ${q.toLocaleString("es-CL", { maximumFractionDigits: 0 })} / ${cap.toLocaleString("es-CL", { maximumFractionDigits: 0 })} veh (${Math.round(ratio * 100)} %)`);
  if (e > 0) line(`Cola exterior: ${e.toLocaleString("es-CL", { maximumFractionDigits: 0 })} veh`);
  line(state, `font-weight:600;color:${color}`);
  line("Proyección del modelo (supuesto)", "color:#475569;font-style:italic");
  return el;
}

function ensureLayers(map: MlMap, dark: boolean) {
  const t = dark ? THEME.dark : THEME.light;
  for (const s of SRC) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  for (const s of Object.values(CTX_SRC)) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  if (map.getLayer("links")) return;
  // Contexto primero: queda debajo de colas y alertas.
  map.addLayer({ id: "ctx-censo-fill", type: "fill", source: CTX_SRC.censo, layout: { visibility: "none" },
    paint: { "fill-color": t.censo, "fill-opacity": t.censoFill } });
  map.addLayer({ id: "ctx-censo-line", type: "line", source: CTX_SRC.censo, layout: { visibility: "none" },
    paint: { "line-color": t.censo, "line-width": 1, "line-opacity": 0.7 } });
  map.addLayer({ id: "ctx-ways-line", type: "line", source: CTX_SRC.ways, layout: { visibility: "none" },
    paint: { "line-color": t.ways, "line-width": 1.4, "line-opacity": 0.75 } });
  map.addLayer({ id: "ctx-buildings-fill", type: "fill", source: CTX_SRC.buildings, layout: { visibility: "none" },
    paint: { "fill-color": t.bld, "fill-opacity": t.bldFill, "fill-outline-color": t.bldOutline } });
  // Casing bajo el recorrido: separa colores oficiales claros (p. ej. amarillo) del fondo.
  map.addLayer({ id: "ctx-bus-casing", type: "line", source: CTX_SRC.bus, layout: { visibility: "none", "line-cap": "round" },
    paint: { "line-color": t.casing, "line-width": 5, "line-opacity": 0.75 } });
  map.addLayer({ id: "ctx-bus-line", type: "line", source: CTX_SRC.bus, layout: { visibility: "none", "line-cap": "round" },
    // Color oficial del recorrido si viene en la capa (Red Movilidad); si no, amarillo.
    paint: { "line-color": ["coalesce", ["get", "color"], "#ca8a04"], "line-width": 3, "line-dasharray": [2, 1.5], "line-opacity": 0.95 } });
  // Casing bajo los tramos: integra verde/ámbar/rojo a la calzada de Positron (ancho = tramo + 3).
  map.addLayer({ id: "links-casing", type: "line", source: "links", layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-width": ["+", 6, ["*", 7, ["get", "ratio"]]], "line-color": t.casing, "line-opacity": 0.7 } });
  map.addLayer({ id: "links-alert", type: "line", source: "links", filter: ["==", ["get", "spill"], true],
    paint: { "line-color": "#ef4444", "line-width": 16, "line-opacity": 0.55, "line-blur": 2 } });
  map.addLayer({ id: "links", type: "line", source: "links", layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-width": ["+", 3, ["*", 7, ["get", "ratio"]]],
      "line-color": ["interpolate", ["linear"], ["get", "ratio"], 0, "#22c55e", 0.5, "#f59e0b", 1, "#dc2626"],
    } });
  map.addLayer({ id: "nodes", type: "circle", source: "nodes",
    paint: { "circle-radius": 6, "circle-color": "#e2e8f0", "circle-stroke-color": "#0f172a", "circle-stroke-width": 2 } });
  // Paraderos encima de todo: PC207 destacado en naranjo, cercanos en azul (círculos: no dependen de glifos del estilo).
  map.addLayer({ id: "ctx-stops-circle", type: "circle", source: CTX_SRC.stops, layout: { visibility: "none" },
    paint: {
      "circle-radius": ["case", ["==", ["get", "is_pc207"], true], 9, 5],
      "circle-color": ["case", ["==", ["get", "is_pc207"], true], "#f97316", "#2563eb"],
      "circle-stroke-color": ["case", ["==", ["get", "is_pc207"], true], "#111827", "#ffffff"],
      "circle-stroke-width": ["case", ["==", ["get", "is_pc207"], true], 2.5, 1.5],
    } });
  map.addLayer({ id: "ext", type: "circle", source: "ext",
    paint: { "circle-radius": ["min", 26, ["+", 6, ["/", ["get", "e"], 12]]], "circle-color": "#a855f7", "circle-opacity": 0.55,
      "circle-stroke-color": "#d8b4fe", "circle-stroke-width": 1.5 } });
}

export function ScenarioMap(props: Props) {
  const { network, frame, title, buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, contextVisible } = props;
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const ctx: Record<ContextLayerKey, ContextGeoJson> = {
    buildings: buildingsGeoJson, censo: censoGeoJson, bus: busRoutesGeoJson, ways: waysGeoJson, stops: stopsGeoJson,
  };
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
      // Atribución compacta: el fondo usa datos OSM (OpenFreeMap) y su licencia exige créditos visibles.
      center: [network.center.lon, network.center.lat], zoom: 15.2, attributionControl: { compact: true },
    });
    mapRef.current = map;
    // Fallback offline solo si el estilo remoto NO llegó a cargar: un 404 de tile/glyph posterior no borra el mapa base.
    let fellBack = false, styleReady = false;
    const fallback = () => { if (fellBack || styleReady) return; fellBack = true; map.setStyle(LOCAL_STYLE); };
    const timer = window.setTimeout(fallback, 4000);
    map.on("error", fallback);
    map.on("style.load", () => { styleReady = true; ensureLayers(map, fellBack); push(map); pushContext(map); });
    map.on("click", "ctx-stops-circle", (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== "Point") return;
      new Popup({ closeButton: true, maxWidth: "240px" })
        .setLngLat(f.geometry.coordinates as [number, number])
        .setDOMContent(stopPopupNode(f.properties ?? {}, "publicado"))
        .addTo(map);
    });
    // Tooltip de tramos y cruces: hover (mousemove) y clic/toque. Un solo popup por mapa, sin innerHTML.
    const tip = new Popup({ closeButton: false, closeOnClick: false, maxWidth: "260px", offset: 10 });
    // Dueño del popup: salir de un cruce hacia un tramo no debe cerrar la ficha que el tramo acaba de abrir.
    let owner: "links" | "nodes" | null = null;
    for (const layer of ["links", "nodes"] as const) {
      const show = (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f) return;
        owner = layer;
        map.getCanvas().style.cursor = "pointer";
        tip.setLngLat(e.lngLat).setDOMContent(featureTipNode(layer, f.properties ?? {})).addTo(map);
      };
      map.on("mousemove", layer, show);
      map.on("click", layer, show);
      map.on("mouseleave", layer, () => {
        if (owner !== layer) return;
        owner = null; map.getCanvas().style.cursor = ""; tip.remove();
      });
    }
    map.on("mouseenter", "ctx-stops-circle", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "ctx-stops-circle", () => { map.getCanvas().style.cursor = ""; });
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
    [buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson,
      contextVisible?.buildings, contextVisible?.censo, contextVisible?.bus, contextVisible?.ways, contextVisible?.stops]);

  return (
    <div className="relative h-full min-h-[320px] w-full overflow-hidden rounded-control border border-line bg-surface-sunken">
      {/* Inline a propósito: maplibre-gl.css (sin @layer) fija `.maplibregl-map{position:relative}` y vence a las
          utilidades de Tailwind 4 (en @layer) → `absolute inset-0` quedaba anulado y el mapa medía 0 px de alto. */}
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <span className="absolute left-2 top-2 z-10 rounded-control bg-surface-sunken/85 px-2 py-1 text-xs font-semibold text-ink shadow-[0_2px_8px_rgb(0_0_0/0.3)]">{title}</span>
    </div>
  );
}
