import type { FillExtrusionLayerSpecification, GeoJSONSource, Map as MlMap, StyleImageSource } from "maplibre-gl";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import { ASTRA_PALETTE, MAP } from "../palette";
import { BuildingLifecycleAnimator, applyBuildingLod } from "./buildingLod";
import { createBuildingFacadeImage, type BuildingFacadeVariant } from "./textures";

/** Capas 2.5D nativas de MapLibre: parques (fill), AO/sombras y edificios (fill-extrusion). Los autos/árboles/semáforos van en la capa three. */
export const CITY_SOURCES = {
  buildings: "city-buildings",
  buildingsAnim: "city-buildings-anim",
  parks: "city-parks",
  spill: "city-spill",
} as const;
export const FACADE_IMAGE_IDS = {
  tagged: "building-facade-tagged",
  assumed: "building-facade-assumed",
  "stone-a": "building-facade-stone-a",
  "stone-b": "building-facade-stone-b",
  "stone-c": "building-facade-stone-c",
} as const;
export const CITY_LAYER_IDS = [
  "city-parks-fill",
  "city-buildings-ao-halo",
  "city-buildings-blob-shadow",
  "city-buildings-3d",
  "city-buildings-3d-anim",
  "city-spill-label",
] as const;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const LIGHTWEIGHT_GEOJSON_SOURCE_IDS: ReadonlySet<string> = new Set([
  CITY_SOURCES.buildings,
  CITY_SOURCES.buildingsAnim,
  CITY_SOURCES.parks,
]);

/** Tonos de edificio: alturas con tag (publicado) vs supuestas (más claro y translúcido). Leyenda en ComparisonMap. */
export const BUILDING_TONES = { tagged: MAP.buildingTagged, assumed: MAP.buildingAssumed, park: ASTRA_PALETTE.park } as const;
export const SPILL_LABEL = "Derrame: la fila llega al inicio del tramo";

const FACADE_VARIANTS: readonly BuildingFacadeVariant[] = ["tagged", "assumed", "stone-a", "stone-b", "stone-c"];
const STONE_VARIANTS = ["stone-a", "stone-b", "stone-c"] as const;
const cachedFacades = new Map<BuildingFacadeVariant, StyleImageSource>();

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function firstCoordKey(geometry: Geometry | null | undefined): string {
  if (!geometry) return "";
  if (geometry.type === "Point") return `${geometry.coordinates[0].toFixed(5)},${geometry.coordinates[1].toFixed(5)}`;
  if (geometry.type === "Polygon") {
    const c = geometry.coordinates[0]?.[0];
    return c ? `${c[0].toFixed(5)},${c[1].toFixed(5)}` : "";
  }
  if (geometry.type === "MultiPolygon") {
    const c = geometry.coordinates[0]?.[0]?.[0];
    return c ? `${c[0].toFixed(5)},${c[1].toFixed(5)}` : "";
  }
  return "";
}

type FacadeVariant = BuildingFacadeVariant | "tower";

function resolveFacadeVariant(feature: Feature): FacadeVariant {
  const props = feature.properties;
  if (props?.height_source === "assumed") return "assumed";
  if (Number(props?.height) >= 36) return "tower";
  const idPart = feature.id ?? props?.id;
  const coordPart = firstCoordKey(feature.geometry);
  const key = idPart != null ? `${String(idPart)}:${coordPart}` : coordPart;
  return STONE_VARIANTS[hashString(key) % STONE_VARIANTS.length];
}

export function ensureFacadeImages(map: MlMap): void {
  for (const variant of FACADE_VARIANTS) {
    const id = FACADE_IMAGE_IDS[variant];
    if (!map.hasImage(id)) {
      let img = cachedFacades.get(variant);
      if (!img) {
        img = createBuildingFacadeImage(variant) as StyleImageSource;
        cachedFacades.set(variant, img);
      }
      map.addImage(id, img);
    }
  }
}

function building3dPaint(): NonNullable<FillExtrusionLayerSpecification["paint"]> {
  return {
    "fill-extrusion-height": ["coalesce", ["get", "render_height"], ["get", "height"]],
    "fill-extrusion-base": 0,
    "fill-extrusion-color": [
      "match",
      ["get", "facade_variant"],
      "tower", ASTRA_PALETTE.tower,
      "stone-a", ASTRA_PALETTE.stoneA,
      "stone-b", ASTRA_PALETTE.stoneB,
      "stone-c", ASTRA_PALETTE.stoneC,
      "assumed", MAP.buildingAssumed,
      MAP.buildingTagged,
    ],
    "fill-extrusion-opacity": 1,
    "fill-extrusion-vertical-gradient": true,
  };
}

export function ensureCityLayers(map: MlMap): void {
  ensureFacadeImages(map);
  for (const id of Object.values(CITY_SOURCES)) {
    if (!map.getSource(id)) {
      map.addSource(
        id,
        LIGHTWEIGHT_GEOJSON_SOURCE_IDS.has(id)
          ? { type: "geojson", data: EMPTY, tolerance: 0.8, buffer: 16 }
          : { type: "geojson", data: EMPTY },
      );
    }
  }
  const before = map.getLayer("links-casing") ? "links-casing" : undefined;
  if (!map.getLayer("city-parks-fill")) {
    map.addLayer({ id: "city-parks-fill", type: "fill", source: CITY_SOURCES.parks, paint: { "fill-color": ASTRA_PALETTE.park, "fill-opacity": 0.58 } }, before);
  }
  if (!map.getLayer("city-buildings-ao-halo")) {
    map.addLayer({
      id: "city-buildings-ao-halo", type: "line", source: CITY_SOURCES.buildings,
      filter: ["<", ["coalesce", ["get", "lod_tier"], 0], 3],
      paint: {
        "line-color": "#050709",
        "line-blur": 9,
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 3, 15, 6, 17, 10],
        "line-opacity": ["match", ["coalesce", ["get", "lod_tier"], 0], 0, 0.28, 1, 0.15, 2, 0.07, 0],
      },
    }, before);
  }
  if (!map.getLayer("city-buildings-blob-shadow")) {
    map.addLayer({
      id: "city-buildings-blob-shadow", type: "fill", source: CITY_SOURCES.buildings,
      filter: ["<", ["coalesce", ["get", "lod_tier"], 0], 3],
      paint: {
        "fill-color": "#050709",
        "fill-translate": [0, 0],
        "fill-opacity": [
          "*",
          ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], ["get", "height"], 0], 0, 0, 3, 0.14, 18, 0.28, 45, 0.38],
          ["match", ["coalesce", ["get", "lod_tier"], 0], 0, 1, 1, 0.55, 2, 0.25, 0],
        ],
      },
    }, before);
  }
  if (!map.getLayer("city-buildings-3d")) {
    map.addLayer({
      id: "city-buildings-3d",
      type: "fill-extrusion",
      source: CITY_SOURCES.buildings,
      paint: building3dPaint(),
    }, before);
  }
  if (!map.getLayer("city-buildings-3d-anim")) {
    map.addLayer({
      id: "city-buildings-3d-anim",
      type: "fill-extrusion",
      source: CITY_SOURCES.buildingsAnim,
      paint: building3dPaint(),
    }, before);
  }
  // Rótulo del derrame del instante (solo si el estilo trae glifos; el respaldo offline no los tiene).
  if (!map.getLayer("city-spill-label") && map.getStyle()?.glyphs) {
    map.addLayer({
      id: "city-spill-label", type: "symbol", source: CITY_SOURCES.spill,
      layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Regular"], "text-size": 12, "text-anchor": "bottom", "text-offset": [0, -0.6], "text-allow-overlap": true, "text-pitch-alignment": "viewport" },
      paint: { "text-color": MAP.basalt, "text-halo-color": MAP.travertine, "text-halo-width": 1.6 },
    });
  }
}

const ANIM_STEP_MS = 50;
const preparedBuildingsCache = new WeakMap<FeatureCollection, { centerKey: string; features: Feature[] }>();
const mapAnimators = new WeakMap<MlMap, BuildingLifecycleAnimator>();
const lastParksByMap = new WeakMap<MlMap, FeatureCollection>();
const activeMaps = new Set<MlMap>();
let sharedRaf: number | null = null;
let lastSharedTick = 0;

function getMapAnimator(map: MlMap): BuildingLifecycleAnimator {
  let animator = mapAnimators.get(map);
  if (!animator) {
    animator = new BuildingLifecycleAnimator();
    mapAnimators.set(map, animator);
  }
  return animator;
}

function prepareBuildings(buildings: FeatureCollection, center?: { lon: number; lat: number }, zoom?: number): Feature[] {
  const zoomBucket = Math.round((zoom ?? 16) * 2) / 2;
  const centerKey = `${center ? `${center.lon.toFixed(4)},${center.lat.toFixed(4)}` : "none"}:z${zoomBucket}`;
  const cached = preparedBuildingsCache.get(buildings);
  if (cached && cached.centerKey === centerKey) return cached.features;

  const enrichedFeatures = buildings.features.map((feature) => ({
    ...feature,
    properties: {
      ...(feature.properties ?? {}),
      facade_variant: resolveFacadeVariant(feature),
    },
  }));
  const features = applyBuildingLod(enrichedFeatures, center, zoom);
  preparedBuildingsCache.set(buildings, { centerKey, features });
  return features;
}

function stopSharedRafIfIdle(): void {
  if (activeMaps.size === 0 && sharedRaf !== null) {
    if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(sharedRaf);
    sharedRaf = null;
  }
}

function sharedTick(ts: number): void {
  sharedRaf = null;
  if (activeMaps.size === 0) return;

  if (ts - lastSharedTick >= ANIM_STEP_MS) {
    lastSharedTick = ts;
    for (const map of Array.from(activeMaps)) {
      const srcSettled = map.getSource(CITY_SOURCES.buildings) as GeoJSONSource | undefined;
      const srcAnim = map.getSource(CITY_SOURCES.buildingsAnim) as GeoJSONSource | undefined;
      const animator = mapAnimators.get(map);
      if ((!srcSettled && !srcAnim) || !animator) {
        animator?.clear();
        activeMaps.delete(map);
        continue;
      }
      if (animator.step(ts)) {
        const { settled, animating, settledChanged } = animator.splitFeatureCollections();
        if (settledChanged) {
          srcSettled?.setData(settled);
        }
        srcAnim?.setData(animating);
        if (map.getLayer("city-buildings-3d-anim")) {
          map.setPaintProperty?.("city-buildings-3d-anim", "fill-extrusion-opacity", animator.lodFadeOpacity());
        }
      }
      if (!animator.isActive()) {
        activeMaps.delete(map);
      }
    }
  }

  if (activeMaps.size > 0 && typeof requestAnimationFrame === "function") {
    sharedRaf = requestAnimationFrame(sharedTick);
  }
}

function ensureSharedRaf(now: number): void {
  if (activeMaps.size === 0 || typeof requestAnimationFrame !== "function") return;
  if (sharedRaf === null) {
    lastSharedTick = now;
    sharedRaf = requestAnimationFrame(sharedTick);
  }
}

export function removeCityLayers(map: MlMap): void {
  activeMaps.delete(map);
  mapAnimators.get(map)?.clear();
  lastParksByMap.delete(map);
  stopSharedRafIfIdle();
  for (const id of CITY_LAYER_IDS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of Object.values(CITY_SOURCES)) if (map.getSource(id)) map.removeSource(id);
}

export function setCityData(
  map: MlMap,
  buildings: FeatureCollection,
  parks: FeatureCollection,
  opts?: { center?: { lon: number; lat: number }; zoom?: number; animate?: boolean },
): void {
  ensureFacadeImages(map);
  const lodFeatures = prepareBuildings(buildings, opts?.center, opts?.zoom);

  const animator = getMapAnimator(map);
  const animate = opts?.animate ?? false;
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (!animate) {
    activeMaps.delete(map);
    stopSharedRafIfIdle();
  }

  animator.sync(lodFeatures, now, animate);
  const { settled, animating, settledChanged } = animator.splitFeatureCollections();
  if (settledChanged) {
    (map.getSource(CITY_SOURCES.buildings) as GeoJSONSource | undefined)?.setData(settled);
  }
  (map.getSource(CITY_SOURCES.buildingsAnim) as GeoJSONSource | undefined)?.setData(animating);
  if (map.getLayer("city-buildings-3d-anim")) {
    map.setPaintProperty?.("city-buildings-3d-anim", "fill-extrusion-opacity", animator.lodFadeOpacity());
  }

  if (lastParksByMap.get(map) !== parks) {
    (map.getSource(CITY_SOURCES.parks) as GeoJSONSource | undefined)?.setData(parks);
    lastParksByMap.set(map, parks);
  }

  if (animate && animator.isActive()) {
    activeMaps.add(map);
    ensureSharedRaf(now);
  } else {
    activeMaps.delete(map);
    stopSharedRafIfIdle();
  }
}

export function setSpillPoints(map: MlMap, points: { lon: number; lat: number }[]): void {
  (map.getSource(CITY_SOURCES.spill) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: points.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { label: SPILL_LABEL } })),
  });
}
