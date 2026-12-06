import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { Network } from "../../domain/types";
import {
  expandedBbox,
  M_LAT,
  M_LON,
  osmTileKey,
  spiralTiles,
  TILE_SIZE_M,
  type Bbox,
  type OsmFeature,
  type OsmTile,
} from "../../domain/osm";

export interface CityPoint { id: string; lon: number; lat: number }
export interface CityCounts { buildings: number; parks: number; trees: number; signals: number; assumedHeights: number }
/** Instantánea inmutable de la ciudad cargada (la consume la vista 2.5D). `version` crece con cada lote. */
export interface CityScene {
  version: number; buildings: FeatureCollection<Polygon>; parks: FeatureCollection<Polygon>;
  trees: readonly CityPoint[]; signals: readonly CityPoint[]; counts: CityCounts;
}
export const EMPTY_SCENE: CityScene = {
  version: 0, buildings: { type: "FeatureCollection", features: [] }, parks: { type: "FeatureCollection", features: [] },
  trees: [], signals: [], counts: { buildings: 0, parks: 0, trees: 0, signals: 0, assumedHeights: 0 },
};

const poly = (r: number[]): Polygon => {
  const c: [number, number][] = [];
  for (let i = 0; i + 1 < r.length; i += 2) c.push([r[i], r[i + 1]]);
  return { type: "Polygon", coordinates: [c] };
};

/**
 * Acumula lotes por tesela con deduplicación por tipo+id y soporta desalojo limpio (`evictTiles`)
 * reconstruyendo los arreglos activos sin perder features compartidas por otra tesela vigente.
 */
export class CityAccumulator {
  private seen = new Set<string>();
  private tileBuckets = new Map<string, OsmFeature[]>();
  private globalFeatures: OsmFeature[] = [];
  private b: Feature<Polygon>[] = []; private p: Feature<Polygon>[] = [];
  private bRaw: Extract<OsmFeature, { k: "b" }>[] = [];
  private t: CityPoint[] = []; private s: CityPoint[] = [];
  private assumed = 0; private version = 0;

  private pushActive(f: OsmFeature): boolean {
    const key = `${f.k}${f.id}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (f.k === "b") {
      const ext = f as OsmFeature & { height_source?: string; provenance?: string; source?: string };
      const heightSource = ext.height_source ?? f.hs;
      if (f.hs === "assumed" || heightSource === "assumed") this.assumed++;
      this.bRaw.push(f);
      this.b.push({
        type: "Feature",
        geometry: poly(f.r),
        properties: {
          height: f.h,
          height_source: heightSource,
          id: f.id,
          ...(ext.provenance ? { provenance: ext.provenance } : {}),
          ...(ext.source ? { source: ext.source } : {}),
        },
      });
    } else if (f.k === "p") {
      this.p.push({ type: "Feature", geometry: poly(f.r), properties: { id: f.id } });
    } else if (f.k === "t") {
      this.t.push({ id: f.id, lon: f.x, lat: f.y });
    } else {
      this.s.push({ id: f.id, lon: f.x, lat: f.y });
    }
    return true;
  }

  private rebuildActive(): void {
    this.seen.clear();
    this.b = [];
    this.p = [];
    this.bRaw = [];
    this.t = [];
    this.s = [];
    this.assumed = 0;
    for (const f of this.globalFeatures) this.pushActive(f);
    for (const bucket of this.tileBuckets.values()) {
      for (const f of bucket) this.pushActive(f);
    }
  }

  /** Añade features asociadas a una tesela específica (para caché/desalojo por viewport). */
  addForTile(tileKey: string, features: readonly OsmFeature[]): number {
    if (!features.length) return 0;
    let bucket = this.tileBuckets.get(tileKey);
    if (!bucket) {
      bucket = [];
      this.tileBuckets.set(tileKey, bucket);
    }
    const bucketSeen = new Set(bucket.map((f) => `${f.k}${f.id}`));
    let n = 0;
    for (const f of features) {
      const fk = `${f.k}${f.id}`;
      if (!bucketSeen.has(fk)) {
        bucketSeen.add(fk);
        bucket.push(f);
      }
      if (this.pushActive(f)) n++;
    }
    if (n) this.version++;
    return n;
  }

  /** Desaloja teselas fuera de `keepKeys`, reconstruye arreglos deduplicados e incrementa `version`. */
  evictTiles(keepKeys: ReadonlySet<string>): number {
    let evicted = 0;
    for (const key of [...this.tileBuckets.keys()]) {
      if (!keepKeys.has(key)) {
        this.tileBuckets.delete(key);
        evicted++;
      }
    }
    if (evicted > 0) {
      this.rebuildActive();
      this.version++;
    }
    return evicted;
  }

  /** Compatibilidad / respaldo global (no sujeto a desalojo por tesela). Devuelve cuántas features nuevas se añadieron. */
  add(features: readonly OsmFeature[]): number {
    let n = 0;
    for (const f of features) {
      if (this.pushActive(f)) {
        this.globalFeatures.push(f);
        n++;
      }
    }
    if (n) this.version++;
    return n;
  }

  tileKeys(): string[] { return [...this.tileBuckets.keys()]; }
  tileBuildingCount(tileKey: string): number {
    const bucket = this.tileBuckets.get(tileKey);
    if (!bucket) return 0;
    let count = 0;
    for (const f of bucket) if (f.k === "b") count++;
    return count;
  }
  buildingFeatures(): readonly Extract<OsmFeature, { k: "b" }>[] { return this.bRaw; }
  get counts(): CityCounts { return { buildings: this.b.length, parks: this.p.length, trees: this.t.length, signals: this.s.length, assumedHeights: this.assumed }; }
  scene(): CityScene {
    return { version: this.version, buildings: { type: "FeatureCollection", features: this.b.slice() }, parks: { type: "FeatureCollection", features: this.p.slice() },
      trees: this.t.slice(), signals: this.s.slice(), counts: this.counts };
  }
}

export function networkBbox(network: Network): Bbox | null {
  const pts = [...network.links.flatMap((l) => l.coordinates), ...network.intersections.map((i) => i.location), network.center];
  return expandedBbox(pts);
}

/** Teselas (espiral) que cubren la caja de la red del caso + margen. */
export function tilesForNetwork(network: Network): OsmTile[] {
  const bb = networkBbox(network);
  return bb ? spiralTiles(bb) : [];
}

function gridStepForLat(midLat: number): { dLon: number; dLat: number } {
  // Quantized to 0.5-deg latitude bands so tile boundaries remain identical across viewport pans.
  const bandLat = Math.round(midLat * 2) / 2;
  const dLat = TILE_SIZE_M / M_LAT;
  const dLon = TILE_SIZE_M / (M_LON * Math.max(0.2, Math.cos((bandLat * Math.PI) / 180)));
  return { dLon, dLat };
}

function clampBboxTuple(raw: readonly [number, number, number, number]): Bbox | null {
  const [w0, s0, e0, n0] = raw;
  if (![w0, s0, e0, n0].every(Number.isFinite)) return null;
  const west = Math.max(-180, Math.min(180, w0));
  const east = Math.max(-180, Math.min(180, e0));
  const south = Math.max(-85, Math.min(85, s0));
  const north = Math.max(-85, Math.min(85, n0));
  if (east <= west || north <= south) return null;
  return { west, south, east, north };
}

function sortGridTilesSpiral(tiles: OsmTile[], ci: number, cj: number): OsmTile[] {
  const ang = (t: OsmTile) => (Math.atan2(t.j - cj, t.i - ci) + 2 * Math.PI) % (2 * Math.PI);
  return tiles.sort((a, b) => a.ring - b.ring || ang(a) - ang(b) || a.j - b.j || a.i - b.i);
}

/**
 * Teselas estables alineadas a grilla y ordenadas en espiral desde el centro del viewport,
 * acotadas a `maxTiles` (por defecto 36). Si el área supera el tope incluso tras escalar la grilla,
 * recurre a `spiralTiles` recortado a `maxTiles`.
 */
export function tilesForBbox(bbox: [number, number, number, number], maxTiles = 36): OsmTile[] {
  const cap = Math.max(1, Math.floor(maxTiles));
  const b = clampBboxTuple(bbox);
  if (!b) return [];

  const midLat = (b.south + b.north) / 2;
  let { dLon, dLat } = gridStepForLat(midLat);
  let iMin = Math.floor(b.west / dLon);
  let iMax = Math.floor(b.east / dLon);
  let jMin = Math.floor(b.south / dLat);
  let jMax = Math.floor(b.north / dLat);

  let attempts = 0;
  while ((iMax - iMin + 1) * (jMax - jMin + 1) > cap && attempts < 10) {
    dLon *= 2;
    dLat *= 2;
    iMin = Math.floor(b.west / dLon);
    iMax = Math.floor(b.east / dLon);
    jMin = Math.floor(b.south / dLat);
    jMax = Math.floor(b.north / dLat);
    attempts++;
  }

  if ((iMax - iMin + 1) * (jMax - jMin + 1) > cap) {
    return spiralTiles(b, TILE_SIZE_M, cap).slice(0, cap);
  }

  const ci = (iMin + iMax) / 2;
  const cj = (jMin + jMax) / 2;
  const tiles: OsmTile[] = [];
  for (let j = jMin; j <= jMax; j++) {
    for (let i = iMin; i <= iMax; i++) {
      tiles.push({
        id: `${i}:${j}`,
        i,
        j,
        ring: Math.max(Math.abs(i - ci), Math.abs(j - cj)),
        bbox: {
          west: i * dLon,
          east: (i + 1) * dLon,
          south: j * dLat,
          north: (j + 1) * dLat,
        },
      });
    }
  }
  return sortGridTilesSpiral(tiles, ci, cj).slice(0, cap);
}

/**
 * Construye el conjunto de llaves a retener (`desiredTiles` + margen de histéresis de 1 anillo)
 * con tope `maxActive` (48), conservando primero las teselas más cercanas al centro del viewport.
 */
export function computeKeepTileKeys(
  bbox: [number, number, number, number],
  desiredTiles: readonly OsmTile[],
  loadedTiles: ReadonlyMap<string, OsmTile>,
  maxActive = 48,
): Set<string> {
  const b = clampBboxTuple(bbox);
  const desiredKeys = new Set(desiredTiles.map((t) => osmTileKey(t.bbox)));
  if (!b || desiredTiles.length === 0) return desiredKeys;

  const centerLon = (b.west + b.east) / 2;
  const centerLat = (b.south + b.north) / 2;
  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));

  let minW = Infinity, minS = Infinity, maxE = -Infinity, maxN = -Infinity;
  let stepLon = 0, stepLat = 0;
  for (const t of desiredTiles) {
    minW = Math.min(minW, t.bbox.west);
    minS = Math.min(minS, t.bbox.south);
    maxE = Math.max(maxE, t.bbox.east);
    maxN = Math.max(maxN, t.bbox.north);
    stepLon = Math.max(stepLon, t.bbox.east - t.bbox.west);
    stepLat = Math.max(stepLat, t.bbox.north - t.bbox.south);
  }
  const marginWest = minW - stepLon;
  const marginEast = maxE + stepLon;
  const marginSouth = minS - stepLat;
  const marginNorth = maxN + stepLat;

  const distSq = (t: OsmTile) => {
    const tLon = (t.bbox.west + t.bbox.east) / 2;
    const tLat = (t.bbox.south + t.bbox.north) / 2;
    const dx = (tLon - centerLon) * cosLat;
    const dy = tLat - centerLat;
    return dx * dx + dy * dy;
  };

  const candidates: { key: string; desired: boolean; d: number }[] = [];
  const seen = new Set<string>();
  for (const t of desiredTiles) {
    const key = osmTileKey(t.bbox);
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push({ key, desired: true, d: distSq(t) });
    }
  }
  for (const [key, t] of loadedTiles.entries()) {
    if (seen.has(key)) continue;
    const tLon = (t.bbox.west + t.bbox.east) / 2;
    const tLat = (t.bbox.south + t.bbox.north) / 2;
    if (tLon >= marginWest && tLon <= marginEast && tLat >= marginSouth && tLat <= marginNorth) {
      seen.add(key);
      candidates.push({ key, desired: false, d: distSq(t) });
    }
  }

  candidates.sort((a, bItem) => {
    if (a.desired !== bItem.desired) return a.desired ? -1 : 1;
    return a.d - bItem.d;
  });

  return new Set(candidates.slice(0, Math.max(1, maxActive)).map((c) => c.key));
}
