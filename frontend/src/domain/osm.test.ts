import { describe, expect, it } from "vitest";
import { ASSUMED_HEIGHT_M, elementToFeature, expandedBbox, featuresFromGeoJson, isTileFresh, osmTileKey, OSM_TILE_TTL_MS, overpassQuery, resolveHeight, spiralTiles } from "./osm";

const bb = expandedBbox([{ lon: -70.6, lat: -33.417 }, { lon: -70.595, lat: -33.41 }], 250)!;

describe("teselas en espiral", () => {
  const tiles = spiralTiles(bb);
  it("cubre la caja sin huecos ni duplicados", () => {
    expect(new Set(tiles.map((t) => t.id)).size).toBe(tiles.length);
    expect(Math.min(...tiles.map((t) => t.bbox.west))).toBeCloseTo(bb.west, 9);
    expect(Math.max(...tiles.map((t) => t.bbox.north))).toBeCloseTo(bb.north, 9);
  });
  it("lo cercano al centro va primero (anillos no decrecientes)", () => {
    for (let i = 1; i < tiles.length; i++) expect(tiles[i].ring).toBeGreaterThanOrEqual(tiles[i - 1].ring);
    expect(tiles[0].ring).toBeLessThanOrEqual(0.5);
  });
  it("respeta el tope de teselas agrandando el lado", () => {
    const big = expandedBbox([{ lon: -70.7, lat: -33.5 }, { lon: -70.5, lat: -33.3 }])!;
    expect(spiralTiles(big, 300, 40).length).toBeLessThanOrEqual(40);
  });
  it("la consulta solo lleva la caja y los tags necesarios", () => {
    const q = overpassQuery(tiles[0].bbox);
    expect(q).toMatch(/^\[out:json\]\[timeout:25\];/);
    expect(q).toContain('way["building"]'); expect(q).toContain('node["natural"="tree"]'); expect(q).toContain("traffic_signals");
  });
});

describe("altura de edificios", () => {
  it("height publicado", () => { expect(resolveHeight({ height: "12.5 m" })).toEqual({ h: 12.5, hs: "height" }); expect(resolveHeight({ height: "8,4" }).h).toBe(8.4); });
  it("niveles × 3,2", () => { const r = resolveHeight({ "building:levels": "5" }); expect(r.hs).toBe("levels"); expect(r.h).toBeCloseTo(16); });
  it("height prevalece sobre niveles", () => { expect(resolveHeight({ height: "30", "building:levels": "5" }).hs).toBe("height"); });
  it("sin tag: supuesto 3 pisos × 3,2 m", () => { expect(resolveHeight({ building: "yes" })).toEqual({ h: ASSUMED_HEIGHT_M, hs: "assumed" }); expect(ASSUMED_HEIGHT_M).toBeCloseTo(9.6); });
  it("valor no numérico cae a supuesto", () => { expect(resolveHeight({ height: "alto" }).hs).toBe("assumed"); });
});

describe("elementos → features", () => {
  const g = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }];
  it("edificio cierra el anillo", () => {
    const f = elementToFeature({ type: "way", id: 7, tags: { building: "yes", "building:levels": "2" }, geometry: g });
    expect(f).toMatchObject({ k: "b", id: "w7", hs: "levels" });
    expect((f as { r: number[] }).r.length).toBe(10);
  });
  it("árbol, semáforo y parque", () => {
    expect(elementToFeature({ type: "node", id: 1, lat: 1, lon: 2, tags: { natural: "tree" } })).toMatchObject({ k: "t", x: 2, y: 1 });
    expect(elementToFeature({ type: "node", id: 2, lat: 1, lon: 2, tags: { highway: "traffic_signals" } })).toMatchObject({ k: "s" });
    expect(elementToFeature({ type: "way", id: 3, tags: { leisure: "park" }, geometry: g })).toMatchObject({ k: "p" });
    expect(elementToFeature({ type: "way", id: 4, tags: { highway: "primary" }, geometry: g })).toBeNull();
  });
  it("respaldo GeoJSON del backend", () => {
    const fs = featuresFromGeoJson({ features: [{ geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { height: 20 } }, { geometry: null }] });
    expect(fs).toHaveLength(1); expect(fs[0]).toMatchObject({ k: "b", h: 20, hs: "height" });
  });
});

describe("caché por tesela", () => {
  it("clave estable por caja y versión", () => { expect(osmTileKey(bb)).toBe(osmTileKey({ ...bb })); expect(osmTileKey(bb).startsWith("v1:")).toBe(true); });
  it("TTL de 7 días", () => {
    const now = 10 * OSM_TILE_TTL_MS;
    expect(isTileFresh(now - 6 * 24 * 3600e3, now)).toBe(true);
    expect(isTileFresh(now - 8 * 24 * 3600e3, now)).toBe(false);
    expect(isTileFresh(Number.NaN, now)).toBe(false);
  });
});
