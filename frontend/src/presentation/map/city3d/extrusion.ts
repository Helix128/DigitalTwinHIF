import type { GeoJSONSource, Map as MlMap } from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { MAP } from "../palette";

/** Capas 2.5D nativas de MapLibre: parques (fill) y edificios (fill-extrusion). Los autos/árboles/semáforos van en la capa three. */
export const CITY_SOURCES = { buildings: "city-buildings", parks: "city-parks", spill: "city-spill" } as const;
export const CITY_LAYER_IDS = ["city-parks-fill", "city-buildings-3d", "city-spill-label"] as const;
const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Tonos de edificio: alturas con tag (publicado) vs supuestas (más claro y translúcido). Leyenda en ComparisonMap. */
export const BUILDING_TONES = { tagged: MAP.buildingTagged, assumed: MAP.buildingAssumed, park: MAP.park } as const;
export const SPILL_LABEL = "Derrame: la fila llega al inicio del tramo";

export function ensureCityLayers(map: MlMap): void {
  for (const id of Object.values(CITY_SOURCES)) if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
  const before = map.getLayer("links-casing") ? "links-casing" : undefined;
  if (!map.getLayer("city-parks-fill")) {
    map.addLayer({ id: "city-parks-fill", type: "fill", source: CITY_SOURCES.parks, paint: { "fill-color": BUILDING_TONES.park, "fill-opacity": 0.5 } }, before);
  }
  if (!map.getLayer("city-buildings-3d")) {
    map.addLayer({
      id: "city-buildings-3d", type: "fill-extrusion", source: CITY_SOURCES.buildings, minzoom: 13.5,
      paint: {
        "fill-extrusion-height": ["get", "height"], "fill-extrusion-base": 0,
        "fill-extrusion-color": ["match", ["get", "height_source"], "assumed", BUILDING_TONES.assumed, BUILDING_TONES.tagged],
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
  (map.getSource(CITY_SOURCES.buildings) as GeoJSONSource | undefined)?.setData(buildings);
  (map.getSource(CITY_SOURCES.parks) as GeoJSONSource | undefined)?.setData(parks);
}

export function setSpillPoints(map: MlMap, points: { lon: number; lat: number }[]): void {
  (map.getSource(CITY_SOURCES.spill) as GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: points.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { label: SPILL_LABEL } })),
  });
}
