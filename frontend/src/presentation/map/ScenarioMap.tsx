import { useEffect, useMemo, useRef } from "react";
import { usePrefersReducedMotion } from "./flow/useFlowPlayback";
import { LngLatBounds, Map as MapLibreMap, Marker, Popup, setWorkerUrl } from "maplibre-gl";
// MapLibre 6 deriva la URL del worker de import.meta.url (./maplibre-gl-worker.mjs), que no existe tras el bundle:
// sin esto el worker falla ("Worker failed to load") y no se dibuja NINGUNA fuente GeoJSON. Vite copia el worker y da su URL.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
setWorkerUrl(maplibreWorkerUrl);
import "maplibre-gl/dist/maplibre-gl.css";
import type { ExpressionSpecification, GeoJSONSource, MapLayerMouseEvent, Map as MlMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import type { Network } from "../../domain/types";
import { LOCAL_STYLE, REMOTE_STYLE, type MapFrame } from "./mapData";
import { flowPalette, type FlowPalette } from "./flow/colors";
import { ASTRA_PALETTE, CONTEXT_THEME, MAP, trafficPalette } from "./palette";
import { CityController } from "./city3d/controller";
import type { CityScene } from "../../application/osm/osmCity";
import { SIMULATION_STATUS } from "../../application/labels";
import { CONTEXT_LAYER_KEYS, CONTEXT_LAYER_LABEL, type ContextLayerKey } from "../../application/contextLayers";

/** Capas contextuales de Pass 1 (GET /api/cases/{id}/layers/{name}); null/undefined ⇒ sin datos. */
export type { ContextLayerKey };
export type ContextGeoJson = FeatureCollection | null | undefined;
export type ContextVisibility = Partial<Record<ContextLayerKey, boolean>>;
export const CONTEXT_LAYERS: { key: ContextLayerKey; label: string }[] =
  CONTEXT_LAYER_KEYS.map((key) => ({ key, label: CONTEXT_LAYER_LABEL[key] }));

interface Props {
  network: Network;
  /** GeoJSON del instante actual (FlowModel.frame): tramos, filas, cruces, colas exteriores y partículas. Se re-empuja a cada cambio de referencia (≤30 fps). */
  frame: MapFrame; title: string;
  /** Lado de la lámina donde van las marcas de latitud (el mapa gemelo usa el lado opuesto). */
  side: "left" | "right";
  /** Tramo resaltado en ambos mapas y en la tabla de colas (tramo gemelo). */
  highlightId: string | null;
  /** Tramo seleccionado (selección coordinada): doble contorno sólido + rótulo `selectedLabel`, además del realce de `highlightId`. Sin dependencia del color de tráfico. */
  selectedId?: string | null; selectedLabel?: string;
  onHoverLink?: (id: string | null) => void;
  /** Clic/toque en un tramo: selección (la ficha del instante la muestra ComparisonMap). */
  onSelectLink?: (id: string) => void;
  onReady?: (m: MlMap) => void; onUserMove?: (m: MlMap) => void;
  buildingsGeoJson?: ContextGeoJson; censoGeoJson?: ContextGeoJson; busRoutesGeoJson?: ContextGeoJson; waysGeoJson?: ContextGeoJson;
  stopsGeoJson?: ContextGeoJson; redCoverageGeoJson?: ContextGeoJson;
  contextVisible?: ContextVisibility;
  /** Vista «Ciudad 2.5D»: inclinación, extrusión de edificios y capa three (autos, árboles, semáforos). */
  view3d?: boolean; city?: CityScene;
}

/** Inclinación de la vista 2.5D (grados). */
export const CITY_PITCH = 55;

const SRC = ["links", "queues", "nodes", "ext", "particles"] as const;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const CTX_SRC: Record<ContextLayerKey, string> = {
  buildings: "ctx-buildings", censo: "ctx-censo", bus: "ctx-bus", ways: "ctx-ways", stops: "ctx-stops", redCoverage: "ctx-red-coverage",
};
/** Capas MapLibre por clave contextual (para alternar visibilidad). */
const CTX_LAYERS: Record<ContextLayerKey, string[]> = {
  buildings: ["ctx-buildings-fill"], censo: ["ctx-censo-fill", "ctx-censo-line"], bus: ["ctx-bus-casing", "ctx-bus-line"], ways: ["ctx-ways-line"],
  stops: ["ctx-stops-circle"], redCoverage: ["ctx-red-coverage-fill", "ctx-red-coverage-line"],
};

/** Colores del mapa: literales centralizados en ./palette (tokens del manual leídos de index.css). */
const THEME = CONTEXT_THEME;
const CASING_BASE = MAP.casing;
const CASING_HIGHLIGHT = MAP.travertine;
const SIGNAL_FILL = MAP.graphite;
const SIGNAL_STROKE = MAP.travertine;
/** Última referencia empujada por fuente: omite setData idéntico (p. ej. cruces, que no cambian entre cuadros). */
const lastPushed = new WeakMap<MlMap, Partial<Record<(typeof SRC)[number], unknown>>>();

/** Popup del paradero con DOM + textContent (sin innerHTML: los textos vienen de una fuente externa). */
function stopPopupNode(p: Record<string, unknown>, fallbackStatus: string): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = "font-size:13px;line-height:1.4;max-width:230px";
  const line = (text: string, css = "") => { const d = document.createElement("div"); d.textContent = text; d.style.cssText = css; el.appendChild(d); };
  let codes: string[] = [];
  try { const rc = typeof p.route_codes === "string" ? JSON.parse(p.route_codes) : p.route_codes; if (Array.isArray(rc)) codes = rc.map(String); } catch { /* sin recorridos */ }
  line(`${p.code ?? "?"} · ${p.name ?? ""}`, "font-weight:600");
  if (codes.length) line(`Recorridos (${codes.length}): ${codes.join(", ")}`);
  if (typeof p.distance_m === "number") line(`a ${p.distance_m} m del centro de búsqueda de paraderos (ver ficha)`, "color:var(--ink-muted)");
  line(`${p.status ?? fallbackStatus} · Fuente: Red Movilidad · no es aforo`, "color:var(--ink-muted);font-style:italic");
  return el;
}

/** Ficha del tramo o cruce bajo el cursor (DOM + textContent; cifras del modelo, supuesto). */
function featureTipNode(layer: "links" | "nodes", p: Record<string, unknown>): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = "font-size:13px;line-height:1.45;max-width:250px;font-variant-numeric:tabular-nums";
  const line = (text: string, css = "") => { const d = document.createElement("div"); d.textContent = text; d.style.cssText = css; el.appendChild(d); };
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : Number(x) || 0);
  if (layer === "nodes") {
    line(String(p.name ?? "Cruce"), "font-weight:600");
    line("Cruce semaforizado modelado", "color:var(--ink-muted)");
    return el;
  }
  const q = num(p.qSample ?? p.q), cap = num(p.cap), e = num(p.e);
  const ratio = cap > 0 ? q / cap : num(p.ratio);
  const instant = p.instant === true || p.instant === "true";
  const horizon = p.horizon === true || p.horizon === "true";
  const bidir = p.bidirectional === true || p.bidirectional === "true";
  const dir = typeof p.dirLabel === "string" && p.dirLabel ? ` · ${p.dirLabel}` : "";
  const lanes = num(p.lanes);
  const laneTxt = lanes > 0 ? ` · ${lanes} ${lanes === 1 ? "pista" : "pistas"}` : "";
  const nf = (x: number) => x.toLocaleString("es-CL", { maximumFractionDigits: 0 });
  line(`${p.code ? `${p.code} · ` : ""}${p.name ?? p.id ?? "Tramo"}`, "font-weight:600");
  line(`${bidir ? "Doble sentido (esta calzada)" : "Sentido único"}${dir}${laneTxt}`, "color:var(--ink-muted);font-size:12px");
  if (instant) {
    const level = String(p.level);
    const [state, color] = level === "derrame" ? ["Derrame", "var(--negative)"] : level === "medio" ? ["Congestión", "var(--warning)"] : ["Libre", "var(--positive)"];
    line(`Cola en la muestra t=${nf(num(p.sampleT))} s: ${nf(q)} / ${nf(cap)} veh (${Math.round(ratio * 100)} %)`);
    if (e > 0) line(`Cola exterior: ${nf(e)} veh`);
    line(`Estado en t=${nf(num(p.tS))} s: ${state}`, `font-weight:600;color:${color}`);
  } else {
    line(`Cola máxima del horizonte: ${nf(q)} / ${nf(cap)} veh (${Math.round(ratio * 100)} %)`);
    line("Sin línea de tiempo: no hay estado en un instante.", "color:var(--ink-muted)");
  }
  if (horizon) {
    line("Alerta en el horizonte (máximos de la corrida)", "font-weight:600;margin-top:4px");
    line(String(p.horizonText ?? ""), "color:var(--ink-muted);font-size:12px");
  }
  line(`${SIMULATION_STATUS} (salida del modelo)`, "color:var(--ink-muted);font-style:italic");
  return el;
}

/** Color por ESTADO del instante (contrato linkState): libre / medio / derrame. Sin estado ("n/d", sin timeline) ⇒ neutro, nunca rojo. */
const ramp = (pal: FlowPalette): ExpressionSpecification =>
  ["match", ["get", "level"], "libre", pal.ok, "medio", pal.warn, "derrame", pal.bad, pal.neutral];

const LINKS_2D_WIDTH: ExpressionSpecification = [
  "case",
  ["get", "bidirectional"],
  ["+", 2.4, ["*", 4.2, ["get", "ratio"]]],
  ["+", 3.4, ["*", 6.5, ["get", "ratio"]]],
];

/** Genera un icono 2× DPR en canvas sin depender de sprites remotos (funciona también offline). */
function makeIcon(size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void): { width: number; height: number; data: Uint8ClampedArray } {
  const c = document.createElement("canvas");
  c.width = size; c.height = size;
  const ctx = c.getContext("2d");
  if (ctx) draw(ctx, size);
  return { width: size, height: size, data: ctx ? ctx.getImageData(0, 0, size, size).data : new Uint8ClampedArray(size * size * 4) };
}

function ensureMapImages(map: MlMap, pal: FlowPalette) {
  const add = (id: string, size: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void) => {
    if (map.hasImage(id)) return;
    map.addImage(id, makeIcon(size, draw), { pixelRatio: 2 });
  };
  // Chevrón de sentido sobre la línea (apunta hacia +X = dirección del tramo).
  add("dir-chevron", 28, (ctx, s) => {
    const m = s / 2;
    ctx.translate(m, m);
    ctx.beginPath();
    ctx.moveTo(-4, -6.5); ctx.lineTo(5.5, 0); ctx.lineTo(-4, 6.5);
    ctx.lineTo(-1.2, 0); ctx.closePath();
    ctx.fillStyle = MAP.travertine;
    ctx.strokeStyle = MAP.basalt;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.globalAlpha = 0.88; // contorno casi opaco sobre el relleno
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fill();
  });
  // Partícula direccional de flujo (apunta hacia -Y = 0° Norte para icon-rotate: bearing).
  const drawDart = (fill: string) => (ctx: CanvasRenderingContext2D, s: number) => {
    const m = s / 2;
    ctx.translate(m, m);
    ctx.beginPath();
    ctx.moveTo(0, -7.5); ctx.lineTo(5.5, 5.5); ctx.lineTo(0, 2.5); ctx.lineTo(-5.5, 5.5); ctx.closePath();
    ctx.strokeStyle = pal.halo;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  add("flow-arrow", 24, drawDart(pal.ink));
  add("flow-arrow-alert", 24, drawDart(pal.bad));
  // Cruce semaforizado: disco grafito D5 con anillo travertino y 3 micro-luces semánticas.
  add("signal-node", 28, (ctx, s) => {
    const m = s / 2;
    ctx.beginPath();
    ctx.arc(m, m, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = SIGNAL_FILL;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = SIGNAL_STROKE;
    ctx.stroke();
    const lights: [number, string][] = [[m - 4, pal.bad], [m, pal.warn], [m + 4, pal.ok]];
    for (const [y, color] of lights) {
      ctx.beginPath();
      ctx.arc(m, y, 1.55, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  });
}

function ensureLayers(map: MlMap, offline: boolean) {
  const t = offline ? THEME.paper : THEME.positron;
  const pal = flowPalette();
  ensureMapImages(map, pal);
  for (const s of SRC) if (!map.getSource(s)) map.addSource(s, s === "links" ? { type: "geojson", data: EMPTY, promoteId: "id" } : { type: "geojson", data: EMPTY });
  for (const s of Object.values(CTX_SRC)) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  if (map.getLayer("links")) return;
  // Contexto primero: queda debajo de colas y alertas.
  // Cobertura peatonal estimada (400 m) alrededor de paraderos Red Movilidad publicados.
  map.addLayer({ id: "ctx-red-coverage-fill", type: "fill", source: CTX_SRC.redCoverage, layout: { visibility: "none" },
    paint: { "fill-color": t.redCov, "fill-opacity": t.redCovFill } });
  map.addLayer({ id: "ctx-red-coverage-line", type: "line", source: CTX_SRC.redCoverage, layout: { visibility: "none" },
    paint: {
      "line-color": ["case", ["==", ["get", "is_pc207"], true], t.redCovPc207, t.redCov],
      "line-width": ["case", ["==", ["get", "is_pc207"], true], 1.75, 1.15],
      "line-dasharray": [3, 2],
      "line-opacity": 0.68,
    } });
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
    paint: { "line-color": ["coalesce", ["get", "color"], MAP.busDefault], "line-width": 3, "line-dasharray": [2, 1.5], "line-opacity": 0.95 } });
  // Calzada asfáltica 1:1 en vista 2.5D (visible solo con view3d activo, debajo de links-casing).
  map.addLayer({
    id: "city-road-asphalt",
    type: "line",
    source: "links",
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": ASTRA_PALETTE.asphalt,
      "line-opacity": 0.20,
      "line-width": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        13, ["+", 0.6, ["*", 0.225, ["coalesce", ["get", "lanes"], 2]]],
        16, ["+", 1.0, ["*", 1.80, ["coalesce", ["get", "lanes"], 2]]],
        19, ["+", 8.0, ["*", 14.4, ["coalesce", ["get", "lanes"], 2]]],
        21, ["+", 32.0, ["*", 57.6, ["coalesce", ["get", "lanes"], 2]]],
      ],
    },
  });
  map.addLayer({
    id: "city-road-edges",
    type: "line",
    source: "links",
    layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
    paint: {
      "line-color": ramp(pal),
      "line-width": 1.6,
      "line-opacity": 0.78,
      "line-gap-width": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        13, ["*", 0.225, ["coalesce", ["get", "lanes"], 2]],
        16, ["*", 1.80, ["coalesce", ["get", "lanes"], 2]],
        19, ["*", 14.4, ["coalesce", ["get", "lanes"], 2]],
        21, ["*", 57.6, ["coalesce", ["get", "lanes"], 2]],
      ],
    },
  });
  // Casing bajo los tramos: adapta el ancho en calzadas bidireccionales para que no se solapen.
  map.addLayer({ id: "links-casing", type: "line", source: "links", layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-width": ["case", ["get", "bidirectional"], ["+", 4.5, ["*", 4.5, ["get", "ratio"]]], ["+", 6, ["*", 7, ["get", "ratio"]]]],
      "line-color": t.casing, "line-opacity": 0.85,
    } });
  // Selección coordinada: doble contorno sólido (oscuro + claro) más ancho que el realce de hover y que el punteado de horizonte.
  map.addLayer({ id: "links-select-outer", type: "line", source: "links", filter: NO_SELECTION, layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": pal.ink, "line-width": 26, "line-opacity": 0.95 } });
  map.addLayer({ id: "links-select-inner", type: "line", source: "links", filter: NO_SELECTION, layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": CASING_HIGHLIGHT, "line-width": 20, "line-opacity": 1 } });
  // Alerta de horizonte (máximos de la corrida): contorno punteado neutro. Nunca usa el rojo/halo del derrame instantáneo.
  map.addLayer({ id: "links-horizon", type: "line", source: "links", filter: ["==", ["get", "horizon"], true],
    layout: { "line-cap": "butt", "line-join": "round" },
    paint: { "line-color": pal.ink, "line-width": 13, "line-opacity": 0.9, "line-dasharray": [1.2, 1.4] } });
  // Derrame del instante (spillback_links de la muestra). Forma (halo ancho) + color; el pulso es solo un refuerzo opcional.
  map.addLayer({ id: "links-alert", type: "line", source: "links", filter: ["==", ["get", "spill"], true],
    paint: { "line-color": pal.bad, "line-width": 16, "line-opacity": 0.55, "line-blur": 2 } });
  map.addLayer({ id: "links", type: "line", source: "links", layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-width": LINKS_2D_WIDTH,
      "line-color": ramp(pal),
    } });
  // Fila real: desde la línea de detención (fin del tramo) hacia atrás, largo = ocupación × largo del tramo.
  map.addLayer({ id: "links-queue", type: "line", source: "queues", layout: { "line-cap": "butt", "line-join": "round" },
    paint: {
      "line-width": ["case", ["get", "bidirectional"], ["+", 4.5, ["*", 4.8, ["get", "ratio"]]], ["+", 6, ["*", 8, ["get", "ratio"]]]],
      "line-color": ramp(pal), "line-opacity": 0.95,
    } });
  // Flechas permanentes de sentido de circulación sobre cada calzada.
  map.addLayer({ id: "links-arrows", type: "symbol", source: "links",
    layout: {
      "symbol-placement": "line", "symbol-spacing": 52, "icon-image": "dir-chevron",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.42, 16, 0.62, 18, 0.78],
      "icon-rotation-alignment": "map", "icon-pitch-alignment": "map",
      "icon-allow-overlap": false, "icon-ignore-placement": false,
    },
    paint: { "icon-opacity": 0.9 } });
  // Flujo: marcadores direccionales orientados según el sentido real del tramo; rojo si hay derrame.
  map.addLayer({ id: "particles", type: "symbol", source: "particles",
    layout: {
      "icon-image": ["case", ["==", ["get", "spill"], 1], "flow-arrow-alert", "flow-arrow"],
      "icon-rotate": ["get", "bearing"],
      "icon-rotation-alignment": "map", "icon-pitch-alignment": "map",
      "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.48, 16, 0.72],
    } });
  map.addLayer({ id: "nodes", type: "symbol", source: "nodes",
    layout: {
      "icon-image": "signal-node",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.58, 16, 0.82],
      "icon-allow-overlap": true, "icon-ignore-placement": true,
    } });
  // Paraderos encima de todo: PC207 destacado en naranjo, cercanos en azul (círculos: no dependen de glifos del estilo).
  map.addLayer({ id: "ctx-stops-circle", type: "circle", source: CTX_SRC.stops, layout: { visibility: "none" },
    paint: {
      "circle-radius": ["case", ["==", ["get", "is_pc207"], true], 9, 5],
      "circle-color": ["case", ["==", ["get", "is_pc207"], true], MAP.pc207, MAP.stop],
      "circle-stroke-color": ["case", ["==", ["get", "is_pc207"], true], MAP.basalt, MAP.travertine],
      "circle-stroke-width": ["case", ["==", ["get", "is_pc207"], true], 2.5, 1.5],
    } });
  map.addLayer({ id: "ext", type: "circle", source: "ext",
    paint: { "circle-radius": ["min", 26, ["+", 6, ["/", ["get", "e"], 12]]], "circle-color": trafficPalette().external, "circle-opacity": 0.55,
      "circle-stroke-color": MAP.basalt, "circle-stroke-width": 1.5 } });
}

const NO_SELECTION: ExpressionSpecification = ["==", ["get", "id"], "\u0000none"];
function applySelection(map: MlMap, id: string | null) {
  const f: ExpressionSpecification = id ? ["==", ["get", "id"], id] : NO_SELECTION;
  for (const l of ["links-select-outer", "links-select-inner"]) if (map.getLayer(l)) map.setFilter(l, f);
}

/** Rótulo DOM del tramo seleccionado, anclado a la mitad de su geometría (forma + texto: no depende del color). */
function selectionMarker(map: MlMap, network: Network, id: string, label: string): Marker | null {
  const link = network.links.find((l) => l.id === id);
  const c = link?.coordinates;
  if (!c || c.length === 0) return null;
  const mid = c[Math.floor((c.length - 1) / 2)];
  const el = document.createElement("div");
  el.className = "link-select-label";
  el.textContent = label;
  return new Marker({ element: el, anchor: "bottom", offset: [0, -14] }).setLngLat([mid.lon, mid.lat]).addTo(map);
}

/** Alterna los overlays viales entre tinta translúcida 3D (bordes + línea central fina) y modo plano 2D. */
function applyRoadOverlayMode(map: MlMap, is3d: boolean) {
  const vis3d = is3d ? "visible" : "none";
  if (map.getLayer("city-road-asphalt")) map.setLayoutProperty("city-road-asphalt", "visibility", vis3d);
  if (map.getLayer("city-road-edges")) map.setLayoutProperty("city-road-edges", "visibility", vis3d);
  if (map.getLayer("links-casing")) map.setPaintProperty("links-casing", "line-opacity", is3d ? 0 : 0.85);
  if (map.getLayer("links")) {
    map.setPaintProperty("links", "line-width", is3d ? 1.8 : LINKS_2D_WIDTH);
    map.setPaintProperty("links", "line-opacity", is3d ? 0.72 : 1);
  }
  if (map.getLayer("links-queue")) map.setPaintProperty("links-queue", "line-opacity", is3d ? 0.26 : 0.95);
}

/** Tramo gemelo: el tramo bajo el cursor se lee a plena tinta y el resto baja a 30 %. */
function applyHighlight(map: MlMap, id: string | null, is3d = false) {
  if (!map.getLayer("links")) return;
  map.setPaintProperty("links", "line-opacity", id ? ["case", ["==", ["get", "id"], id], 1, 0.3] : is3d ? 0.72 : 1);
  if (map.getLayer("links-queue")) map.setPaintProperty("links-queue", "line-opacity", id ? ["case", ["==", ["get", "id"], id], 0.98, 0.28] : is3d ? 0.26 : 0.95);
  if (map.getLayer("links-arrows")) map.setPaintProperty("links-arrows", "icon-opacity", id ? ["case", ["==", ["get", "id"], id], 1, 0.35] : 0.9);
  map.setPaintProperty("links-casing", "line-width", id
    ? ["case", ["==", ["get", "id"], id],
        ["case", ["get", "bidirectional"], ["+", 8, ["*", 4.5, ["get", "ratio"]]], ["+", 10, ["*", 7, ["get", "ratio"]]]],
        ["case", ["get", "bidirectional"], ["+", 4.5, ["*", 4.5, ["get", "ratio"]]], ["+", 6, ["*", 7, ["get", "ratio"]]]]]
    : ["case", ["get", "bidirectional"], ["+", 4.5, ["*", 4.5, ["get", "ratio"]]], ["+", 6, ["*", 7, ["get", "ratio"]]]]);
  map.setPaintProperty("links-casing", "line-color", id ? ["case", ["==", ["get", "id"], id], CASING_HIGHLIGHT, CASING_BASE] : CASING_BASE);
}

export function ScenarioMap(props: Props) {
  const { network, frame, title, side, highlightId, buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, redCoverageGeoJson, contextVisible } = props;
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const hiRef = useRef(highlightId);
  hiRef.current = highlightId;
  const ctx: Record<ContextLayerKey, ContextGeoJson> = {
    buildings: buildingsGeoJson, censo: censoGeoJson, bus: busRoutesGeoJson, ways: waysGeoJson, stops: stopsGeoJson, redCoverage: redCoverageGeoJson,
  };
  const ctxRef = useRef({ data: ctx, visible: contextVisible ?? {} });
  ctxRef.current = { data: ctx, visible: contextVisible ?? {} };
  const cb = useRef({ onReady: props.onReady, onUserMove: props.onUserMove, onHoverLink: props.onHoverLink, onSelectLink: props.onSelectLink });
  cb.current = { onReady: props.onReady, onUserMove: props.onUserMove, onHoverLink: props.onHoverLink, onSelectLink: props.onSelectLink };
  const reduced = usePrefersReducedMotion();
  const cityRef = useRef<CityController | null>(null);
  const view3dRef = useRef(!!props.view3d);
  view3dRef.current = !!props.view3d;

  const push = (map: MlMap) => {
    if (!map.getSource("links")) return;
    const last = lastPushed.get(map) ?? {};
    lastPushed.set(map, last);
    for (const k of SRC) {
      const fc = frameRef.current[k];
      if (last[k] === fc) continue;
      last[k] = fc;
      (map.getSource(k) as GeoJSONSource | undefined)?.setData(fc);
    }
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
    const city = new CityController(map, { lon: network.center.lon, lat: network.center.lat });
    cityRef.current = city;
    // Fallback offline solo si el estilo remoto NO llegó a cargar: un 404 de tile/glyph posterior no borra el mapa base.
    let fellBack = false, styleReady = false;
    const fallback = () => { if (fellBack || styleReady) return; fellBack = true; map.setStyle(LOCAL_STYLE); };
    const timer = window.setTimeout(fallback, 4000);
    map.on("error", fallback);
    map.on("style.load", () => {
      styleReady = true; lastPushed.delete(map); ensureLayers(map, fellBack); push(map); pushContext(map); applyHighlight(map, hiRef.current, view3dRef.current); applySelection(map, selRef.current);
      if (map.getLayer("particles")) map.setLayoutProperty("particles", "visibility", view3dRef.current ? "none" : "visible");
      applyRoadOverlayMode(map, view3dRef.current);
      cityRef.current?.onStyle();
    });
    map.on("click", "ctx-stops-circle", (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== "Point") return;
      new Popup({ closeButton: true, maxWidth: "250px" })
        .setLngLat(f.geometry.coordinates as [number, number])
        .setDOMContent(stopPopupNode(f.properties ?? {}, "publicado"))
        .addTo(map);
    });
    // Ficha de tramos y cruces: hover (mousemove) y clic/toque. Un solo popup por mapa, sin innerHTML.
    const tip = new Popup({ closeButton: false, closeOnClick: false, maxWidth: "270px", offset: 10 });
    // Dueño del popup: salir de un cruce hacia un tramo no debe cerrar la ficha que el tramo acaba de abrir.
    let owner: "links" | "nodes" | null = null;
    let hovered: string | null = null;
    const setHovered = (id: string | null) => { if (id !== hovered) { hovered = id; cb.current.onHoverLink?.(id); } };
    for (const layer of ["links", "nodes"] as const) {
      const show = (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        if (!f) return;
        owner = layer;
        map.getCanvas().style.cursor = "pointer";
        if (layer === "links") setHovered(String(f.properties?.id ?? ""));
        if (layer === "links" && e.type === "click") cb.current.onSelectLink?.(String(f.properties?.id ?? ""));
        tip.setLngLat(e.lngLat).setDOMContent(featureTipNode(layer, f.properties ?? {})).addTo(map);
      };
      map.on("mousemove", layer, show);
      map.on("click", layer, show);
      map.on("mouseleave", layer, () => {
        if (layer === "links") setHovered(null);
        if (owner !== layer) return;
        owner = null; map.getCanvas().style.cursor = ""; tip.remove();
      });
    }
    map.on("mouseenter", "ctx-stops-circle", () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "ctx-stops-circle", () => { map.getCanvas().style.cursor = ""; });
    map.on("move", (e: { originalEvent?: unknown }) => { if (e.originalEvent) cb.current.onUserMove?.(map); });
    // El contenedor cambia de tamaño al alternar lado-a-lado ↔ alternar (o al pasar de display:none a visible):
    // sin resize() MapLibre queda con canvas 0×0 o estirado. Debounce de 240 ms evita limpiar WebGL en cada rAF durante el barrido de 200 ms del panel lateral.
    let lastW = el.clientWidth, lastH = el.clientHeight, resizeTimer = 0;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === 0 || el.clientHeight === 0) return;
      if (lastW === 0 || lastH === 0) {
        window.clearTimeout(resizeTimer);
        lastW = el.clientWidth;
        lastH = el.clientHeight;
        map.resize();
        map.triggerRepaint();
        return;
      }
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (el.clientWidth > 0 && el.clientHeight > 0) {
          lastW = el.clientWidth;
          lastH = el.clientHeight;
          map.resize();
          map.triggerRepaint();
        }
      }, 240);
    });
    ro.observe(el);
    cb.current.onReady?.(map);
    return () => {
      ro.disconnect(); window.clearTimeout(resizeTimer);
      window.clearTimeout(timer); city.dispose(); cityRef.current = null; map.remove(); mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.id]);

  // Un solo setData por cuadro de animación: varios cambios de `frame` entre dos rAF se funden en el último.
  useEffect(() => {
    const raf = requestAnimationFrame(() => { if (mapRef.current) push(mapRef.current); });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);
  // Pulso del halo de derrame: solo con movimiento permitido y si hay al menos un tramo con derrame activo.
  // La información del derrame no depende del pulso: halo ancho + color + ficha textual.
  const hasSpill = useMemo(() => frame.links.features.some((f) => f.properties?.spill === true), [frame.links]);
  useEffect(() => {
    const setOpacity = (v: number) => { const m = mapRef.current; if (m?.getLayer("links-alert")) m.setPaintProperty("links-alert", "line-opacity", v); };
    setOpacity(0.55);
    if (reduced || !hasSpill) return;
    const blink = window.setInterval(() => setOpacity(Math.floor(Date.now() / 500) % 2 === 0 ? 0.7 : 0.15), 500);
    return () => { window.clearInterval(blink); setOpacity(0.55); };
  }, [reduced, hasSpill]);
  useEffect(() => { if (mapRef.current) applyHighlight(mapRef.current, highlightId, view3dRef.current); }, [highlightId]);
  const selRef = useRef(props.selectedId ?? null);
  selRef.current = props.selectedId ?? null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    applySelection(map, props.selectedId ?? null);
    const m = props.selectedId ? selectionMarker(map, network, props.selectedId, props.selectedLabel ?? "") : null;
    // Si el tramo seleccionado queda fuera del encuadre (p. ej. elegido desde la tabla), se encuadra (en ambos mapas, mismo resultado).
    const coords = props.selectedId ? network.links.find((l) => l.id === props.selectedId)?.coordinates : undefined;
    const c = map.getContainer();
    if (coords && coords.length > 0 && c.clientWidth > 0 && c.clientHeight > 0) {
      const bounds = coords.reduce((b, p) => b.extend([p.lon, p.lat]), new LngLatBounds([coords[0].lon, coords[0].lat], [coords[0].lon, coords[0].lat]));
      const view = map.getBounds();
      if (![bounds.getSouthWest(), bounds.getNorthEast(), bounds.getCenter()].every((pt) => view.contains(pt))) {
        map.fitBounds(bounds, { padding: 70, maxZoom: map.getZoom(), duration: reduced ? 0 : 450 });
      }
    }
    return () => { m?.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.selectedId, props.selectedLabel, network]);
  // Vista 2.5D: inclina (sin animar con movimiento reducido), enciende la capa y oculta las flechas 2D de partículas.
  const view3d = !!props.view3d;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    cityRef.current?.setEnabled(view3d);
    if (map.getLayer("particles")) map.setLayoutProperty("particles", "visibility", view3d ? "none" : "visible");
    applyRoadOverlayMode(map, view3d);
    if (hiRef.current) applyHighlight(map, hiRef.current, view3d);
    const pitch = view3d ? CITY_PITCH : 0;
    if (Math.abs(map.getPitch() - pitch) < 0.5) return;
    if (reduced) map.jumpTo({ pitch }); else map.easeTo({ pitch, duration: 600 });
  }, [view3d, reduced]);
  useEffect(() => { cityRef.current?.setMotion(!reduced); }, [reduced]);
  useEffect(() => { if (props.city) cityRef.current?.setScene(props.city); }, [props.city, view3d]);
  useEffect(() => { cityRef.current?.setStops(stopsGeoJson); }, [stopsGeoJson, view3d]);
  useEffect(() => { cityRef.current?.setFrame(frame); }, [frame, view3d]);
  useEffect(() => { if (mapRef.current) pushContext(mapRef.current); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [buildingsGeoJson, censoGeoJson, busRoutesGeoJson, waysGeoJson, stopsGeoJson, redCoverageGeoJson,
      contextVisible?.buildings, contextVisible?.censo, contextVisible?.bus, contextVisible?.ways, contextVisible?.stops, contextVisible?.redCoverage]);

  return (
    <figure className="flex h-full min-w-0 flex-col" aria-label={`Mapa ${title}`}>
      <figcaption className="flex items-center justify-between gap-2 pb-0.5">
        <span className="label flex items-center gap-1.5 text-body font-semibold text-ink">
          <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${side === "left" ? "bg-ink-subtle" : "bg-accent"}`} />
          {title}
        </span>
      </figcaption>
      <div className="relative min-h-0 flex-1 overflow-hidden border border-ink/70 bg-surface-sunken">
        {/* Inline a propósito: maplibre-gl.css (sin @layer) fija `.maplibregl-map{position:relative}` y vence a las
            utilidades de Tailwind 4 (en @layer) → `absolute inset-0` quedaba anulado y el mapa medía 0 px de alto. */}
        <div ref={box} style={{ position: "absolute", inset: 0, backgroundColor: view3d ? ASTRA_PALETTE.fog : "var(--surface-sunken)" }} />
        {view3d && (
          <p className="pointer-events-none absolute bottom-1 left-1 z-10 rounded-control bg-surface/85 px-1.5 py-0.5 text-micro text-ink-muted">
            © colaboradores de OpenStreetMap (ODbL)
          </p>
        )}
      </div>
    </figure>
  );
}
