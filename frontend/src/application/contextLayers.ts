/** Capas geoespaciales contextuales de Pass 1 (GET /api/cases/{id}/layers/{name}, handoff §3.8). Puro: sin red ni DOM. */
import type { FeatureCollection } from "geojson";
import type { CaseLayerInfo, LayerMetadata } from "../domain/types";

export type ContextLayerKey = "buildings" | "censo" | "bus" | "ways";
export interface ContextLayer { name: string; fc: FeatureCollection; meta: LayerMetadata }
export type ContextLayerState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "error"; message: string }
  | { status: "ready"; layer: ContextLayer };
export type ContextLayers = Record<ContextLayerKey, ContextLayerState>;

export const CONTEXT_LAYER_KEYS: ContextLayerKey[] = ["buildings", "censo", "bus", "ways"];
export const CONTEXT_LAYER_LABEL: Record<ContextLayerKey, string> = {
  buildings: "Edificios OSM", censo: "Censo 2024 (manzanas)", bus: "Recorridos Red", ways: "Vías OSM",
};
/** Candidatos por orden de preferencia; se usa el primero que el caso declare `available`. */
export const LAYER_SOURCES: Record<ContextLayerKey, string[]> = {
  buildings: ["osm_costanera_buildings"],
  censo: ["censo_2024_costanera"],
  bus: ["croma_red_geometries"],
  ways: ["osm_costanera_ways", "osm_el_cortijo_ways"],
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
  return { name, fc, meta };
}

export const readyLayer = (s: ContextLayerState | undefined): ContextLayer | null => (s?.status === "ready" ? s.layer : null);
