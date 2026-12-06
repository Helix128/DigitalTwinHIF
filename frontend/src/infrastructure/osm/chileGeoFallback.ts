import { LEVEL_HEIGHT_M, type Bbox, type OsmFeature } from "../../domain/osm";
import {
  approxDistanceMeters,
  CENTROID_DEDUP_METERS,
  collectBuildingCentroids,
  DEFAULT_VECTOR_BUILDING_HEIGHT_M,
  ringCentroid,
} from "./vectorTileFallback";

export const CHILE_GEO_TIMEOUT_MS = 4000;

export interface ChileGeoEndpoint {
  id: string;
  label: string;
  url: string;
  kind: "arcgis" | "geojson";
}

/**
 * Default public Chilean open-data GIS endpoints (ArcGIS REST / GeoJSON).
 * Configurable via VITE_CHILE_GEO_ENDPOINTS (comma-separated or JSON) or options.
 * All requests run with a strict 4s timeout and fail gracefully if unreachable or CORS-blocked.
 */
export const DEFAULT_CHILE_GEO_ENDPOINTS: readonly ChileGeoEndpoint[] = [
  {
    id: "ide_minvu_edificaciones",
    label: "IDE Chile / MINVU Edificaciones",
    url: "https://geo.minvu.cl/arcgis/rest/services/Cartografia_Base/Edificaciones/MapServer/0/query",
    kind: "arcgis",
  },
  {
    id: "mop_red_vial",
    label: "MOP Vialidad Red Vial",
    url: "https://rest-sit.mop.gob.cl/arcgis/rest/services/Vialidad/Red_Vial_Nacional/MapServer/0/query",
    kind: "arcgis",
  },
];

export type ChileBuildingFeature = Extract<OsmFeature, { k: "b" }> & {
  height_source: "published" | "assumed";
  provenance: "publicado" | "supuesto";
  source: "chile_open_data";
  sourceLabel: string;
};

export interface ChileRoadFeature {
  id: string;
  name?: string;
  roadClass?: string;
  coordinates: [number, number][];
  provenance: "publicado";
  sourceLabel: string;
}

export interface ChileGeoFallbackResult {
  buildings: ChileBuildingFeature[];
  roads: ChileRoadFeature[];
  activeSources: string[];
  errors: string[];
}

export interface ChileGeoFallbackOptions {
  endpoints?: readonly ChileGeoEndpoint[];
  timeoutMs?: number;
  dedupMeters?: number;
  defaultHeightM?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}

function bboxIntersects(a: Bbox, b: Bbox): boolean {
  return a.west <= b.east && a.east >= b.west && a.south <= b.north && a.north >= b.south;
}

const CHILE_CONTINENTAL: Bbox = { south: -56.5, west: -76.5, north: -17.4, east: -66.0 };
const CHILE_INSULAR: Bbox = { south: -34.2, west: -110.0, north: -26.8, east: -78.5 };

export function isChileBbox(bbox: Bbox | null | undefined): boolean {
  if (!bbox) return false;
  return bboxIntersects(bbox, CHILE_CONTINENTAL) || bboxIntersects(bbox, CHILE_INSULAR);
}

export function resolveChileEndpoints(explicit?: readonly ChileGeoEndpoint[]): readonly ChileGeoEndpoint[] {
  if (explicit) return explicit;
  const raw = typeof import.meta !== "undefined" ? (import.meta.env?.VITE_CHILE_GEO_ENDPOINTS as string | undefined) : undefined;
  if (!raw || !raw.trim()) return DEFAULT_CHILE_GEO_ENDPOINTS;
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown[];
      const valid = parsed
        .filter((x): x is Partial<ChileGeoEndpoint> & { url: string } => Boolean(x && typeof x === "object" && typeof (x as { url?: unknown }).url === "string"))
        .map((x, idx) => ({
          id: x.id || `chile_custom_${idx}`,
          label: x.label || "Datos abiertos Chile",
          url: x.url,
          kind: x.kind === "geojson" ? ("geojson" as const) : ("arcgis" as const),
        }));
      if (valid.length > 0) return valid;
    } catch {
      /* fallback to comma-separated */
    }
  }
  return trimmed
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean)
    .map((url, idx) => ({
      id: `chile_env_${idx}`,
      label: "Datos abiertos Chile",
      url,
      kind: url.includes("/arcgis/rest/") || url.endsWith("/query") ? ("arcgis" as const) : ("geojson" as const),
    }));
}

export function buildChileEndpointUrl(ep: ChileGeoEndpoint, bbox: Bbox): string {
  const bboxStr = `${bbox.west.toFixed(6)},${bbox.south.toFixed(6)},${bbox.east.toFixed(6)},${bbox.north.toFixed(6)}`;
  if (ep.url.includes("{bbox}")) {
    return ep.url.replaceAll("{bbox}", encodeURIComponent(bboxStr));
  }
  if (ep.kind === "geojson") {
    const sep = ep.url.includes("?") ? "&" : "?";
    return `${ep.url}${sep}bbox=${encodeURIComponent(bboxStr)}`;
  }
  const base = ep.url.endsWith("/query") ? ep.url : `${ep.url.replace(/\/+$/, "")}/query`;
  const params = new URLSearchParams({
    where: "1=1",
    geometry: bboxStr,
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "*",
    returnGeometry: "true",
    outSR: "4326",
    f: "geojson",
  });
  return `${base}?${params.toString()}`;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function parseNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m|mt|mts|metros?)?\s*$/i.exec(v);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function resolveChileHeight(
  props: Record<string, unknown> | null | undefined,
  defaultHeightM: number,
): { h: number; hs: "height" | "levels" | "assumed"; height_source: "published" | "assumed"; provenance: "publicado" | "supuesto" } {
  const p = props ?? {};
  const direct = parseNumber(p.height ?? p.altura ?? p.alt_m ?? p.render_height ?? p["building:height"]);
  if (direct !== null) {
    return { h: Math.min(500, Math.max(2, direct)), hs: "height", height_source: "published", provenance: "publicado" };
  }
  const levels = parseNumber(p["building:levels"] ?? p.levels ?? p.pisos ?? p.n_pisos ?? p.num_pisos);
  if (levels !== null) {
    return { h: Math.min(500, Math.max(2, levels * LEVEL_HEIGHT_M)), hs: "levels", height_source: "published", provenance: "publicado" };
  }
  return { h: defaultHeightM, hs: "assumed", height_source: "assumed", provenance: "supuesto" };
}

function toFlatRing(coords: unknown): number[] | null {
  if (!Array.isArray(coords) || coords.length < 3) return null;
  const r: number[] = [];
  for (const pt of coords) {
    if (!Array.isArray(pt) || pt.length < 2) return null;
    const lon = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    r.push(round6(lon), round6(lat));
  }
  if (r.length < 6) return null;
  if (r[0] !== r[r.length - 2] || r[1] !== r[r.length - 1]) r.push(r[0], r[1]);
  return r.length >= 8 ? r : null;
}

function isDup(lon: number, lat: number, centroids: readonly [number, number][], dedupMeters: number): boolean {
  for (const [x, y] of centroids) {
    if (approxDistanceMeters(lon, lat, x, y) <= dedupMeters) return true;
  }
  return false;
}

function parsePayload(
  payload: unknown,
  ep: ChileGeoEndpoint,
  centroids: [number, number][],
  dedupMeters: number,
  defaultHeightM: number,
): { buildings: ChileBuildingFeature[]; roads: ChileRoadFeature[] } {
  const buildings: ChileBuildingFeature[] = [];
  const roads: ChileRoadFeature[] = [];
  if (!payload || typeof payload !== "object") return { buildings, roads };
  const rawFeatures = (payload as { features?: unknown }).features;
  if (!Array.isArray(rawFeatures)) return { buildings, roads };

  rawFeatures.forEach((raw, idx) => {
    if (!raw || typeof raw !== "object") return;
    const feat = raw as {
      id?: string | number;
      geometry?: { type?: string; coordinates?: unknown; rings?: unknown; paths?: unknown } | null;
      properties?: Record<string, unknown> | null;
      attributes?: Record<string, unknown> | null;
    };
    const g = feat.geometry;
    if (!g) return;
    const props = feat.properties ?? feat.attributes ?? {};
    const baseId = feat.id ?? props.OBJECTID ?? props.FID ?? props.id ?? idx;

    // GeoJSON Polygons or EsriJSON rings
    const polys: unknown[][][] =
      g.type === "Polygon"
        ? [g.coordinates as unknown[][]]
        : g.type === "MultiPolygon"
          ? (g.coordinates as unknown[][][])
          : Array.isArray(g.rings)
            ? [(g.rings as unknown[][])]
            : [];

    if (polys.length > 0) {
      const hInfo = resolveChileHeight(props, defaultHeightM);
      polys.forEach((polyCoords, pi) => {
        const r = toFlatRing(polyCoords?.[0]);
        if (!r) return;
        const c = ringCentroid(r);
        if (!c || isDup(c[0], c[1], centroids, dedupMeters)) return;
        centroids.push(c);
        buildings.push({
          k: "b",
          id: `cl:${ep.id}:${String(baseId)}:${pi}`,
          r,
          h: hInfo.h,
          hs: hInfo.hs,
          height_source: hInfo.height_source,
          provenance: hInfo.provenance,
          source: "chile_open_data",
          sourceLabel: ep.label,
        });
      });
    }

    // GeoJSON LineStrings or EsriJSON paths
    const lines: unknown[][] =
      g.type === "LineString"
        ? [g.coordinates as unknown[]]
        : g.type === "MultiLineString"
          ? (g.coordinates as unknown[][])
          : Array.isArray(g.paths)
            ? (g.paths as unknown[][])
            : [];

    lines.forEach((line, li) => {
      if (!Array.isArray(line) || line.length < 2) return;
      const coords: [number, number][] = [];
      for (const pt of line) {
        if (!Array.isArray(pt) || pt.length < 2) return;
        const lon = Number(pt[0]);
        const lat = Number(pt[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
        coords.push([round6(lon), round6(lat)]);
      }
      if (coords.length < 2) return;
      roads.push({
        id: `cl:${ep.id}:road:${String(baseId)}:${li}`,
        name: typeof props.nombre === "string" ? props.nombre : typeof props.name === "string" ? props.name : undefined,
        roadClass: typeof props.clase === "string" ? props.clase : typeof props.tipo === "string" ? props.tipo : undefined,
        coordinates: coords,
        provenance: "publicado",
        sourceLabel: ep.label,
      });
    });
  });

  return { buildings, roads };
}

async function fetchWithStrictTimeout(
  url: string,
  timeoutMs: number,
  fetchFn: typeof fetch,
  parentSignal?: AbortSignal,
): Promise<Response> {
  if (parentSignal?.aborted) throw new DOMException("abortado", "AbortError");
  const ac = new AbortController();
  const onParentAbort = () => ac.abort(parentSignal?.reason ?? new DOMException("abortado", "AbortError"));
  parentSignal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => ac.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  try {
    return await fetchFn(url, { signal: ac.signal, headers: { Accept: "application/json, application/geo+json" } });
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
  }
}

/**
 * Queries Chile public open-data ArcGIS REST / GeoJSON endpoints with a strict 4s timeout
 * when a Chilean study area remains sparse after Overpass / vector tile extraction.
 * Fails gracefully on network/timeout/CORS/parse errors.
 */
export async function fetchChileGeoFallback(
  bbox: Bbox,
  existingFeatures: readonly OsmFeature[],
  opts: ChileGeoFallbackOptions = {},
): Promise<ChileGeoFallbackResult> {
  if (!isChileBbox(bbox)) {
    return { buildings: [], roads: [], activeSources: [], errors: [] };
  }

  const endpoints = resolveChileEndpoints(opts.endpoints);
  const timeoutMs = Math.max(100, Math.min(CHILE_GEO_TIMEOUT_MS, opts.timeoutMs ?? CHILE_GEO_TIMEOUT_MS));
  const dedupMeters = opts.dedupMeters ?? CENTROID_DEDUP_METERS;
  const defaultHeightM = opts.defaultHeightM ?? DEFAULT_VECTOR_BUILDING_HEIGHT_M;
  const fetchFn = opts.fetchFn ?? globalThis.fetch;

  if (!fetchFn || endpoints.length === 0) {
    return { buildings: [], roads: [], activeSources: [], errors: [] };
  }

  const centroids = collectBuildingCentroids(existingFeatures);
  const buildings: ChileBuildingFeature[] = [];
  const roads: ChileRoadFeature[] = [];
  const activeSources: string[] = [];
  const errors: string[] = [];

  for (const ep of endpoints) {
    if (opts.signal?.aborted) break;
    try {
      const url = buildChileEndpointUrl(ep, bbox);
      const res = await fetchWithStrictTimeout(url, timeoutMs, fetchFn, opts.signal);
      if (!res.ok) {
        errors.push(`${ep.id}: HTTP ${res.status}`);
        continue;
      }
      const payload = (await res.json()) as unknown;
      const parsed = parsePayload(payload, ep, centroids, dedupMeters, defaultHeightM);
      if (parsed.buildings.length > 0 || parsed.roads.length > 0) {
        buildings.push(...parsed.buildings);
        roads.push(...parsed.roads);
        activeSources.push(ep.label);
      }
    } catch (err) {
      if (opts.signal?.aborted) break;
      errors.push(`${ep.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { buildings, roads, activeSources, errors };
}
