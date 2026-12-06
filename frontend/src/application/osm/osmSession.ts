import type { Network } from "../../domain/types";
import { osmTileKey, type Bbox, type OsmFeature, type OsmTile } from "../../domain/osm";
import type { GeodataSourceId, OsmBatch, OsmSource, VectorTileQueryLike } from "./ports";
import {
  CityAccumulator,
  computeKeepTileKeys,
  EMPTY_SCENE,
  networkBbox,
  tilesForBbox,
  tilesForNetwork,
  type CityScene,
} from "./osmCity";

export const SPARSE_BUILDING_THRESHOLD = 8;
export const VIEWPORT_MIN_ZOOM = 13.5;
export const BUILDING_STREAM_RADIUS_M = 2400;
export const MAX_VIEWPORT_TILES = 56;
export const MAX_ACTIVE_TILES = 84;

export function fixedRadiusBbox(
  lon: number,
  lat: number,
  radiusM = BUILDING_STREAM_RADIUS_M,
): [number, number, number, number] {
  const dLat = radiusM / 110540;
  const cosLat = Math.max(1e-6, Math.abs(Math.cos((lat * Math.PI) / 180)));
  const dLon = radiusM / (111320 * cosLat);
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

export type OsmPhase = "idle" | "loading" | "done" | "partial" | "fallback" | "unavailable";

export interface OsmProgress {
  phase: OsmPhase;
  done: number;
  failed: number;
  total: number;
  cached: number;
  buildings: number;
  trees: number;
  signals: number;
  message: string;
  sources?: GeodataSourceId[];
  vectorRoads?: number;
}

export interface OsmViewport {
  bbox: [number, number, number, number];
  zoom: number;
}

export const IDLE_PROGRESS: OsmProgress = {
  phase: "idle",
  done: 0,
  failed: 0,
  total: 0,
  cached: 0,
  buildings: 0,
  trees: 0,
  signals: 0,
  message: "",
  sources: [],
  vectorRoads: 0,
};

interface InflightBatch {
  ac: AbortController;
  keys: string[];
}

export function mergeSources(list: readonly GeodataSourceId[]): GeodataSourceId[] {
  const seen = new Set<GeodataSourceId>();
  const out: GeodataSourceId[] = [];
  for (const s of list) {
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

function featureCentroid(f: OsmFeature): { lon: number; lat: number } | null {
  if (f.k === "t" || f.k === "s") return { lon: f.x, lat: f.y };
  if (f.r.length < 2) return null;
  let sumLon = 0;
  let sumLat = 0;
  let count = 0;
  for (let i = 0; i + 1 < f.r.length; i += 2) {
    const lon = f.r[i];
    const lat = f.r[i + 1];
    if (Number.isFinite(lon) && Number.isFinite(lat)) {
      sumLon += lon;
      sumLat += lat;
      count++;
    }
  }
  return count > 0 ? { lon: sumLon / count, lat: sumLat / count } : null;
}

function tileKeyForFeature(
  f: OsmFeature,
  desiredTiles: readonly OsmTile[],
  fallbackKey: string,
): string {
  const c = featureCentroid(f);
  if (c) {
    for (const t of desiredTiles) {
      if (
        c.lon >= t.bbox.west &&
        c.lon <= t.bbox.east &&
        c.lat >= t.bbox.south &&
        c.lat <= t.bbox.north
      ) {
        return osmTileKey(t.bbox);
      }
    }
  }
  return fallbackKey;
}

function addBatchFeatures(
  acc: CityAccumulator,
  b: OsmBatch,
  fallbackTiles: readonly OsmTile[],
  keepKeys?: ReadonlySet<string>,
): void {
  if (b.tileFeatures && b.tileFeatures.length > 0) {
    for (const tf of b.tileFeatures) {
      if (keepKeys && !keepKeys.has(tf.tileKey)) continue;
      acc.addForTile(tf.tileKey, tf.features);
    }
    return;
  }
  if (b.features.length > 0) {
    if (fallbackTiles.length > 0) {
      const idx = Math.max(0, Math.min(fallbackTiles.length - 1, (b.done || 1) - 1));
      const key = osmTileKey(fallbackTiles[idx].bbox);
      if (!keepKeys || keepKeys.has(key)) acc.addForTile(key, b.features);
    } else {
      acc.add(b.features);
    }
  }
}

/**
 * Orquestador puro de streaming OSM por red o por viewport dinámico con histéresis de 1 anillo,
 * desalojo hasta tope de 48 teselas y respaldo multi-fuente cuando Overpass falla o es escaso.
 */
export class OsmCitySession {
  private acc = new CityAccumulator();
  private loadedTiles = new Set<string>();
  private loadedTileObjs = new Map<string, OsmTile>();
  private inflightKeys = new Set<string>();
  private inflightBatches = new Set<InflightBatch>();
  private keepKeys: Set<string> | null = null;
  private extraSources = new Set<GeodataSourceId>();
  private vectorRoads = 0;
  private disposed = false;

  constructor(
    private readonly source: OsmSource | null,
    private readonly onUpdate: (scene: CityScene, progress: OsmProgress) => void,
    private readonly getVectorMap?: () => VectorTileQueryLike | null | undefined,
  ) {}

  get loadedTileCount(): number { return this.loadedTiles.size; }
  get inflightCount(): number { return this.inflightKeys.size; }
  get activeTileKeys(): string[] { return this.acc.tileKeys(); }

  private cancelInflight(): void {
    for (const batch of this.inflightBatches) batch.ac.abort();
    this.inflightBatches.clear();
    this.inflightKeys.clear();
  }

  reset(emitIdle = true): void {
    this.cancelInflight();
    this.acc = new CityAccumulator();
    this.loadedTiles.clear();
    this.loadedTileObjs.clear();
    this.keepKeys = null;
    this.extraSources.clear();
    this.vectorRoads = 0;
    if (emitIdle && !this.disposed) this.onUpdate(EMPTY_SCENE, IDLE_PROGRESS);
  }

  dispose(): void {
    this.disposed = true;
    this.cancelInflight();
  }

  private addToMatchingTiles(
    features: readonly OsmFeature[],
    desiredTiles: readonly OsmTile[],
    fallbackKey: string,
    respectKeepKeys: boolean,
  ): void {
    const grouped = new Map<string, OsmFeature[]>();
    for (const f of features) {
      const k = tileKeyForFeature(f, desiredTiles, fallbackKey);
      let arr = grouped.get(k);
      if (!arr) {
        arr = [];
        grouped.set(k, arr);
      }
      arr.push(f);
    }
    for (const [k, feats] of grouped) {
      if (!respectKeepKeys || !this.keepKeys || this.keepKeys.has(k)) {
        this.acc.addForTile(k, feats);
      }
    }
  }

  private emit(
    done: number,
    failed: number,
    total: number,
    cached: number,
    phase: OsmPhase,
    sources: GeodataSourceId[],
    message = "",
  ): void {
    if (this.disposed) return;
    const c = this.acc.counts;
    this.onUpdate(this.acc.scene(), {
      phase,
      done,
      failed,
      total,
      cached,
      buildings: c.buildings,
      trees: c.trees,
      signals: c.signals,
      message,
      sources,
      vectorRoads: this.vectorRoads,
    });
  }

  async loadStatic(network: Network): Promise<void> {
    const tiles = tilesForNetwork(network);
    const bbox = networkBbox(network);
    if (!this.source || !tiles.length) {
      if (!this.disposed) this.onUpdate(EMPTY_SCENE, { ...IDLE_PROGRESS, phase: "unavailable", message: "sin fuente OSM" });
      return;
    }

    const ac = new AbortController();
    const batchKeys = tiles.map((t) => osmTileKey(t.bbox));
    const batchEntry: InflightBatch = { ac, keys: batchKeys };
    this.inflightBatches.add(batchEntry);
    for (const k of batchKeys) this.inflightKeys.add(k);
    this.emit(0, 0, tiles.length, 0, "loading", []);

    let lastCached = 0;
    const finish = async (done: number, failed: number, overpassFailedAll: boolean, msg = "") => {
      if (ac.signal.aborted || this.disposed) return;
      for (const t of tiles) {
        const k = osmTileKey(t.bbox);
        this.inflightKeys.delete(k);
        if (!overpassFailedAll) {
          this.loadedTiles.add(k);
          this.loadedTileObjs.set(k, t);
        }
      }
      this.inflightBatches.delete(batchEntry);

      const cBefore = this.acc.counts;
      const hasAnyOverpass =
        !overpassFailedAll &&
        (cBefore.buildings > 0 || cBefore.trees > 0 || cBefore.signals > 0 || cBefore.parks > 0 || done > failed);
      const sources: GeodataSourceId[] = hasAnyOverpass ? ["overpass"] : [];
      if (cBefore.buildings > 0 || cBefore.trees > 0 || cBefore.parks > 0) {
        this.onUpdate(this.acc.scene(), {
          phase: "loading",
          done,
          failed,
          total: tiles.length,
          cached: lastCached,
          buildings: cBefore.buildings,
          trees: cBefore.trees,
          signals: cBefore.signals,
          message: msg,
          sources,
          vectorRoads: this.vectorRoads,
        });
      }

      if ((overpassFailedAll || cBefore.buildings < SPARSE_BUILDING_THRESHOLD) && this.source?.loadFallback && bbox) {
        try {
          const fb = await this.source.loadFallback({
            bbox,
            existingFeatures: this.acc.buildingFeatures(),
            getVectorMap: () => this.getVectorMap?.(),
            signal: ac.signal,
          });
          if (ac.signal.aborted || this.disposed) return;
          if (fb.features.length > 0) this.acc.add(fb.features);
          for (const s of fb.sources) sources.push(s);
          this.vectorRoads = fb.roadsCount ?? 0;
        } catch {
          /* graceful fail */
        }
      }

      if (ac.signal.aborted || this.disposed) return;
      const cAfter = this.acc.counts;
      const phase: OsmPhase = overpassFailedAll
        ? cAfter.buildings > 0 || cAfter.trees > 0 || cAfter.parks > 0
          ? "fallback"
          : "unavailable"
        : failed > 0
          ? "partial"
          : "done";
      this.emit(done, failed, tiles.length, lastCached, phase, mergeSources(sources), msg);
    };

    try {
      const r = await this.source.load(
        tiles,
        (b) => {
          if (ac.signal.aborted || this.disposed) return;
          lastCached = b.cached;
          addBatchFeatures(this.acc, b, tiles);
          this.emit(b.done, b.failed, tiles.length, b.cached, "loading", ["overpass"]);
        },
        ac.signal,
      );
      await finish(r.done, r.failed, r.failed >= tiles.length);
    } catch (e: unknown) {
      await finish(tiles.length, tiles.length, true, e instanceof Error ? e.message : String(e));
    }
  }

  async updateViewport(viewport: OsmViewport): Promise<void> {
    if (this.disposed) return;
    if (!this.source) {
      this.onUpdate(EMPTY_SCENE, { ...IDLE_PROGRESS, phase: "unavailable", message: "sin fuente OSM" });
      return;
    }

    const desiredTiles = tilesForBbox(viewport.bbox, MAX_VIEWPORT_TILES);
    if (!desiredTiles.length) return;

    const keepKeys = computeKeepTileKeys(viewport.bbox, desiredTiles, this.loadedTileObjs, MAX_ACTIVE_TILES);
    this.keepKeys = keepKeys;

    const evicted = this.acc.evictTiles(keepKeys);
    for (const k of [...this.loadedTiles]) {
      if (!keepKeys.has(k)) {
        this.loadedTiles.delete(k);
        this.loadedTileObjs.delete(k);
      }
    }

    for (const batch of [...this.inflightBatches]) {
      if (batch.keys.every((k) => !keepKeys.has(k))) {
        batch.ac.abort();
        for (const k of batch.keys) this.inflightKeys.delete(k);
        this.inflightBatches.delete(batch);
      }
    }
    for (const k of [...this.inflightKeys]) {
      if (!keepKeys.has(k)) this.inflightKeys.delete(k);
    }

    const missingTiles = desiredTiles.filter((t) => {
      const k = osmTileKey(t.bbox);
      return !this.loadedTiles.has(k) && !this.inflightKeys.has(k);
    });

    if (missingTiles.length === 0) {
      const c = this.acc.counts;
      const baseSources: GeodataSourceId[] = c.buildings > 0 || c.trees > 0 || c.parks > 0 ? ["overpass"] : [];
      if (evicted > 0 || this.loadedTiles.size > 0) {
        this.emit(
          desiredTiles.length,
          0,
          desiredTiles.length,
          0,
          this.loadedTiles.size > 0 ? "done" : "idle",
          mergeSources([...baseSources, ...this.extraSources]),
        );
      }
      return;
    }

    const vpBbox: Bbox = {
      west: viewport.bbox[0],
      south: viewport.bbox[1],
      east: viewport.bbox[2],
      north: viewport.bbox[3],
    };

    // Siembra síncrona a 0 ms desde teselas vectoriales ya cargadas en MapLibre antes de esperar a Overpass.
    if (this.source.seedFromVectorTiles && this.getVectorMap?.()) {
      try {
        const seed = this.source.seedFromVectorTiles({
          bbox: vpBbox,
          existingFeatures: this.acc.buildingFeatures(),
          getVectorMap: () => this.getVectorMap?.(),
        });
        if (seed.features.length > 0) {
          this.addToMatchingTiles(seed.features, desiredTiles, osmTileKey(missingTiles[0].bbox), false);
          this.extraSources.add("vector_tiles");
          for (const s of seed.sources) this.extraSources.add(s);
          if (seed.roadsCount) this.vectorRoads = Math.max(this.vectorRoads, seed.roadsCount);
        }
      } catch {
        /* graceful fail */
      }
    }

    const ac = new AbortController();
    const missingKeys = missingTiles.map((t) => osmTileKey(t.bbox));
    const batchEntry: InflightBatch = { ac, keys: missingKeys };
    this.inflightBatches.add(batchEntry);
    for (const k of missingKeys) this.inflightKeys.add(k);

    const desiredCount = desiredTiles.length;
    const loadedAlready = desiredCount - missingTiles.length;

    // Emit immediate eviction update + instant vector-tile seed + loading progress.
    this.emit(loadedAlready, 0, desiredCount, 0, "loading", mergeSources(["overpass", ...this.extraSources]));

    let lastCached = 0;
    const finishBatch = async (done: number, failed: number, overpassFailedAll: boolean, msg = "") => {
      if (ac.signal.aborted || this.disposed) return;
      for (const t of missingTiles) {
        const k = osmTileKey(t.bbox);
        this.inflightKeys.delete(k);
        if (!overpassFailedAll && (!this.keepKeys || this.keepKeys.has(k))) {
          this.loadedTiles.add(k);
          this.loadedTileObjs.set(k, t);
        }
      }
      this.inflightBatches.delete(batchEntry);

      const cBefore = this.acc.counts;
      const hasOverpass =
        !overpassFailedAll &&
        (cBefore.buildings > 0 || cBefore.trees > 0 || cBefore.parks > 0 || done > failed);
      const sparseTiles = missingTiles.filter((t) => this.acc.tileBuildingCount(osmTileKey(t.bbox)) < 3);

      if ((overpassFailedAll || cBefore.buildings < SPARSE_BUILDING_THRESHOLD || sparseTiles.length > 0) && this.source?.loadFallback) {
        const targets: { bbox: Bbox; fallbackKey: string }[] = overpassFailedAll
          ? [{ bbox: vpBbox, fallbackKey: osmTileKey(missingTiles[0].bbox) }]
          : (sparseTiles.length > 0 ? sparseTiles.slice(0, 6) : [{ bbox: vpBbox, fallbackKey: osmTileKey(missingTiles[0].bbox) }]).map(
              (entry) => ("id" in entry ? { bbox: entry.bbox, fallbackKey: osmTileKey(entry.bbox) } : entry),
            );

        for (const target of targets) {
          if (ac.signal.aborted || this.disposed) return;
          try {
            const fb = await this.source.loadFallback({
              bbox: target.bbox,
              existingFeatures: this.acc.buildingFeatures(),
              getVectorMap: () => this.getVectorMap?.(),
              signal: ac.signal,
            });
            if (ac.signal.aborted || this.disposed) return;
            if (fb.features.length > 0) {
              this.addToMatchingTiles(fb.features, desiredTiles, target.fallbackKey, true);
            }
            for (const s of fb.sources) this.extraSources.add(s);
            if (fb.roadsCount) this.vectorRoads = Math.max(this.vectorRoads, fb.roadsCount);
          } catch {
            /* graceful fail */
          }
          // Yield cooperatively to the browser main thread between sparse tiles for 60fps responsiveness.
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }

      if (ac.signal.aborted || this.disposed) return;
      const cAfter = this.acc.counts;
      const sources = mergeSources([...(hasOverpass ? (["overpass"] as const) : []), ...this.extraSources]);
      const phase: OsmPhase = overpassFailedAll
        ? cAfter.buildings > 0 || cAfter.trees > 0 || cAfter.parks > 0
          ? "fallback"
          : "unavailable"
        : failed > 0
          ? "partial"
          : "done";
      this.emit(Math.min(desiredCount, loadedAlready + done), failed, desiredCount, lastCached, phase, sources, msg);
    };

    try {
      const r = await this.source.load(
        missingTiles,
        (b) => {
          if (ac.signal.aborted || this.disposed) return;
          lastCached = b.cached;
          addBatchFeatures(this.acc, b, missingTiles, this.keepKeys ?? undefined);
          this.emit(
            Math.min(desiredCount, loadedAlready + b.done),
            b.failed,
            desiredCount,
            b.cached,
            "loading",
            mergeSources(["overpass", ...this.extraSources]),
          );
        },
        ac.signal,
      );
      await finishBatch(r.done, r.failed, r.failed >= missingTiles.length);
    } catch (e: unknown) {
      await finishBatch(missingTiles.length, missingTiles.length, true, e instanceof Error ? e.message : String(e));
    }
  }
}
