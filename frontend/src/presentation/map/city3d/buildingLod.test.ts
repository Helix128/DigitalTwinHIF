import type { Feature, FeatureCollection } from "geojson";
import type { Map as MlMap } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import {
  BuildingLifecycleAnimator,
  ENTER_DURATION_MS,
  EXIT_DURATION_MS,
  LOD_FAR_M,
  LOD_HORIZON_M,
  LOD_MID_M,
  LOD_TRANSITION_MS,
  MAX_ANIMATING_BUILDINGS,
  applyBuildingLod,
  easeOutExpo,
} from "./buildingLod";
import { CITY_SOURCES, ensureCityLayers, removeCityLayers, setCityData } from "./extrusion";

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
  it("etiqueta lod_tier=0 sin centro y aplica los 4 tramos de distancia en zoom 16", () => {
    const nearSmall = makePolyAtOffset("near-small", 200, 3.5);
    // makePolyAtOffset tiene huella 20x20m (~28.3m, tolerancia ~1.57x) -> escalar distancias para probar los 4 tramos.
    const midSmall = makePolyAtOffset("mid-small", 800, 4.9);
    const midMed = makePolyAtOffset("mid-med", 800, 10.0, true);
    const farLow = makePolyAtOffset("far-low", 1450, 9.5);
    const farSkyline = makePolyAtOffset("far-skyline", 1450, 14.0, true);
    const horizonLow = makePolyAtOffset("horizon-low", 2250, 17.5);
    const horizonTower = makePolyAtOffset("horizon-tower", 2250, 18.5);
    const beyond = makePolyAtOffset("beyond", LOD_HORIZON_M + 80, 60.0);

    const noCenter = applyBuildingLod([nearSmall, beyond]);
    expect(noCenter).toHaveLength(2);
    expect(noCenter[0].properties?.lod_tier).toBe(0);
    expect(noCenter[1].properties?.lod_tier).toBe(0);

    const lod = applyBuildingLod(
      [nearSmall, midSmall, midMed, farLow, farSkyline, horizonLow, horizonTower, beyond],
      CENTER,
      16,
    );
    const byId = new Map(lod.map((f) => [String(f.id), f]));

    expect(byId.get("near-small")?.properties?.lod_tier).toBe(0);
    expect(byId.has("mid-small")).toBe(false);
    expect(byId.get("mid-med")?.properties?.lod_tier).toBe(1);
    expect((byId.get("mid-med")?.geometry as GeoJSON.Polygon).coordinates[0]).toHaveLength(7);

    expect(byId.has("far-low")).toBe(false);
    const farBld = lod.find((f) => f.properties?.lod_tier === 2);
    expect(farBld).toBeDefined();
    expect(String(farBld?.id)).toMatch(/^cluster:2:\d+:-?\d+:-?\d+/);
    const simplifiedFar = (farBld?.geometry as GeoJSON.Polygon).coordinates[0];
    expect(simplifiedFar).toHaveLength(5);
    expect(simplifiedFar[0]).toEqual(simplifiedFar[4]);

    expect(byId.has("horizon-low")).toBe(false);
    const tower = lod.find((f) => f.properties?.lod_tier === 3);
    expect(tower).toBeDefined();
    expect(String(tower?.id)).toMatch(/^cluster:3:\d+:-?\d+:-?\d+/);
    const simplifiedTower = (tower?.geometry as GeoJSON.Polygon).coordinates[0];
    expect(simplifiedTower).toHaveLength(5);
    expect(simplifiedTower[0]).toEqual(simplifiedTower[4]);

    expect(byId.has("beyond")).toBe(false);
  });

  it("ajusta agresivamente los anillos internos por zoom manteniendo fijo el horizonte de 2300 m", () => {
    // zoom 14 -> zoomScale clamped a 0.30 -> near=96m, mid=204m, far=405m, horizon=2300m (ponderado por tamaño del edificio).
    const b200 = makePolyAtOffset("b200", 200, 8.0, true);
    const b450 = makePolyAtOffset("b450", 450, 12.0, true);
    const b900 = makePolyAtOffset("b900", 900, 20.0, true);
    const b2100 = makePolyAtOffset("b2100", 2100, 20.0, true);

    const lod14 = applyBuildingLod([b200, b450, b900, b2100], CENTER, 14);
    const byId = new Map(lod14.map((f) => [String(f.id), f]));

    expect(byId.get("b200")?.properties?.lod_tier).toBe(1);
    const tier2 = lod14.filter((f) => f.properties?.lod_tier === 2);
    const tier3 = lod14.filter((f) => f.properties?.lod_tier === 3);
    expect(tier2).toHaveLength(1);
    expect(tier3).toHaveLength(2);
  });

  it("otorga mayor tolerancia LoD a edificios grandes/altos que a casas chicas a la misma distancia", () => {
    const cosLat = Math.cos((CENTER.lat * Math.PI) / 180);
    const lon600 = CENTER.lon + 600 / (111320 * cosLat);
    const smallD = 0.00004; // ~8m huella -> sizeTolerance=0.75 -> effectiveDist=800m (Tier 2)
    const bigD = 0.0002; // ~40m huella + 80m altura -> sizeTolerance=4.0 -> effectiveDist=150m (Tier 0)
    const smallHouse: Feature = {
      type: "Feature",
      id: "small-house",
      geometry: {
        type: "Polygon",
        coordinates: [[[lon600 - smallD, CENTER.lat - smallD], [lon600 + smallD, CENTER.lat - smallD], [lon600 + smallD, CENTER.lat + smallD], [lon600 - smallD, CENTER.lat + smallD], [lon600 - smallD, CENTER.lat - smallD]]],
      },
      properties: { height: 10 },
    };
    const bigTower: Feature = {
      type: "Feature",
      id: "big-tower",
      geometry: {
        type: "Polygon",
        coordinates: [[[lon600 - bigD, CENTER.lat - bigD], [lon600 + bigD, CENTER.lat - bigD], [lon600 + bigD, CENTER.lat + bigD], [lon600 - bigD, CENTER.lat + bigD], [lon600 - bigD, CENTER.lat - bigD]]],
      },
      properties: { height: 80 },
    };

    const lod = applyBuildingLod([smallHouse, bigTower], CENTER, 16);
    const tower = lod.find((f) => f.id === "big-tower");
    const houseCluster = lod.find((f) => f.properties?.lod_tier === 2);
    expect(tower?.properties?.lod_tier).toBe(0);
    expect(houseCluster).toBeDefined();
  });

  it("une edificios contiguos (<=7.5m) con altura ponderada por área y preserva calles (>=12m sin unir)", () => {
    const cosLat = Math.cos((CENTER.lat * Math.PI) / 180);
    const makeBox = (id: string, eastM: number, halfWidthM: number, height: number, facade_variant: string): Feature => {
      const cLon = CENTER.lon + eastM / (111320 * cosLat);
      const dLon = halfWidthM / (111320 * cosLat);
      const dLat = halfWidthM / 110540;
      return {
        type: "Feature",
        id,
        geometry: {
          type: "Polygon",
          coordinates: [[[cLon - dLon, CENTER.lat - dLat], [cLon + dLon, CENTER.lat - dLat], [cLon + dLon, CENTER.lat + dLat], [cLon - dLon, CENTER.lat + dLat], [cLon - dLon, CENTER.lat - dLat]]],
        },
        properties: { height, facade_variant },
      };
    };

    // f1 (6x6m, h=12) y f2 (12x12m, h=18) separados por hueco de 4m (misma manzana, ambos Tier 2) -> deben unirse.
    // f3 (8x8m, h=15) separado por calle de 16m -> NO debe unirse.
    const f1 = makeBox("far-a", 950, 3, 12, "stone-a");
    const f2 = makeBox("far-b", 963, 6, 18, "stone-c"); // gap = (963-6) - (950+3) = 4m <= 7.5m
    const f3 = makeBox("far-across-street", 989, 4, 15, "stone-b"); // gap = (989-4) - (963+6) = 16m > 7.5m

    // h1 y h2 en Tier 3 contiguos (gap = 4m, banda 20..44m) -> deben unirse con altura promedio ponderada.
    const h1 = makeBox("hor-a", 1950, 3, 22, "stone-b");
    const h2 = makeBox("hor-b", 1963, 6, 26, "tower"); // gap = 4m

    const lod = applyBuildingLod([f1, f2, f3, h1, h2], CENTER, 16);
    const tier2 = lod.filter((f) => f.properties?.lod_tier === 2);
    const tier3 = lod.filter((f) => f.properties?.lod_tier === 3);

    expect(tier2).toHaveLength(2); // (f1+f2) unido + f3 separado al otro lado de la calle
    expect(tier3).toHaveLength(1); // (h1+h2) unido

    const merged2 = tier2.find((f) => Number(f.properties?.height) !== 15)!;
    // Altura ponderada por área: (36*12 + 144*18) / 180 = 16.8 (ni min 12 ni max 18)
    expect(merged2.properties?.height).toBeCloseTo(16.8, 1);
    expect(merged2.properties?.facade_variant).toBe("stone-c");
    expect((merged2.geometry as GeoJSON.Polygon).coordinates[0]).toHaveLength(5);

    // (36*22 + 144*26) / 180 = 25.2
    expect(tier3[0].properties?.height).toBeCloseTo(25.2, 1);
    expect(tier3[0].properties?.facade_variant).toBe("tower");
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

  it("reutiliza exactamente la referencia Feature de edificios settled entre llamadas toFeatureCollection", () => {
    const animator = new BuildingLifecycleAnimator();
    const b1 = makePolyAtOffset("b1", 100, 20);
    const b2 = makePolyAtOffset("b2", 200, 30);

    animator.sync([b1, b2], 0, false);
    const fc1 = animator.toFeatureCollection();
    const fc2 = animator.toFeatureCollection();

    expect(fc1.features[0]).toBe(fc2.features[0]);
    expect(fc1.features[1]).toBe(fc2.features[1]);

    // Tras completar entrada con animate=true también reutiliza settledFeature.
    animator.clear();
    animator.sync([b1], 0, true);
    const enteringFc1 = animator.toFeatureCollection();
    animator.step(ENTER_DURATION_MS * 0.5);
    const enteringFc2 = animator.toFeatureCollection();
    expect(enteringFc1.features[0]).not.toBe(enteringFc2.features[0]);

    animator.step(ENTER_DURATION_MS);
    const settledFc1 = animator.toFeatureCollection();
    const settledFc2 = animator.toFeatureCollection();
    expect(settledFc1.features[0]).toBe(settledFc2.features[0]);
  });

  it("ejecuta fade de opacidad easeOutExpo 0.25 -> 1.0 en 240ms sin escalar Y cuando cambia lod_tier", () => {
    const animator = new BuildingLifecycleAnimator();
    const base = makePolyAtOffset("b-lod", 150, 20);
    const tier0 = { ...base, properties: { ...(base.properties ?? {}), lod_tier: 0 } };
    const tier1 = { ...base, properties: { ...(base.properties ?? {}), lod_tier: 1 } };

    animator.sync([tier0], 0, false);
    expect(animator.isActive()).toBe(false);
    expect(animator.lodFadeOpacity()).toBe(1);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBe(20);

    expect(animator.sync([tier1], 1000, true)).toBe(true);
    expect(animator.isActive()).toBe(true);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBe(20);
    expect(animator.lodFadeOpacity()).toBeCloseTo(0.25, 5);

    animator.step(1000 + LOD_TRANSITION_MS * 0.5);
    const midExpected = 0.25 + 0.75 * easeOutExpo(0.5);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBe(20);
    expect(animator.lodFadeOpacity()).toBeCloseTo(midExpected, 5);

    animator.step(1000 + LOD_TRANSITION_MS);
    expect(animator.isActive()).toBe(false);
    expect(animator.lodFadeOpacity()).toBe(1);
    expect(animator.toFeatureCollection().features[0].properties?.render_height).toBe(20);
  });

  it("splitFeatureCollections separa settled de animating y solo marca settledChanged al cambiar settled", () => {
    const animator = new BuildingLifecycleAnimator();
    const b1 = makePolyAtOffset("s1", 100, 20);
    const b2 = makePolyAtOffset("s2", 200, 30);

    // Carga inicial animada: nada asentado todavía.
    animator.sync([b1], 0, true);
    const split0 = animator.splitFeatureCollections();
    expect(split0.settledChanged).toBe(false);
    expect(split0.settled.features).toHaveLength(0);
    expect(split0.animating.features).toHaveLength(1);

    // Tick intermedio: sigue animando sin ensuciar settled.
    animator.step(ENTER_DURATION_MS / 2);
    const splitMid = animator.splitFeatureCollections();
    expect(splitMid.settledChanged).toBe(false);
    expect(splitMid.settled.features).toHaveLength(0);
    expect(splitMid.animating.features).toHaveLength(1);

    // Al completar entrada: settledChanged=true y animating queda vacío.
    animator.step(ENTER_DURATION_MS);
    const splitDone = animator.splitFeatureCollections();
    expect(splitDone.settledChanged).toBe(true);
    expect(splitDone.settled.features).toHaveLength(1);
    expect(splitDone.animating.features).toHaveLength(0);

    // Llamada posterior sin cambios: settledChanged=false y misma referencia.
    const splitIdle = animator.splitFeatureCollections();
    expect(splitIdle.settledChanged).toBe(false);
    expect(splitIdle.settled).toBe(splitDone.settled);

    // Nuevo edificio entrando no ensucia settled hasta asentarse.
    animator.sync([b1, b2], 1000, true);
    const splitAdd = animator.splitFeatureCollections();
    expect(splitAdd.settledChanged).toBe(false);
    expect(splitAdd.settled.features).toHaveLength(1);
    expect(splitAdd.animating.features).toHaveLength(1);

    // Al asentarse b2, settledChanged=true con ambos edificios.
    animator.step(1000 + ENTER_DURATION_MS);
    const splitSettledBoth = animator.splitFeatureCollections();
    expect(splitSettledBoth.settledChanged).toBe(true);
    expect(splitSettledBoth.settled.features).toHaveLength(2);

    // Eliminación de edificio asentado sin animación sí ensucia settled.
    animator.sync([b1], 2000, false);
    const splitRemove = animator.splitFeatureCollections();
    expect(splitRemove.settledChanged).toBe(true);
    expect(splitRemove.settled.features).toHaveLength(1);
    expect(splitRemove.animating.features).toHaveLength(0);
  });

  it("limita edificios animados simultáneos por lote a MAX_ANIMATING_BUILDINGS (120) y asienta el resto de inmediato", () => {
    const animator = new BuildingLifecycleAnimator();
    const bulk: Feature[] = [];
    for (let i = 0; i < MAX_ANIMATING_BUILDINGS + 35; i++) {
      bulk.push(makePolyAtOffset(`bulk-${i}`, 50 + i * 2, 15));
    }

    animator.sync(bulk, 0, true);
    const split = animator.splitFeatureCollections();
    expect(split.animating.features).toHaveLength(MAX_ANIMATING_BUILDINGS);
    expect(split.settled.features).toHaveLength(35);
    expect(split.settledChanged).toBe(true);
  });
});

describe("extrusion: caché compartida entre mapas Base y Propuesta", () => {
  function mockMap() {
    const images = new Map<string, unknown>();
    const layers = new Map<string, Record<string, unknown>>();
    const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();

    const map = {
      hasImage: vi.fn((id: string) => images.has(id)),
      addImage: vi.fn((id: string, img: unknown) => {
        images.set(id, img);
      }),
      getSource: vi.fn((id: string) => sources.get(id)),
      addSource: vi.fn((id: string) => {
        sources.set(id, { setData: vi.fn() });
      }),
      removeSource: vi.fn((id: string) => {
        sources.delete(id);
      }),
      getLayer: vi.fn((id: string) => layers.get(id)),
      addLayer: vi.fn((spec: { id: string } & Record<string, unknown>) => {
        layers.set(spec.id, spec);
      }),
      removeLayer: vi.fn((id: string) => {
        layers.delete(id);
      }),
      getStyle: vi.fn(() => ({ glyphs: "local" })),
    } as unknown as MlMap;

    return { map, sources };
  }

  it("comparte preparación de fachadas y LoD cuando dos mapas reciben la misma referencia y centro", () => {
    const m1 = mockMap();
    const m2 = mockMap();
    ensureCityLayers(m1.map);
    ensureCityLayers(m2.map);

    const farSkyline = makePolyAtOffset("skyline-far", (LOD_MID_M + LOD_FAR_M) / 2, 20, true);
    const buildings: FeatureCollection = { type: "FeatureCollection", features: [farSkyline] };
    const parks: FeatureCollection = { type: "FeatureCollection", features: [] };

    setCityData(m1.map, buildings, parks, { center: CENTER, animate: false });
    setCityData(m2.map, buildings, parks, { center: CENTER, animate: false });

    const passed1 = m1.sources.get(CITY_SOURCES.buildings)!.setData.mock.calls[0][0] as FeatureCollection;
    const passed2 = m2.sources.get(CITY_SOURCES.buildings)!.setData.mock.calls[0][0] as FeatureCollection;

    expect(passed1.features).toHaveLength(1);
    expect(passed1.features[0].geometry).toBe(passed2.features[0].geometry);
    expect(passed1.features[0].properties?.facade_variant).toBe(passed2.features[0].properties?.facade_variant);

    removeCityLayers(m1.map);
    removeCityLayers(m2.map);
  });

  it("usa un único ticker RAF compartido a 50ms para múltiples mapas y se detiene al asentarse", () => {
    const callbacks = new Map<number, FrameRequestCallback>();
    let nextId = 1;
    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    });
    const cafSpy = vi.fn((id: number) => {
      callbacks.delete(id);
    });
    vi.stubGlobal("requestAnimationFrame", rafSpy);
    vi.stubGlobal("cancelAnimationFrame", cafSpy);

    try {
      const m1 = mockMap();
      const m2 = mockMap();
      ensureCityLayers(m1.map);
      ensureCityLayers(m2.map);

      const b = makePolyAtOffset("b-anim", 100, 25);
      const buildings: FeatureCollection = { type: "FeatureCollection", features: [b] };
      const parks: FeatureCollection = { type: "FeatureCollection", features: [] };

      const t0 = performance.now();
      setCityData(m1.map, buildings, parks, { center: CENTER, animate: true });
      setCityData(m2.map, buildings, parks, { center: CENTER, animate: true });

      // Solo un RAF compartido para ambos mapas.
      expect(rafSpy).toHaveBeenCalledTimes(1);

      const settledSrc1 = m1.sources.get(CITY_SOURCES.buildings)!.setData;
      const settledSrc2 = m2.sources.get(CITY_SOURCES.buildings)!.setData;
      const animSrc1 = m1.sources.get(CITY_SOURCES.buildingsAnim)!.setData;
      const animSrc2 = m2.sources.get(CITY_SOURCES.buildingsAnim)!.setData;
      expect(settledSrc1).toHaveBeenCalledTimes(0);
      expect(settledSrc2).toHaveBeenCalledTimes(0);
      expect(animSrc1).toHaveBeenCalledTimes(1);
      expect(animSrc2).toHaveBeenCalledTimes(1);

      // Tick antes de 50ms no empuja datos nuevos.
      const firstEntry = Array.from(callbacks.entries())[0];
      callbacks.delete(firstEntry[0]);
      firstEntry[1](t0 + 20);
      expect(settledSrc1).toHaveBeenCalledTimes(0);
      expect(settledSrc2).toHaveBeenCalledTimes(0);
      expect(animSrc1).toHaveBeenCalledTimes(1);
      expect(animSrc2).toHaveBeenCalledTimes(1);
      expect(callbacks.size).toBe(1);

      // Tick >= 50ms avanza ambos mapas solo por buildingsAnim (0 re-triangulación de settled).
      const midEntry = Array.from(callbacks.entries())[0];
      callbacks.delete(midEntry[0]);
      midEntry[1](t0 + 60);
      expect(settledSrc1).toHaveBeenCalledTimes(0);
      expect(settledSrc2).toHaveBeenCalledTimes(0);
      expect(animSrc1).toHaveBeenCalledTimes(2);
      expect(animSrc2).toHaveBeenCalledTimes(2);
      expect(callbacks.size).toBe(1);

      // Tick pasado ENTER_DURATION_MS asienta en buildings, limpia buildingsAnim y detiene el ticker.
      const endEntry = Array.from(callbacks.entries())[0];
      callbacks.delete(endEntry[0]);
      endEntry[1](t0 + ENTER_DURATION_MS + 100);
      expect(settledSrc1).toHaveBeenCalledTimes(1);
      expect(settledSrc2).toHaveBeenCalledTimes(1);
      expect(animSrc1).toHaveBeenCalledTimes(3);
      expect(animSrc2).toHaveBeenCalledTimes(3);
      expect(callbacks.size).toBe(0);

      removeCityLayers(m1.map);
      removeCityLayers(m2.map);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("omite setData de parks cuando la referencia FeatureCollection no cambia", () => {
    const m = mockMap();
    ensureCityLayers(m.map);

    const buildings: FeatureCollection = { type: "FeatureCollection", features: [makePolyAtOffset("b-p", 100, 15)] };
    const parks1: FeatureCollection = { type: "FeatureCollection", features: [] };
    const parks2: FeatureCollection = { type: "FeatureCollection", features: [] };

    setCityData(m.map, buildings, parks1, { center: CENTER, animate: false });
    setCityData(m.map, buildings, parks1, { center: CENTER, animate: false });

    const parksSetData = m.sources.get(CITY_SOURCES.parks)!.setData;
    expect(parksSetData).toHaveBeenCalledTimes(1);

    setCityData(m.map, buildings, parks2, { center: CENTER, animate: false });
    expect(parksSetData).toHaveBeenCalledTimes(2);

    removeCityLayers(m.map);
  });
});
