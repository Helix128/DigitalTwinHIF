import type { Feature } from "geojson";
import { describe, expect, it } from "vitest";
import {
  BuildingLifecycleAnimator,
  ENTER_DURATION_MS,
  EXIT_DURATION_MS,
  LOD_FAR_M,
  LOD_HORIZON_M,
  LOD_MID_M,
  LOD_NEAR_M,
  applyBuildingLod,
  easeOutExpo,
} from "./buildingLod";

const CENTER = { lon: -70.606, lat: -33.418 };

function makePolyAtOffset(id: string, eastM: number, height: number, extraVertices = false): Feature {
  const cosLat = Math.cos((CENTER.lat * Math.PI) / 180);
  const lon = CENTER.lon + eastM / (111320 * cosLat);
  const lat = CENTER.lat;
  const dLon = 10 / (111320 * cosLat);
  const dLat = 10 / 110540;
  const ring = extraVertices
    ? [
        [lon - dLon, lat - dLat],
        [lon, lat - dLat * 1.2],
        [lon + dLon, lat - dLat],
        [lon + dLon, lat + dLat],
        [lon, lat + dLat * 1.1],
        [lon - dLon, lat + dLat],
        [lon - dLon, lat - dLat],
      ]
    : [
        [lon - dLon, lat - dLat],
        [lon + dLon, lat - dLat],
        [lon + dLon, lat + dLat],
        [lon - dLon, lat + dLat],
        [lon - dLon, lat - dLat],
      ];
  return {
    type: "Feature",
    id,
    geometry: { type: "Polygon", coordinates: [ring] },
    properties: { height },
  };
}

describe("easeOutExpo", () => {
  it("devuelve 0 en <=0, 1 en >=1 y curva monótona cóncava en (0, 1)", () => {
    expect(easeOutExpo(-0.2)).toBe(0);
    expect(easeOutExpo(0)).toBe(0);
    expect(easeOutExpo(1)).toBe(1);
    expect(easeOutExpo(1.5)).toBe(1);

    const quarter = easeOutExpo(0.25);
    const half = easeOutExpo(0.5);
    expect(quarter).toBeGreaterThan(0.8);
    expect(half).toBeGreaterThan(quarter);
    expect(half).toBeLessThan(1);
  });
});

describe("applyBuildingLod", () => {
  it("etiqueta lod_tier=0 sin centro y aplica los 4 tramos de distancia sin depender del zoom", () => {
    const nearSmall = makePolyAtOffset("near-small", 200, 3.5);
    const midSmall = makePolyAtOffset("mid-small", (LOD_NEAR_M + LOD_MID_M) / 2, 4.9);
    const midMed = makePolyAtOffset("mid-med", (LOD_NEAR_M + LOD_MID_M) / 2, 10.0, true);
    const farLow = makePolyAtOffset("far-low", (LOD_MID_M + LOD_FAR_M) / 2, 9.5);
    const farSkyline = makePolyAtOffset("far-skyline", (LOD_MID_M + LOD_FAR_M) / 2, 14.0, true);
    const horizonLow = makePolyAtOffset("horizon-low", (LOD_FAR_M + LOD_HORIZON_M) / 2, 21.0);
    const horizonTower = makePolyAtOffset("horizon-tower", (LOD_FAR_M + LOD_HORIZON_M) / 2, 36.0, true);
    const beyond = makePolyAtOffset("beyond", LOD_HORIZON_M + 80, 60.0);

    const noCenter = applyBuildingLod([nearSmall, beyond]);
    expect(noCenter).toHaveLength(2);
    expect(noCenter[0].properties?.lod_tier).toBe(0);
    expect(noCenter[1].properties?.lod_tier).toBe(0);

    const lod = applyBuildingLod(
      [nearSmall, midSmall, midMed, farLow, farSkyline, horizonLow, horizonTower, beyond],
      CENTER,
    );
    const byId = new Map(lod.map((f) => [String(f.id), f]));

    expect(byId.get("near-small")?.properties?.lod_tier).toBe(0);
    expect(byId.has("mid-small")).toBe(false);
    expect(byId.get("mid-med")?.properties?.lod_tier).toBe(1);
    expect((byId.get("mid-med")?.geometry as GeoJSON.Polygon).coordinates[0]).toHaveLength(7);

    expect(byId.has("far-low")).toBe(false);
    const farBld = byId.get("far-skyline");
    expect(farBld?.properties?.lod_tier).toBe(2);
    const simplifiedFar = (farBld?.geometry as GeoJSON.Polygon).coordinates[0];
    expect(simplifiedFar).toHaveLength(5);
    expect(simplifiedFar[0]).toEqual(simplifiedFar[4]);

    expect(byId.has("horizon-low")).toBe(false);
    const tower = byId.get("horizon-tower");
    expect(tower?.properties?.lod_tier).toBe(3);
    const simplifiedTower = (tower?.geometry as GeoJSON.Polygon).coordinates[0];
    expect(simplifiedTower).toHaveLength(5);
    expect(simplifiedTower[0]).toEqual(simplifiedTower[4]);

    expect(byId.has("beyond")).toBe(false);
  });
});

describe("BuildingLifecycleAnimator", () => {
  it("anima entrada Ease-Out Expo, salida y eliminación permanente al terminar", () => {
    const animator = new BuildingLifecycleAnimator();
    const b1 = makePolyAtOffset("b1", 100, 20);
    const b2 = makePolyAtOffset("b2", 200, 30);

    expect(animator.sync([b1, b2], 0, true)).toBe(true);
    expect(animator.isActive()).toBe(true);

    let fc = animator.toFeatureCollection();
    expect(fc.features.map((f) => f.properties?.render_height)).toEqual([0, 0]);

    expect(animator.step(ENTER_DURATION_MS / 2)).toBe(true);
    fc = animator.toFeatureCollection();
    expect(fc.features[0].properties?.render_height).toBeCloseTo(20 * easeOutExpo(0.5), 5);
    expect(fc.features[1].properties?.render_height).toBeCloseTo(30 * easeOutExpo(0.5), 5);

    expect(animator.step(ENTER_DURATION_MS)).toBe(true);
    expect(animator.isActive()).toBe(false);
    fc = animator.toFeatureCollection();
    expect(fc.features.map((f) => f.properties?.render_height)).toEqual([20, 30]);

    // b2 sale del viewport -> encoge y se elimina al cumplirse EXIT_DURATION_MS.
    expect(animator.sync([b1], 1000, true)).toBe(true);
    expect(animator.isActive()).toBe(true);

    expect(animator.step(1000 + EXIT_DURATION_MS / 2)).toBe(true);
    fc = animator.toFeatureCollection();
    expect(fc.features).toHaveLength(2);
    expect(fc.features[1].properties?.render_height).toBeCloseTo(30 * (1 - easeOutExpo(0.5)), 5);

    expect(animator.step(1000 + EXIT_DURATION_MS)).toBe(true);
    expect(animator.isActive()).toBe(false);
    fc = animator.toFeatureCollection();
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].id).toBe("b1");
  });

  it("revierte suavemente si un edificio vuelve durante la salida y aplica inmediato con animate=false", () => {
    const animator = new BuildingLifecycleAnimator();
    const b1 = makePolyAtOffset("b1", 100, 20);

    animator.sync([b1], 0, false);
    expect(animator.isActive()).toBe(false);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBe(20);

    // Inicia salida y revierte a mitad de camino.
    animator.sync([], 100, true);
    animator.step(100 + EXIT_DURATION_MS * 0.25);
    const scaleMidExit = 1 - easeOutExpo(0.25);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBeCloseTo(20 * scaleMidExit, 5);

    const reenterAt = 100 + EXIT_DURATION_MS * 0.25;
    expect(animator.sync([b1], reenterAt, true)).toBe(true);
    expect(animator.isActive()).toBe(true);

    animator.step(reenterAt + ENTER_DURATION_MS * 0.5);
    const expectedScale = scaleMidExit + (1 - scaleMidExit) * easeOutExpo(0.5);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBeCloseTo(20 * expectedScale, 5);

    animator.step(reenterAt + ENTER_DURATION_MS);
    expect(animator.isActive()).toBe(false);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBe(20);

    // Con animate=false borra inmediatamente al faltar.
    animator.sync([], 2000, false);
    expect(animator.size).toBe(0);
  });
});
