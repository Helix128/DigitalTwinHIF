/** Capas geoespaciales contextuales de Pass 1 (GET /api/cases/{id}/layers/{name}, handoff §3.8). Puro: sin red ni DOM. */
import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { CaseLayerInfo, LayerMetadata } from "../domain/types";

export type ContextLayerKey = "buildings" | "censo" | "bus" | "ways" | "stops" | "redCoverage";
/** Radio peatonal estándar de cobertura alrededor de paraderos Red Movilidad (~5 min a pie, estimado). */
export const RED_COVERAGE_RADIUS_M = 400;
const M_PER_DEG_LAT = 111_320;
const CIRCLE_STEPS = 48;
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

export const CONTEXT_LAYER_KEYS: ContextLayerKey[] = ["buildings", "censo", "bus", "ways", "stops", "redCoverage"];
export const CONTEXT_LAYER_LABEL: Record<ContextLayerKey, string> = {
  buildings: "Edificios OSM",
  censo: "Censo 2024 (manzanas)",
  bus: "Recorridos Red",
  ways: "Vías OSM",
  stops: "Paraderos (Red / OSM)",
  redCoverage: `Cobertura Red (${RED_COVERAGE_RADIUS_M} m)`,
};
/** Candidatos por orden de preferencia; se usa el primero que el caso declare `available`. */
export const LAYER_SOURCES: Record<ContextLayerKey, string[]> = {
  buildings: ["osm_costanera_buildings"],
  censo: ["censo_2024_costanera"],
  bus: ["croma_red_geometries"],
  ways: ["osm_costanera_ways", "osm_el_cortijo_ways", "vias"],
  stops: ["croma_stop_pc207", "paraderos"],
  redCoverage: [],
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
  const baseMeta = (raw.metadata && typeof raw.metadata === "object" ? raw.metadata : {}) as LayerMetadata;
  const attribution = typeof raw.attribution === "string" && raw.attribution.trim() ? raw.attribution.trim() : null;
  const meta: LayerMetadata = attribution && !baseMeta.source_name
    ? { ...baseMeta, source_name: attribution, status: baseMeta.status ?? "publicado" }
    : baseMeta;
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

/** Polígono circular aproximado de `radiusM` metros alrededor de `[lon, lat]` (línea recta, estimado). */
function circleRing(lon: number, lat: number, radiusM: number): [number, number][] {
  const dLat = radiusM / M_PER_DEG_LAT;
  const dLon = radiusM / (M_PER_DEG_LAT * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  const ring: [number, number][] = [];
  for (let i = 0; i <= CIRCLE_STEPS; i++) {
    const theta = (i / CIRCLE_STEPS) * Math.PI * 2;
    ring.push([lon + dLon * Math.cos(theta), lat + dLat * Math.sin(theta)]);
  }
  return ring;
}

/**
 * Construye buffers peatonales estimados (400 m en línea recta, ~5 min a pie) alrededor de los paraderos
 * publicados de Red Movilidad. Nunca inventa aforos ni rutas peatonales reales.
 */
export function buildRedCoverageGeoJson(
  stopsFc: FeatureCollection,
  radiusM: number = RED_COVERAGE_RADIUS_M,
): FeatureCollection<Polygon> {
  const features: Feature<Polygon>[] = [];
  for (const f of stopsFc.features) {
    if (!f.geometry || f.geometry.type !== "Point") continue;
    const [lon, lat] = f.geometry.coordinates;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const routeCodes = Array.isArray(p.route_codes) ? p.route_codes : [];
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [circleRing(lon, lat, radiusM)] },
      properties: {
        code: str(p.code) ?? str(p.stop_id) ?? "?",
        name: str(p.name) ?? "",
        is_pc207: p.is_pc207 === true,
        route_count: routeCodes.length,
        radius_m: radiusM,
        status: "estimado",
        basis_status: str(p.status) ?? "publicado",
      },
    });
  }
  return { type: "FeatureCollection", features };
}

/** Deriva la capa `redCoverage` con metadatos explícitos de procedencia y estado `estimado`. */
export function buildRedCoverageLayer(
  stopsLayer: ContextLayer,
  radiusM: number = RED_COVERAGE_RADIUS_M,
): ContextLayer | null {
  const fc = buildRedCoverageGeoJson(stopsLayer.fc, radiusM);
  if (fc.features.length === 0) return null;
  const baseSource = stopsLayer.meta.source_name ?? "Red Movilidad vía Croma";
  return {
    name: `${stopsLayer.name}_coverage_${radiusM}m`,
    fc,
    meta: {
      ...stopsLayer.meta,
      status: "estimado",
      source_name: `${baseSource} (buffer peatonal ${radiusM} m estimado)`,
      notes: `Cobertura peatonal estimada mediante buffer de ${radiusM} m (~5 min a pie en línea recta) alrededor de paraderos publicados de Red Movilidad. No representa rutas peatonales reales, demanda ni aforo de pasajeros.`,
    },
  };
}
