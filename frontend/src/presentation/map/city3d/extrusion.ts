import type { GeoJSONSource, Map as MlMap, StyleImageSource } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { MAP } from "../palette";
import { createBuildingFacadeImage } from "./textures";

/** Capas 2.5D nativas de MapLibre: parques (fill), AO/sombras y edificios (fill-extrusion). Los autos/árboles/semáforos van en la capa three. */
export const CITY_SOURCES = { buildings: "city-buildings", parks: "city-parks", spill: "city-spill" } as const;
export const FACADE_IMAGE_IDS = { tagged: "building-facade-tagged", assumed: "building-facade-assumed" } as const;
export const CITY_LAYER_IDS = [
  "city-parks-fill",
  "city-buildings-ao-halo",
  "city-buildings-blob-shadow",
  "city-buildings-3d",
  "city-spill-label",
] as const;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Tonos de edificio: alturas con tag (publicado) vs supuestas (más claro y translúcido). Leyenda en ComparisonMap. */
export const BUILDING_TONES = { tagged: MAP.buildingTagged, assumed: MAP.buildingAssumed, park: MAP.park } as const;
export const SPILL_LABEL = "Derrame: la fila llega al inicio del tramo";

let cachedTaggedFacade: StyleImageSource | null = null;
let cachedAssumedFacade: StyleImageSource | null = null;

export function ensureFacadeImages(map: MlMap): void {
  if (!map.hasImage(FACADE_IMAGE_IDS.tagged)) {
    cachedTaggedFacade ??= createBuildingFacadeImage("tagged") as StyleImageSource;
    map.addImage(FACADE_IMAGE_IDS.tagged, cachedTaggedFacade);
  }
  if (!map.hasImage(FACADE_IMAGE_IDS.assumed)) {
    cachedAssumedFacade ??= createBuildingFacadeImage("assumed") as StyleImageSource;
    map.addImage(FACADE_IMAGE_IDS.assumed, cachedAssumedFacade);
  }
}

export function ensureCityLayers(map: MlMap): void {
  ensureFacadeImages(map);
  for (const id of Object.values(CITY_SOURCES)) if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
  const before = map.getLayer("links-casing") ? "links-casing" : undefined;
  if (!map.getLayer("city-parks-fill")) {
    map.addLayer({ id: "city-parks-fill", type: "fill", source: CITY_SOURCES.parks, paint: { "fill-color": BUILDING_TONES.park, "fill-opacity": 0.5 } }, before);
  }
  if (!map.getLayer("city-buildings-ao-halo")) {
    map.addLayer({
      id: "city-buildings-ao-halo", type: "line", source: CITY_SOURCES.buildings, minzoom: 13.5,
      paint: { "line-color": "#050709", "line-blur": 5, "line-width": 6, "line-opacity": 0.32 },
    }, before);
  }
  if (!map.getLayer("city-buildings-blob-shadow")) {
    map.addLayer({
      id: "city-buildings-blob-shadow", type: "fill", source: CITY_SOURCES.buildings, minzoom: 13.5,
      paint: {
        "fill-color": "#050709",
        "fill-translate": [4, 5],
        "fill-opacity": ["interpolate", ["linear"], ["coalesce", ["get", "height"], 9], 3, 0.14, 18, 0.28, 45, 0.38],
      },
    }, before);
  }
  if (!map.getLayer("city-buildings-3d")) {
    map.addLayer({
      id: "city-buildings-3d", type: "fill-extrusion", source: CITY_SOURCES.buildings, minzoom: 13.5,
      paint: {
        "fill-extrusion-height": ["get", "height"], "fill-extrusion-base": 0,
        "fill-extrusion-pattern": ["match", ["get", "height_source"], "assumed", FACADE_IMAGE_IDS.assumed, FACADE_IMAGE_IDS.tagged],
        "fill-extrusion-opacity": ["match", ["get", "height_source"], "assumed", 0.78, 0.92],
        "fill-extrusion-vertical-gradient": true,
      },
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

export function removeCityLayers(map: MlMap): void {
  for (const id of CITY_LAYER_IDS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of Object.values(CITY_SOURCES)) if (map.getSource(id)) map.removeSource(id);
}

export function setCityData(map: MlMap, buildings: FeatureCollection, parks: FeatureCollection): void {
  ensureFacadeImages(map);
  (map.getSource(CITY_SOURCES.buildings) as GeoJSONSource | undefined)?.setData(buildings);
  (map.getSource(CITY_SOURCES.parks) as GeoJSONSource | undefined)?.setData(parks);
}

export function setSpillPoints(map: MlMap, points: { lon: number; lat: number }[]): void {
  (map.getSource(CITY_SOURCES.spill) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: points.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { label: SPILL_LABEL } })),
  });
}
