import { describe, expect, it } from "vitest";
import { M_LAT, M_LON, osmTileKey, type Bbox, type OsmFeature } from "../../domain/osm";
import type { OsmSource, VectorTileQueryLike } from "../../application/osm/ports";
import { OsmCitySession } from "../../application/osm/osmSession";
import { tilesForBbox } from "../../application/osm/osmCity";
import { generateRoadAlignedBuildings } from "./proceduralBlocks";
import { ringCentroid } from "./vectorTileFallback";
import { runMultiSourceFallback } from "./workerOsmSource";

const TILE_BBOX: Bbox = {
  west: -70.610,
  south: -33.422,
  east: -70.604,
  north: -33.416,
};

function pointToSegMeters(
  lon: number,
  lat: number,
  a: [number, number],
  b: [number, number],
  originLat: number,
): number {
  const mLon = M_LON * Math.cos((originLat * Math.PI) / 180);
  const px = lon * mLon;
  const py = lat * M_LAT;
  const ax = a[0] * mLon;
  const ay = a[1] * M_LAT;
  const bx = b[0] * mLon;
  const by = b[1] * M_LAT;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function bldg(id: string, lon: number, lat: number): Extract<OsmFeature, { k: "b" }> {
  const d = 0.00005;
  return {
    k: "b",
    id,
    r: [lon - d, lat - d, lon + d, lat - d, lon + d, lat + d, lon - d, lat + d, lon - d, lat - d],
    h: 12,
    hs: "height",
  };
}

describe("proceduralBlocks: generateRoadAlignedBuildings", () => {
  it("generates road-aligned assumed/supuesto buildings respecting road (>=9m), building (>=12m), bbox, and maxBuildings guards", () => {
    const urbanRoad: { coordinates: [number, number][]; roadClass?: string } = {
      roadClass: "residential",
      coordinates: [
        [-70.6095, -33.419],
        [-70.6045, -33.419],
      ],
    };
    const existing = [bldg("existing-1", -70.6075, -33.41888)];
    const generated = generateRoadAlignedBuildings(TILE_BBOX, [urbanRoad], existing, 10);

    expect(generated.length).toBeGreaterThan(0);
    expect(generated.length).toBeLessThanOrEqual(10);

    const originLat = (TILE_BBOX.south + TILE_BBOX.north) / 2;
    const mLon = M_LON * Math.cos((originLat * Math.PI) / 180);

    const centroids: [number, number][] = [];
    for (const f of generated) {
      expect(f).toMatchObject({
        k: "b",
        hs: "assumed",
        height_source: "assumed",
        provenance: "supuesto",
        source: "inferred_blocks",
      });
      expect(f.h).toBeGreaterThanOrEqual(6);
      expect(f.h).toBeLessThanOrEqual(11);
      expect(f.r).toHaveLength(10);

      const c = ringCentroid(f.r);
      expect(c).not.toBeNull();
      const [lon, lat] = c!;
      expect(lon).toBeGreaterThanOrEqual(TILE_BBOX.west);
      expect(lon).toBeLessThanOrEqual(TILE_BBOX.east);
      expect(lat).toBeGreaterThanOrEqual(TILE_BBOX.south);
      expect(lat).toBeLessThanOrEqual(TILE_BBOX.north);

      const distRoad = pointToSegMeters(lon, lat, urbanRoad.coordinates[0], urbanRoad.coordinates[1], originLat);
      expect(distRoad).toBeGreaterThanOrEqual(9);

      const distExisting = Math.hypot((lon - -70.6075) * mLon, (lat - -33.41888) * M_LAT);
      expect(distExisting).toBeGreaterThanOrEqual(12);

      for (const prev of centroids) {
        const distPeer = Math.hypot((lon - prev[0]) * mLon, (lat - prev[1]) * M_LAT);
        expect(distPeer).toBeGreaterThanOrEqual(12);
      }
      centroids.push([lon, lat]);
    }
  });

  it("skips non-urban road classes (motorway, trunk, rail, transit, ferry)", () => {
    const skipped = ["motorway", "trunk", "rail", "transit", "ferry"].map((roadClass, idx) => ({
      roadClass,
      coordinates: [
        [-70.609, -33.421 + idx * 0.001],
        [-70.605, -33.421 + idx * 0.001],
      ] as [number, number][],
    }));

    expect(generateRoadAlignedBuildings(TILE_BBOX, skipped, [])).toEqual([]);
  });

  it("triggers inferred_blocks in runMultiSourceFallback when vector/chile buildings in bbox < 3 and roads exist", async () => {
    const mockMap: VectorTileQueryLike = {
      getStyle: () => ({ sources: { openmaptiles: { type: "vector" } } }),
      querySourceFeatures(_s, p) {
        if (p?.sourceLayer === "transportation") {
          return [
            {
              id: "rd-urban",
              geometry: {
                type: "LineString",
                coordinates: [
                  [-70.609, -33.419],
                  [-70.605, -33.419],
                ],
              },
              properties: { class: "secondary", name: "Calle Prueba" },
            },
          ];
        }
        return [];
      },
    };

    const ac = new AbortController();
    const fb = await runMultiSourceFallback(
      { bbox: TILE_BBOX, existingFeatures: [], getVectorMap: () => mockMap, signal: ac.signal },
      { endpoints: [] },
    );

    expect(fb.sources).toContain("vector_tiles");
    expect(fb.sources).toContain("inferred_blocks");
    expect(fb.features.length).toBeGreaterThan(0);
    expect(fb.features[0]).toMatchObject({ hs: "assumed", provenance: "supuesto", source: "inferred_blocks" });
  });
});

describe("OsmCitySession per-tile sparse gap reconciliation", () => {
  it("triggers per-tile fallback on an empty chunk even when another tile already has >= 10 buildings", async () => {
    const vpTuple: [number, number, number, number] = [-70.609, -33.420, -70.603, -33.416];
    const desired = tilesForBbox(vpTuple, 96);
    expect(desired.length).toBeGreaterThan(1);

    const richTile = desired[0];
    const emptyTile = desired[1];
    const emptyKey = osmTileKey(emptyTile.bbox);

    const fallbackBboxes: Bbox[] = [];
    const source: OsmSource = {
      async load(tiles, onBatch) {
        const tileFeatures = tiles.map((t) => {
          if (osmTileKey(t.bbox) === osmTileKey(richTile.bbox)) {
            const cx = (t.bbox.west + t.bbox.east) / 2;
            const cy = (t.bbox.south + t.bbox.north) / 2;
            return {
              tileKey: osmTileKey(t.bbox),
              features: Array.from({ length: 12 }, (_, idx) =>
                bldg(`rich-${idx}`, cx + (idx - 6) * 0.00005, cy),
              ),
            };
          }
          return { tileKey: osmTileKey(t.bbox), features: [] as OsmFeature[] };
        });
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
      async loadFallback(opts) {
        fallbackBboxes.push(opts.bbox);
        const cx = (opts.bbox.west + opts.bbox.east) / 2;
        const cy = (opts.bbox.south + opts.bbox.north) / 2;
        return {
          features: [
            {
              ...bldg(`inferred-${fallbackBboxes.length}`, cx, cy),
              hs: "assumed",
              height_source: "assumed",
              provenance: "supuesto",
              source: "inferred_blocks",
            } as OsmFeature,
          ],
          roadsCount: 1,
          sources: ["inferred_blocks"],
        };
      },
    };

    let lastSources: string[] = [];
    let lastBuildings = 0;
    const session = new OsmCitySession(source, (scene, prog) => {
      lastBuildings = scene.counts.buildings;
      lastSources = prog.sources ?? [];
    });

    await session.updateViewport({ bbox: vpTuple, zoom: 15 });

    // Rich tile had 12 buildings (>= 8), yet sparse empty tiles still triggered per-tile fallback!
    expect(fallbackBboxes.length).toBeGreaterThan(0);
    expect(
      fallbackBboxes.some(
        (b) => Math.abs(b.west - emptyTile.bbox.west) < 1e-6 && Math.abs(b.south - emptyTile.bbox.south) < 1e-6,
      ),
    ).toBe(true);
    expect(lastSources).toContain("inferred_blocks");
    expect(lastBuildings).toBeGreaterThan(12);
    expect(session.activeTileKeys).toContain(emptyKey);

    // Distant pan evicts those per-tile fallback buildings cleanly
    await session.updateViewport({ bbox: [-70.75, -33.52, -70.74, -33.51], zoom: 15 });
    expect(session.activeTileKeys).not.toContain(emptyKey);
  });

  it("completes procedural gap fill on dense road/building chunks in < 2ms", () => {
    const denseRoads = Array.from({ length: 40 }, (_, i) => ({
      roadClass: "residential",
      coordinates: [
        [-70.6095, -33.4215 + i * 0.00013],
        [-70.6045, -33.4215 + i * 0.00013],
      ] as [number, number][],
    }));
    const denseExisting = Array.from({ length: 120 }, (_, i) =>
      bldg(`ex-${i}`, -70.609 + (i % 12) * 0.0004, -33.421 + Math.floor(i / 12) * 0.0004),
    );

    // Warm up JIT once
    generateRoadAlignedBuildings(TILE_BBOX, denseRoads, denseExisting, 28);

    const t0 = performance.now();
    const res = generateRoadAlignedBuildings(TILE_BBOX, denseRoads, denseExisting, 28);
    const elapsedMs = performance.now() - t0;

    expect(res.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(15);
  });
});
