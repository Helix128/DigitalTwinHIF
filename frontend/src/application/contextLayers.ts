/** Capas geoespaciales contextuales de Pass 1 (GET /api/cases/{id}/layers/{name}, handoff §3.8). Puro: sin red ni DOM. */
import type { FeatureCollection } from "geojson";
import type { CaseLayerInfo, LayerMetadata } from "../domain/types";

export type ContextLayerKey = "buildings" | "censo" | "bus" | "ways" | "stops";
/** Ficha publicada de un paradero Red (croma_stop_pc207.stop_pc207). No es aforo ni demora observada. */
export interface StopCard {
  code: string; name: string; lat: number; lon: number;
  routes: { code: string; longName: string | null }[];
  nearby: { count: number; radiusM: number | null; reference: string | null } | null;
}
export interface ContextLayer { name: string; fc: FeatureCollection; meta: LayerMetadata; stop?: StopCard | null }
export type ContextLayerState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "error"; message: string }
  | { status: "ready"; layer: ContextLayer };
export type ContextLayers = Record<ContextLayerKey, ContextLayerState>;

export const CONTEXT_LAYER_KEYS: ContextLayerKey[] = ["buildings", "censo", "bus", "ways", "stops"];
export const CONTEXT_LAYER_LABEL: Record<ContextLayerKey, string> = {
  buildings: "Edificios OSM", censo: "Censo 2024 (manzanas)", bus: "Recorridos Red", ways: "Vías OSM", stops: "Paraderos Red (PC207)",
};
/** Candidatos por orden de preferencia; se usa el primero que el caso declare `available`. */
export const LAYER_SOURCES: Record<ContextLayerKey, string[]> = {
  buildings: ["osm_costanera_buildings"],
  censo: ["censo_2024_costanera"],
  bus: ["croma_red_geometries"],
  ways: ["osm_costanera_ways", "osm_el_cortijo_ways"],
  stops: ["croma_stop_pc207"],
};

export const allLayers = (s: ContextLayerState["status"]): ContextLayers =>
  Object.fromEntries(CONTEXT_LAYER_KEYS.map((k) => [k, { status: s }])) as ContextLayers;

export function pickLayerName(key: ContextLayerKey, available: CaseLayerInfo[]): string | null {
  const ok = new Set(available.filter((l) => l.available).map((l) => l.name));
  return LAYER_SOURCES[key].find((n) => ok.has(n)) ?? null;
}

const isFC = (x: unknown): x is FeatureCollection =>
  !!x && typeof x === "object" && (x as { type?: unknown }).type === "FeatureCollection" && Array.isArray((x as { features?: unknown }).features);

/** Acepta FeatureCollection directa o `{ metadata, routes, geojson }` (croma_red_geometries). */
export function normalizeLayer(name: string, raw: Record<string, unknown>): ContextLayer {
  const fc = isFC(raw) ? raw : isFC(raw.geojson) ? raw.geojson : null;
  if (!fc) throw new Error(`Capa ${name}: respuesta sin FeatureCollection`);
  const meta = (raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {}) as LayerMetadata;
  return { name, fc, meta, stop: parseStopCard(raw) };
}

const str = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x : null);
const numOr = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Lee `stop_pc207` + `nearby_stops_350m` de croma_stop_pc207; null si la respuesta no trae ficha. */
export function parseStopCard(raw: Record<string, unknown>): StopCard | null {
  const st = raw.stop_pc207 as Record<string, unknown> | undefined;
  if (!st || typeof st !== "object") return null;
  const code = str(st.code) ?? str(st.stop_id);
  const lat = numOr(st.latitude), lon = numOr(st.longitude);
  if (!code || lat === null || lon === null) return null;
  const detailed = Array.isArray(st.routes) ? (st.routes as Record<string, unknown>[]) : [];
  const codes = Array.isArray(st.route_codes) ? (st.route_codes as unknown[]).map(str).filter((c): c is string => !!c) : [];
  const routes = detailed.length
    ? detailed.map((r) => ({ code: str(r.short_name) ?? str(r.route_id) ?? "?", longName: str(r.long_name) }))
    : codes.map((c) => ({ code: c, longName: null }));
  const nb = raw.nearby_stops_350m as Record<string, unknown> | undefined;
  const q = (raw.metadata as Record<string, unknown> | undefined)?.nearby_query as Record<string, unknown> | undefined;
  const count = nb ? numOr(nb.count) ?? (Array.isArray(nb.stops) ? nb.stops.length : null) : null;
  return {
    code, name: str(st.name) ?? code, lat, lon, routes,
    nearby: count === null ? null : { count, radiusM: numOr(nb?.radius_m) ?? numOr(q?.radius_m), reference: str(q?.reference) },
  };
}

export const readyLayer = (s: ContextLayerState | undefined): ContextLayer | null => (s?.status === "ready" ? s.layer : null);
