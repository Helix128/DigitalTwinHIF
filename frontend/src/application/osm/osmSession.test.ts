import { describe, expect, it } from "vitest";
import { osmTileKey, type OsmFeature, type OsmTile } from "../../domain/osm";
import type { Network } from "../../domain/types";
import type { OsmSource, VectorTileQueryLike } from "../../application/osm/ports";
import { CityAccumulator, tilesForBbox } from "../../application/osm/osmCity";
import {
  BUILDING_STREAM_RADIUS_M,
  fixedRadiusBbox,
  MAX_ACTIVE_TILES,
  MAX_VIEWPORT_TILES,
  OsmCitySession,
} from "../../application/osm/osmSession";
import { progressLabel } from "../../application/osm/useOsmCity";

const MOCK_NETWORK: Network = {
  id: "net-costanera",
  name: "Costanera",
  city: "Santiago",
  center: { lon: -70.606, lat: -33.418 },
  intersections: [],
  links: [],
};

const bldg = (id: string, lon: number, lat: number): OsmFeature => ({
  k: "b",
  id,
  r: [lon, lat, lon + 0.0001, lat, lon + 0.0001, lat + 0.0001, lon, lat + 0.0001, lon, lat],
  h: 12,
  hs: "height",
});

describe("tilesForBbox & CityAccumulator eviction", () => {
  it("caps tilesForBbox at maxTiles=36 and aligns tiles consistently across small pans", () => {
    const large = tilesForBbox([-70.75, -33.50, -70.50, -33.35], 36);
    expect(large.length).toBeGreaterThan(0);
    expect(large.length).toBeLessThanOrEqual(36);

    const vp1 = tilesForBbox([-70.609, -33.420, -70.604, -33.416], 36);
    const vp2 = tilesForBbox([-70.608, -33.420, -70.603, -33.416], 36);
    const keys1 = new Set(vp1.map((t) => osmTileKey(t.bbox)));
    const overlap = vp2.filter((t) => keys1.has(osmTileKey(t.bbox)));
    expect(overlap.length).toBeGreaterThan(0);
  });

  it("evicts tiles outside keepKeys while preserving features shared with retained tiles", () => {
    const acc = new CityAccumulator();
    const shared = bldg("shared", -70.606, -33.418);
    const onlyA = bldg("onlyA", -70.609, -33.418);
    const onlyB = bldg("onlyB", -70.603, -33.418);

    acc.addForTile("tileA", [shared, onlyA]);
    acc.addForTile("tileB", [shared, onlyB]);
    expect(acc.counts.buildings).toBe(3);
    const vBefore = acc.scene().version;

    const evicted = acc.evictTiles(new Set(["tileB"]));
    expect(evicted).toBe(1);
    expect(acc.counts.buildings).toBe(2);
    expect(acc.scene().version).toBeGreaterThan(vBefore);
    const ids = acc.scene().buildings.features.map((f) => f.properties?.id);
    expect(ids).toContain("shared");
    expect(ids).toContain("onlyB");
    expect(ids).not.toContain("onlyA");
  });
});

describe("OsmCitySession dynamic viewport streaming & fallback labels", () => {
  it("streams only missing tiles on small pan, keeps 1-ring hysteresis, and evicts when panning far away", async () => {
    const fetchedBatches: OsmTile[][] = [];
    const source: OsmSource = {
      async load(tiles, onBatch, signal) {
        fetchedBatches.push(tiles);
        if (signal.aborted) return { done: 0, failed: 0 };
        const tileFeatures = tiles.map((t) => ({
          tileKey: osmTileKey(t.bbox),
          features: Array.from({ length: 2 }, (_, idx) => bldg(`${t.id}-${idx}`, t.bbox.west + 0.0002, t.bbox.south + 0.0002)),
        }));
        onBatch({
          features: tileFeatures.flatMap((tf) => tf.features),
          tileFeatures,
          done: tiles.length,
          failed: 0,
          total: tiles.length,
          cached: 0,
        });
        return { done: tiles.length, failed: 0 };
      },
    };

    const updates: { buildings: number; phase: string }[] = [];
    const session = new OsmCitySession(source, (scene, prog) => {
      updates.push({ buildings: scene.counts.buildings, phase: prog.phase });
    });

    // 1. Initial viewport (zoom >= 13.5)
    const bbox1: [number, number, number, number] = [-70.608, -33.420, -70.604, -33.416];
    await session.updateViewport({ bbox: bbox1, zoom: 15.2 });
    const initialCount = fetchedBatches[0].length;
    expect(initialCount).toBeGreaterThan(0);
    expect(session.loadedTileCount).toBe(initialCount);

    // 2. Small pan: should only request missing edge tiles, retaining overlapping + 1-ring hysteresis
    const bbox2: [number, number, number, number] = [-70.605, -33.420, -70.601, -33.416];
    await session.updateViewport({ bbox: bbox2, zoom: 15.2 });
    if (fetchedBatches.length > 1) {
      const secondBatchKeys = new Set(fetchedBatches[1].map((t) => osmTileKey(t.bbox)));
      const firstBatchKeys = new Set(fetchedBatches[0].map((t) => osmTileKey(t.bbox)));
      for (const k of secondBatchKeys) {
        expect(firstBatchKeys.has(k)).toBe(false);
      }
    }
    // Original tile keys inside 1-ring hysteresis remain in loadedTileCount
    expect(session.loadedTileCount).toBeGreaterThanOrEqual(initialCount);

    // 3. Far pan (~10 km away): should evict old distant tiles
    const bboxFar: [number, number, number, number] = [-70.720, -33.490, -70.716, -33.486];
    await session.updateViewport({ bbox: bboxFar, zoom: 15.2 });
    const farExpected = new Set(tilesForBbox(bboxFar, 36).map((t) => osmTileKey(t.bbox)));
    for (const k of session.activeTileKeys) {
      expect(farExpected.has(k)).toBe(true);
    }
    expect(updates.at(-1)?.phase).toBe("done");
  });

  it("cancels stale in-flight fetches when panning far away", async () => {
    let abortedFirst = false;
    let callIdx = 0;
    const source: OsmSource = {
      load(tiles, onBatch, signal) {
        const idx = callIdx++;
        if (idx === 0) {
          return new Promise((resolve) => {
            signal.addEventListener("abort", () => {
              abortedFirst = true;
              resolve({ done: 0, failed: 0 });
            }, { once: true });
          });
        }
        onBatch({
          features: [bldg("far-1", tiles[0].bbox.west, tiles[0].bbox.south)],
          tileFeatures: [{ tileKey: osmTileKey(tiles[0].bbox), features: [bldg("far-1", tiles[0].bbox.west, tiles[0].bbox.south)] }],
          done: tiles.length,
          failed: 0,
          total: tiles.length,
          cached: 0,
        });
        return Promise.resolve({ done: tiles.length, failed: 0 });
      },
    };

    const session = new OsmCitySession(source, () => undefined);
    const p1 = session.updateViewport({ bbox: [-70.608, -33.420, -70.604, -33.416], zoom: 15 });
    await session.updateViewport({ bbox: [-70.720, -33.490, -70.716, -33.486], zoom: 15 });
    await p1;
    expect(abortedFirst).toBe(true);
  });

  it("surfaces active sources honestly in progressLabel without fabricated counts", async () => {
    const source: OsmSource = {
      async load(tiles, _onBatch) {
        return { done: tiles.length, failed: tiles.length };
      },
      async loadFallback() {
        return {
          features: [bldg("vt-1", -70.606, -33.418), bldg("cl-1", -70.605, -33.417)],
          roadsCount: 5,
          sources: ["vector_tiles", "chile_open_data"],
        };
      },
    };

    let lastLabel = "";
    const session = new OsmCitySession(source, (_scene, prog) => {
      lastLabel = progressLabel(prog);
    });
    await session.loadStatic(MOCK_NETWORK);
    expect(lastLabel).toContain("teselas vectoriales");
    expect(lastLabel).toContain("datos públicos Chile");
    expect(lastLabel).toContain("2 edificios");
    expect(lastLabel).toContain("5 vías");
  });

  it("keeps exact same tiles with 0 evictions across zooms 11, 15, 19 for same fixedRadiusBbox, while panning loads & evicts", async () => {
    const fetchedBatches: OsmTile[][] = [];
    const source: OsmSource = {
      async load(tiles, onBatch, signal) {
        fetchedBatches.push(tiles);
        if (signal.aborted) return { done: 0, failed: 0 };
        const tileFeatures = tiles.map((t) => ({
          tileKey: osmTileKey(t.bbox),
          features: [bldg(`${t.id}-0`, t.bbox.west + 0.0002, t.bbox.south + 0.0002)],
        }));
        onBatch({
          features: tileFeatures.flatMap((tf) => tf.features),
          tileFeatures,
          done: tiles.length,
          failed: 0,
          total: tiles.length,
          cached: 0,
        });
        return { done: tiles.length, failed: 0 };
      },
    };

    const session = new OsmCitySession(source, () => undefined);
    expect(BUILDING_STREAM_RADIUS_M).toBe(2200);
    expect(MAX_VIEWPORT_TILES).toBe(96);
    expect(MAX_ACTIVE_TILES).toBe(144);
    const centerBbox = fixedRadiusBbox(-70.606, -33.418, BUILDING_STREAM_RADIUS_M);

    // Zoom 11 (< former VIEWPORT_MIN_ZOOM) still streams normally
    await session.updateViewport({ bbox: centerBbox, zoom: 11 });
    expect(fetchedBatches.length).toBe(1);
    const initialCount = session.loadedTileCount;
    const initialKeys = [...session.activeTileKeys].sort();
    expect(initialCount).toBeGreaterThan(0);

    // Zooming to 15 and 19 with identical horizontal bbox triggers 0 re-fetches and 0 evictions
    await session.updateViewport({ bbox: centerBbox, zoom: 15 });
    await session.updateViewport({ bbox: centerBbox, zoom: 19 });
    expect(fetchedBatches.length).toBe(1);
    expect(session.loadedTileCount).toBe(initialCount);
    expect([...session.activeTileKeys].sort()).toEqual(initialKeys);

    // Horizontal pan far away loads new tiles and evicts distant ones
    const farBbox = fixedRadiusBbox(-70.720, -33.490, BUILDING_STREAM_RADIUS_M);
    await session.updateViewport({ bbox: farBbox, zoom: 11 });
    expect(fetchedBatches.length).toBe(2);
    const farExpected = new Set(tilesForBbox(farBbox, MAX_VIEWPORT_TILES).map((t) => osmTileKey(t.bbox)));
    for (const k of session.activeTileKeys) {
      expect(farExpected.has(k)).toBe(true);
    }
    for (const k of initialKeys) {
      expect(session.activeTileKeys).not.toContain(k);
    }
  });

  it("seeds buildings synchronously from seedFromVectorTiles before async source.load() resolves and evicts them on far pan", async () => {
    let resolveLoad!: (res: { done: number; failed: number }) => void;
    let loadStarted = false;
    const seededAtCall: number[] = [];
    const updates: { buildings: number; phase: string; sources: string[] }[] = [];

    const mockVectorMap: VectorTileQueryLike = {
      querySourceFeatures: () => [],
    };

    const source: OsmSource = {
      seedFromVectorTiles() {
        return {
          features: [
            bldg("vt-seed-1", -70.606, -33.418),
            bldg("vt-seed-2", -70.605, -33.417),
          ],
          roadsCount: 7,
          sources: ["vector_tiles"],
        };
      },
      load() {
        loadStarted = true;
        seededAtCall.push(updates.at(-1)?.buildings ?? 0);
        return new Promise((resolve) => {
          resolveLoad = resolve;
        });
      },
    };

    const session = new OsmCitySession(
      source,
      (scene, prog) => {
        updates.push({
          buildings: scene.counts.buildings,
          phase: prog.phase,
          sources: prog.sources ?? [],
        });
      },
      () => mockVectorMap,
    );

    const bbox1 = fixedRadiusBbox(-70.606, -33.418, BUILDING_STREAM_RADIUS_M);
    const pending = session.updateViewport({ bbox: bbox1, zoom: 15 });

    // Synchronously populated before async load resolves
    expect(loadStarted).toBe(true);
    expect(seededAtCall[0]).toBe(2);
    expect(updates[0]?.buildings).toBe(2);
    expect(updates[0]?.phase).toBe("loading");
    expect(updates[0]?.sources).toContain("vector_tiles");
    expect(session.activeTileKeys.length).toBeGreaterThan(0);

    resolveLoad({ done: 0, failed: 0 });
    await pending;

    // Panning far away evicts the seeded buildings because they were attached to desiredTiles keys
    const farBbox = fixedRadiusBbox(-70.720, -33.490, BUILDING_STREAM_RADIUS_M);
    const pendingFar = session.updateViewport({ bbox: farBbox, zoom: 15 });
    resolveLoad({ done: 0, failed: 0 });
    await pendingFar;

    const farExpected = new Set(tilesForBbox(farBbox, MAX_VIEWPORT_TILES).map((t) => osmTileKey(t.bbox)));
    for (const k of session.activeTileKeys) {
      expect(farExpected.has(k)).toBe(true);
    }
  });
});
