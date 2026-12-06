import { describe, expect, it } from "vitest";
import { expandedBbox, spiralTiles, type Bbox, type OsmFeature } from "../../domain/osm";
import type { VectorTileQueryLike } from "../../application/osm/ports";
import { loadTiles, type TileProgressBatch } from "./tileLoader";
import { OverpassError } from "./overpassStream";
import { OVERPASS_ENDPOINTS, runMultiSourceFallback } from "./workerOsmSource";
import {
  CENTROID_CELL_DEG,
  extractVectorTileFallback,
  isDuplicateCentroid,
  SPARSE_BUILDING_THRESHOLD,
  SpatialCentroidIndex,
} from "./vectorTileFallback";
import { fetchChileGeoFallback, isChileBbox } from "./chileGeoFallback";

const SANTIAGO_BBOX: Bbox = {
  west: -70.610,
  south: -33.422,
  east: -70.602,
  north: -33.414,
};

function squareCoords(lon: number, lat: number, d = 0.0001): [number, number][][] {
  return [[
    [lon - d, lat - d],
    [lon + d, lat - d],
    [lon + d, lat + d],
    [lon - d, lat + d],
    [lon - d, lat - d],
  ]];
}

function osmBuilding(id: string, lon: number, lat: number): OsmFeature {
  const d = 0.0001;
  return {
    k: "b",
    id,
    r: [lon - d, lat - d, lon + d, lat - d, lon + d, lat + d, lon - d, lat + d, lon - d, lat - d],
    h: 12,
    hs: "height",
  };
}

describe("Source A: Overpass mirror rotation & health", () => {
  it("configures healthy Overpass mirrors", () => {
    expect(OVERPASS_ENDPOINTS.some((u) => u.includes("overpass-api.de"))).toBe(true);
    expect(OVERPASS_ENDPOINTS.some((u) => u.includes("overpass.kumi.systems"))).toBe(true);
    expect(OVERPASS_ENDPOINTS.some((u) => u.includes("maps.mail.ru/osm/tools/overpass"))).toBe(true);
  });

  it("rotates around unhealthy mirrors onto healthy mirrors across tiles", async () => {
    const tiles = spiralTiles(expandedBbox([{ lon: -70.606, lat: -33.418 }], 200)!).slice(0, 4);
    const hits: string[] = [];
    const batches: TileProgressBatch[] = [];
    const ac = new AbortController();

    const res = await loadTiles(
      {
        tiles,
        endpoints: ["https://dead-mirror.example/api", "https://healthy-a.example/api", "https://healthy-b.example/api"],
        signal: ac.signal,
        emit: (b) => batches.push(b),
        concurrency: 1,
        backoffMs: 1,
        batchIntervalMs: 0,
        mirrorCooldownMs: 60_000,
      },
      {
        async fetchTile(tile, endpoint, _signal, onFeature) {
          hits.push(endpoint);
          if (endpoint.includes("dead-mirror")) {
            throw new OverpassError("503", 503, true);
          }
          onFeature({ k: "t", id: `t${tile.id}`, x: -70.606, y: -33.418 });
        },
        sleep: async () => undefined,
        now: () => 10_000,
      },
    );

    expect(res).toEqual({ failed: 0, done: tiles.length });
    // After the dead mirror fails once, remaining tiles skip it during cooldown.
    expect(hits.filter((h) => h.includes("dead-mirror")).length).toBeLessThanOrEqual(2);
    expect(batches.at(-1)?.mirrors?.every((m) => !m.includes("dead-mirror"))).toBe(true);
  });
});

describe("Source B: MapLibre vector tile fallback", () => {
  it("extracts building/building:part & transportation/road with height_source and ~6m centroid dedup", () => {
    const existing: OsmFeature[] = [
      osmBuilding("osm-1", -70.6060, -33.4180),
    ];

    const mockMap: VectorTileQueryLike = {
      getStyle: () => ({ sources: { openmaptiles: { type: "vector" } } }),
      querySourceFeatures(_sourceId, params) {
        if (params?.sourceLayer === "building") {
          return [
            // Duplicate of osm-1 (~2m offset -> must be deduplicated)
            {
              id: "vt-dup",
              geometry: { type: "Polygon", coordinates: squareCoords(-70.60602, -33.41801) },
              properties: { render_height: 18 },
            },
            // Distinct building with explicit render_height -> published
            {
              id: "vt-new-pub",
              geometry: { type: "Polygon", coordinates: squareCoords(-70.6045, -33.4170) },
              properties: { render_height: 24 },
            },
            // Distinct building without height -> assumed 9m
            {
              id: "vt-new-ass",
              geometry: { type: "Polygon", coordinates: squareCoords(-70.6035, -33.4165) },
              properties: {},
            },
          ];
        }
        if (params?.sourceLayer === "building:part") {
          return [
            {
              id: "vt-part-1",
              geometry: { type: "Polygon", coordinates: squareCoords(-70.6050, -33.4190) },
              properties: { height: "14m" },
            },
          ];
        }
        if (params?.sourceLayer === "transportation") {
          return [
            {
              id: "rd-1",
              geometry: { type: "LineString", coordinates: [[-70.608, -33.418], [-70.604, -33.418]] },
              properties: { class: "primary", name: "Av. Providencia" },
            },
          ];
        }
        if (params?.sourceLayer === "road") {
          return [
            {
              id: "rd-2",
              geometry: { type: "LineString", coordinates: [[-70.607, -33.420], [-70.607, -33.415]] },
              properties: { highway: "secondary", name: "Av. Nueva Tajamar" },
            },
          ];
        }
        return [];
      },
    };

    const res = extractVectorTileFallback(mockMap, existing, { bbox: SANTIAGO_BBOX });

    expect(res.deduplicatedCount).toBe(1);
    expect(res.buildings).toHaveLength(3);
    const pub = res.buildings.find((b) => b.id.includes("vt-new-pub"));
    const ass = res.buildings.find((b) => b.id.includes("vt-new-ass"));
    const part = res.buildings.find((b) => b.id.includes("vt-part-1"));
    expect(pub).toMatchObject({ h: 24, height_source: "published", hs: "height", provenance: "publicado" });
    expect(ass).toMatchObject({ h: 9, height_source: "assumed", hs: "assumed", provenance: "supuesto" });
    expect(part).toMatchObject({ h: 14, height_source: "published", hs: "height", provenance: "publicado" });

    expect(res.roads).toHaveLength(2);
    expect(res.roads[0]).toMatchObject({ roadClass: "primary", provenance: "publicado" });
    expect(res.sourceIds).toEqual(["openmaptiles"]);
  });

  it("handles missing or failing querySourceFeatures gracefully (offline style)", () => {
    const brokenMap: VectorTileQueryLike = {
      getStyle: () => ({ sources: {} }),
      querySourceFeatures() {
        throw new Error("source not loaded");
      },
    };
    const res = extractVectorTileFallback(brokenMap, [], { bbox: SANTIAGO_BBOX });
    expect(res.buildings).toEqual([]);
    expect(res.roads).toEqual([]);
  });
});

describe("Source C: Chile public open-data fallback", () => {
  it("detects Chile vs non-Chile bboxes accurately", () => {
    expect(isChileBbox(SANTIAGO_BBOX)).toBe(true);
    expect(isChileBbox({ west: -3.72, south: 40.40, east: -3.68, north: 40.43 })).toBe(false);
  });

  it("queries ArcGIS/GeoJSON endpoints, tags provenance publicado/supuesto, deduplicates, and enforces strict timeout", async () => {
    const existing = [osmBuilding("osm-1", -70.6060, -33.4180)];
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("buildings-ep")) {
        return new Response(
          JSON.stringify({
            type: "FeatureCollection",
            features: [
              // Duplicate centroid -> skipped
              { id: 1, geometry: { type: "Polygon", coordinates: squareCoords(-70.60601, -33.41801) }, properties: { altura: 20 } },
              // Explicit floors -> publicado
              { id: 2, geometry: { type: "Polygon", coordinates: squareCoords(-70.6040, -33.4170) }, properties: { pisos: 4 } },
              // No height -> supuesto 9m
              { id: 3, geometry: { type: "Polygon", coordinates: squareCoords(-70.6030, -33.4160) }, properties: {} },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("upstream down", { status: 503 });
    };

    const res = await fetchChileGeoFallback(SANTIAGO_BBOX, existing, {
      endpoints: [
        { id: "buildings-ep", label: "MINVU Test", url: "https://example.cl/buildings-ep/query", kind: "arcgis" },
        { id: "broken-ep", label: "Broken Test", url: "https://example.cl/broken/query", kind: "arcgis" },
      ],
      fetchFn: mockFetch,
    });

    expect(res.buildings).toHaveLength(2);
    expect(res.buildings[0]).toMatchObject({ height_source: "published", provenance: "publicado" });
    expect(res.buildings[0].h).toBeCloseTo(12.8);
    expect(res.buildings[1]).toMatchObject({ h: 9, height_source: "assumed", provenance: "supuesto" });
    expect(res.activeSources).toEqual(["MINVU Test"]);
    expect(res.errors).toHaveLength(1);
  });

  it("aborts slow endpoints cleanly on strict timeout without throwing", async () => {
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason ?? new Error("aborted")), { once: true });
      });

    const t0 = Date.now();
    const res = await fetchChileGeoFallback(SANTIAGO_BBOX, [], {
      endpoints: [{ id: "slow", label: "Slow", url: "https://example.cl/slow.geojson", kind: "geojson" }],
      timeoutMs: 100,
      fetchFn: hangingFetch,
    });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(res.buildings).toEqual([]);
    expect(res.errors.length).toBe(1);
  });
});

describe("Multi-source fallback trigger (< 8 buildings) & offline resilience", () => {
  it("triggers vector tiles and Chile open data when Overpass is sparse (< 8 buildings)", async () => {
    const sparseOsm = Array.from({ length: SPARSE_BUILDING_THRESHOLD - 3 }, (_, i) =>
      osmBuilding(`osm-${i}`, -70.609 + i * 0.0005, -33.420),
    );
    const mockMap: VectorTileQueryLike = {
      getStyle: () => ({ sources: { openmaptiles: { type: "vector" } } }),
      querySourceFeatures(_s, p) {
        if (p?.sourceLayer === "building") {
          return [{ id: "vt-1", geometry: { type: "Polygon", coordinates: squareCoords(-70.604, -33.416) }, properties: { render_height: 15 } }];
        }
        return [];
      },
    };
    const chileFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          type: "FeatureCollection",
          features: [{ id: "cl-1", geometry: { type: "Polygon", coordinates: squareCoords(-70.603, -33.415) }, properties: {} }],
        }),
        { status: 200 },
      );

    const ac = new AbortController();
    const fb = await runMultiSourceFallback(
      { bbox: SANTIAGO_BBOX, existingFeatures: sparseOsm, getVectorMap: () => mockMap, signal: ac.signal },
      {
        endpoints: [{ id: "cl", label: "CL", url: "https://example.cl/cl.geojson", kind: "geojson" }],
        fetchFn: chileFetch,
      },
    );

    expect(fb.sources).toEqual(["vector_tiles", "chile_open_data"]);
    expect(fb.features).toHaveLength(2);
  });

  it("skips Chile fallback once vector tiles supply enough buildings (>= 8)", async () => {
    let chileCalled = false;
    const mockMap: VectorTileQueryLike = {
      getStyle: () => ({ sources: { openmaptiles: { type: "vector" } } }),
      querySourceFeatures(_s, p) {
        if (p?.sourceLayer !== "building") return [];
        return Array.from({ length: 8 }, (_, i) => ({
          id: `vt-${i}`,
          geometry: { type: "Polygon", coordinates: squareCoords(-70.609 + i * 0.0008, -33.418) },
          properties: {},
        }));
      },
    };
    const ac = new AbortController();
    const fb = await runMultiSourceFallback(
      { bbox: SANTIAGO_BBOX, existingFeatures: [], getVectorMap: () => mockMap, signal: ac.signal },
      {
        endpoints: [{ id: "cl", label: "CL", url: "https://example.cl/cl.geojson", kind: "geojson" }],
        fetchFn: async () => {
          chileCalled = true;
          return new Response("{}", { status: 200 });
        },
      },
    );
    expect(fb.sources).toEqual(["vector_tiles"]);
    expect(fb.features).toHaveLength(8);
    expect(chileCalled).toBe(false);
  });

  it("fails gracefully when both vector tiles and Chile endpoints are offline", async () => {
    const ac = new AbortController();
    const fb = await runMultiSourceFallback(
      { bbox: SANTIAGO_BBOX, existingFeatures: [], getVectorMap: () => null, signal: ac.signal },
      {
        endpoints: [{ id: "cl", label: "CL", url: "https://example.cl/offline.geojson", kind: "geojson" }],
        fetchFn: async () => {
          throw new TypeError("Failed to fetch");
        },
      },
    );
    expect(fb.features).toEqual([]);
    expect(fb.sources).toEqual([]);
  });
});

describe("SpatialCentroidIndex O(N) centroid deduplication", () => {
  it("detects duplicates across cell boundaries via 3x3 neighbor lookup and keeps distant centroids", () => {
    expect(CENTROID_CELL_DEG).toBe(0.00012);
    const index = new SpatialCentroidIndex();
    // Place centroid just inside one cell boundary
    const baseLon = -70.608001;
    const baseLat = -33.418001;
    index.add(baseLon, baseLat);
    expect(index.size).toBe(1);

    // ~2m across the 0.00012 cell boundary -> caught by 3x3 neighbor check
    expect(isDuplicateCentroid(-70.60799, -33.41799, index, 6)).toBe(true);
    // ~25m away -> not a duplicate
    expect(isDuplicateCentroid(-70.6077, -33.4180, index, 6)).toBe(false);
    // Array overload still works for callers passing [number, number][]
    expect(isDuplicateCentroid(-70.60799, -33.41799, [[baseLon, baseLat]], 6)).toBe(true);
  });
});
