import { M_LAT, M_LON, type Bbox, type OsmFeature } from "../../domain/osm";
import type { VectorTileQueryFeature, VectorTileQueryLike } from "../../application/osm/ports";

export const SPARSE_BUILDING_THRESHOLD = 8;
export const DEFAULT_VECTOR_BUILDING_HEIGHT_M = 9;
export const CENTROID_DEDUP_METERS = 6;
export const CENTROID_CELL_DEG = 0.00012;

const DEFAULT_VECTOR_SOURCES = ["openmaptiles", "osm", "composite", "basemap", "protomaps"] as const;
const BUILDING_LAYERS = ["building", "building:part"] as const;
const ROAD_LAYERS = ["transportation", "road"] as const;

export type VectorBuildingFeature = Extract<OsmFeature, { k: "b" }> & {
  height_source: "published" | "assumed";
  provenance: "publicado" | "supuesto";
  source: "vector_tiles";
};

export interface VectorTileRoadFeature {
  id: string;
  name?: string;
  roadClass?: string;
  coordinates: [number, number][];
  provenance: "publicado";
  sourceLayer: string;
}

export interface VectorTileFallbackResult {
  buildings: VectorBuildingFeature[];
  roads: VectorTileRoadFeature[];
  sourceIds: string[];
  deduplicatedCount: number;
}

export interface VectorTileFallbackOptions {
  bbox?: Bbox | null;
  dedupMeters?: number;
  defaultHeightM?: number;
  candidateSourceIds?: readonly string[];
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function parseMeters(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m|mt|mts|metros?)?\s*$/i.exec(v);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

const clampHeight = (h: number) => Math.min(500, Math.max(2, h));

/** Centroid in [lon, lat] for a flat [lon, lat, ...] closed ring (origin-shifted for float precision). */
export function ringCentroid(ring: readonly number[]): [number, number] | null {
  if (ring.length < 6) return null;
  const nPts = Math.floor(ring.length / 2);
  const refX = ring[0];
  const refY = ring[1];
  if (!Number.isFinite(refX) || !Number.isFinite(refY)) return null;
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let i = 0; i < nPts; i++) {
    const x0 = ring[i * 2] - refX;
    const y0 = ring[i * 2 + 1] - refY;
    if (!Number.isFinite(x0) || !Number.isFinite(y0)) return null;
    sumX += x0;
    sumY += y0;
    count++;
    if (i < nPts - 1) {
      const x1 = ring[(i + 1) * 2] - refX;
      const y1 = ring[(i + 1) * 2 + 1] - refY;
      const cross = x0 * y1 - x1 * y0;
      area2 += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    }
  }
  if (count === 0) return null;
  if (Math.abs(area2) > 1e-12) {
    return [refX + cx / (3 * area2), refY + cy / (3 * area2)];
  }
  return [refX + sumX / count, refY + sumY / count];
}

export function approxDistanceMeters(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const midLatRad = (((lat1 + lat2) / 2) * Math.PI) / 180;
  const dx = (lon1 - lon2) * M_LON * Math.cos(midLatRad);
  const dy = (lat1 - lat2) * M_LAT;
  return Math.hypot(dx, dy);
}

function inBbox(lon: number, lat: number, bbox: Bbox | null | undefined): boolean {
  if (!bbox) return true;
  return lon >= bbox.west && lon <= bbox.east && lat >= bbox.south && lat <= bbox.north;
}

function outerToFlatRing(coords: unknown): number[] | null {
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
  if (r[0] !== r[r.length - 2] || r[1] !== r[r.length - 1]) {
    r.push(r[0], r[1]);
  }
  return r.length >= 8 ? r : null;
}

function discoverVectorSourceIds(map: VectorTileQueryLike, candidates?: readonly string[]): string[] {
  const styleSources = map.getStyle?.()?.sources;
  if (styleSources && typeof styleSources === "object") {
    const vectorIds = Object.entries(styleSources)
      .filter(([, spec]) => spec && spec.type === "vector")
      .map(([id]) => id);
    if (vectorIds.length > 0) return vectorIds;
  }
  return [...(candidates ?? DEFAULT_VECTOR_SOURCES)];
}

function queryLayerSafe(
  map: VectorTileQueryLike,
  sourceId: string,
  sourceLayer: string,
): readonly VectorTileQueryFeature[] {
  try {
    const res = map.querySourceFeatures(sourceId, { sourceLayer });
    return Array.isArray(res) ? res : [];
  } catch {
    return [];
  }
}

function resolveVectorBuildingHeight(
  props: Record<string, unknown> | null | undefined,
  defaultHeightM: number,
): { h: number; hs: "height" | "assumed"; height_source: "published" | "assumed"; provenance: "publicado" | "supuesto" } {
  const p = props ?? {};
  const explicit = parseMeters(p.height) ?? parseMeters(p.render_height) ?? parseMeters(p["building:height"]);
  if (explicit !== null) {
    return { h: clampHeight(explicit), hs: "height", height_source: "published", provenance: "publicado" };
  }
  return { h: defaultHeightM, hs: "assumed", height_source: "assumed", provenance: "supuesto" };
}

const CELL_OFFSET = 2_000_000;
const CELL_STRIDE = 4_000_000;

/**
 * O(1) amortized spatial hash grid for [lon, lat] centroids (~13 m cells at default 0.00012 deg),
 * checking the 3x3 neighborhood around a query point.
 */
export class SpatialCentroidIndex {
  private readonly buckets = new Map<number | string, [number, number][]>();
  private count = 0;

  constructor(readonly cellDeg: number = CENTROID_CELL_DEG) {
    if (!Number.isFinite(cellDeg) || cellDeg <= 0) {
      throw new RangeError(`cellDeg must be positive, got ${cellDeg}`);
    }
  }

  get size(): number {
    return this.count;
  }

  private cellCoords(lon: number, lat: number): [number, number] {
    return [Math.floor(lon / this.cellDeg), Math.floor(lat / this.cellDeg)];
  }

  private bucketKey(ix: number, iy: number): number | string {
    if (ix >= -CELL_OFFSET && ix < CELL_OFFSET && iy >= -CELL_OFFSET && iy < CELL_OFFSET) {
      return (ix + CELL_OFFSET) * CELL_STRIDE + (iy + CELL_OFFSET);
    }
    return `${ix}:${iy}`;
  }

  add(lon: number, lat: number): void {
    const [ix, iy] = this.cellCoords(lon, lat);
    const key = this.bucketKey(ix, iy);
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push([lon, lat]);
    this.count++;
  }

  hasNear(lon: number, lat: number, maxMeters: number): boolean {
    const [ix, iy] = this.cellCoords(lon, lat);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.buckets.get(this.bucketKey(ix + dx, iy + dy));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const pt = list[i];
          if (approxDistanceMeters(lon, lat, pt[0], pt[1]) <= maxMeters) {
            return true;
          }
        }
      }
    }
    return false;
  }

  static fromCentroids(centroids: readonly [number, number][], cellDeg: number = CENTROID_CELL_DEG): SpatialCentroidIndex {
    const index = new SpatialCentroidIndex(cellDeg);
    for (let i = 0; i < centroids.length; i++) {
      index.add(centroids[i][0], centroids[i][1]);
    }
    return index;
  }
}

export function isDuplicateCentroid(
  lon: number,
  lat: number,
  existingCentroids: SpatialCentroidIndex | readonly [number, number][],
  dedupMeters: number,
): boolean {
  if (existingCentroids instanceof SpatialCentroidIndex) {
    return existingCentroids.hasNear(lon, lat, dedupMeters);
  }
  for (const [exLon, exLat] of existingCentroids) {
    if (approxDistanceMeters(lon, lat, exLon, exLat) <= dedupMeters) {
      return true;
    }
  }
  return false;
}

/** Collects building centroids from existing OsmFeature items for spatial deduplication. */
export function collectBuildingCentroids(features: readonly OsmFeature[]): [number, number][] {
  const centroids: [number, number][] = [];
  for (const f of features) {
    if (f.k !== "b") continue;
    const c = ringCentroid(f.r);
    if (c) centroids.push(c);
  }
  return centroids;
}

/**
 * Extracts building / building:part and transportation / road features from loaded MapLibre
 * vector tile sources (`querySourceFeatures`) and deduplicates buildings against existing OSM
 * buildings by centroid (~6 m).
 */
export function extractVectorTileFallback(
  map: VectorTileQueryLike | null | undefined,
  existingFeatures: readonly OsmFeature[],
  opts: VectorTileFallbackOptions = {},
): VectorTileFallbackResult {
  if (!map || typeof map.querySourceFeatures !== "function") {
    return { buildings: [], roads: [], sourceIds: [], deduplicatedCount: 0 };
  }

  const dedupMeters = opts.dedupMeters ?? CENTROID_DEDUP_METERS;
  const defaultHeightM = opts.defaultHeightM ?? DEFAULT_VECTOR_BUILDING_HEIGHT_M;
  const sourceIdsToCheck = discoverVectorSourceIds(map, opts.candidateSourceIds);
  const centroidIndex = SpatialCentroidIndex.fromCentroids(collectBuildingCentroids(existingFeatures));

  const buildings: VectorBuildingFeature[] = [];
  const roads: VectorTileRoadFeature[] = [];
  const seenRoadKeys = new Set<string>();
  const activeSourceIds = new Set<string>();
  let deduplicatedCount = 0;

  for (const sourceId of sourceIdsToCheck) {
    for (const layer of BUILDING_LAYERS) {
      const rawFeatures = queryLayerSafe(map, sourceId, layer);
      if (rawFeatures.length > 0) activeSourceIds.add(sourceId);

      rawFeatures.forEach((feat, fIdx) => {
        const g = feat.geometry;
        if (!g) return;
        const polys =
          g.type === "Polygon"
            ? [g.coordinates as unknown[][]]
            : g.type === "MultiPolygon"
              ? (g.coordinates as unknown[][][])
              : [];

        const hInfo = resolveVectorBuildingHeight(feat.properties, defaultHeightM);
        const baseId = feat.id ?? feat.properties?.id ?? `${layer}-${fIdx}`;

        polys.forEach((polyCoords, pIdx) => {
          const r = outerToFlatRing(polyCoords?.[0]);
          if (!r) return;
          const centroid = ringCentroid(r);
          if (!centroid) return;
          if (!inBbox(centroid[0], centroid[1], opts.bbox)) return;

          if (centroidIndex.hasNear(centroid[0], centroid[1], dedupMeters)) {
            deduplicatedCount++;
            return;
          }

          centroidIndex.add(centroid[0], centroid[1]);
          buildings.push({
            k: "b",
            id: `vt:${sourceId}:${layer}:${String(baseId)}:${pIdx}`,
            r,
            h: hInfo.h,
            hs: hInfo.hs,
            height_source: hInfo.height_source,
            provenance: hInfo.provenance,
            source: "vector_tiles",
          });
        });
      });
    }

    for (const layer of ROAD_LAYERS) {
      const rawRoads = queryLayerSafe(map, sourceId, layer);
      if (rawRoads.length > 0) activeSourceIds.add(sourceId);

      rawRoads.forEach((feat, fIdx) => {
        const g = feat.geometry;
        if (!g) return;
        const lines =
          g.type === "LineString"
            ? [g.coordinates as unknown[]]
            : g.type === "MultiLineString"
              ? (g.coordinates as unknown[][])
              : [];

        const props = feat.properties ?? {};
        const roadClass = typeof props.class === "string" ? props.class : typeof props.highway === "string" ? props.highway : undefined;
        const name = typeof props.name === "string" ? props.name : undefined;
        const baseId = feat.id ?? props.id ?? `${layer}-${fIdx}`;

        lines.forEach((line, lIdx) => {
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
          const mid = coords[Math.floor(coords.length / 2)];
          if (!inBbox(mid[0], mid[1], opts.bbox)) return;

          const dedupKey = `${layer}:${round6(mid[0])}:${round6(mid[1])}:${coords.length}:${roadClass ?? ""}`;
          if (seenRoadKeys.has(dedupKey)) return;
          seenRoadKeys.add(dedupKey);

          roads.push({
            id: `vt:${sourceId}:${layer}:${String(baseId)}:${lIdx}`,
            name,
            roadClass,
            coordinates: coords,
            provenance: "publicado",
            sourceLayer: layer,
          });
        });
      });
    }
  }

  return {
    buildings,
    roads,
    sourceIds: [...activeSourceIds],
    deduplicatedCount,
  };
}
