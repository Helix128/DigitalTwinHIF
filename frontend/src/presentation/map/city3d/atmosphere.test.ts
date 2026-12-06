import type { FeatureCollection } from "geojson";
import type { Map as MlMap } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import { ASTRA_PALETTE } from "../palette";
import { applyAstraAtmosphere } from "./atmosphere";
import { FACADE_IMAGE_IDS, ensureCityLayers, setCityData } from "./extrusion";
import { createBuildingFacadeImage, type BuildingFacadeVariant } from "./textures";

describe("applyAstraAtmosphere", () => {
  it("aplica luz cálida y sky/fog al activar y restaura valores base al desactivar", () => {
    const setLight = vi.fn();
    const setSky = vi.fn();
    const map = { setLight, setSky } as unknown as MlMap;

    applyAstraAtmosphere(map, true);
    expect(setLight).toHaveBeenCalledWith({
      anchor: "viewport",
      color: ASTRA_PALETTE.sun,
      intensity: 0.52,
      position: [1.15, 225, 38],
    });
    expect(setSky).toHaveBeenCalledWith({
      "sky-color": ASTRA_PALETTE.sky,
      "sky-horizon-blend": 0.45,
      "horizon-color": ASTRA_PALETTE.horizon,
      "horizon-fog-blend": 0.65,
      "fog-color": ASTRA_PALETTE.fog,
      "fog-ground-blend": 0.45,
    });

    applyAstraAtmosphere(map, false);
    expect(setLight).toHaveBeenLastCalledWith({
      anchor: "viewport",
      color: "#ffffff",
      intensity: 0.15,
      position: [1.15, 210, 30],
    });
    expect(setSky).toHaveBeenLastCalledWith(undefined);
  });

  it("tolera mapas sin setSky o errores internos sin lanzar excepciones", () => {
    const setLight = vi.fn(() => {
      throw new Error("style not ready");
    });
    const mapWithoutSky = { setLight } as unknown as MlMap;

    expect(() => applyAstraAtmosphere(mapWithoutSky, true)).not.toThrow();
    expect(() => applyAstraAtmosphere(mapWithoutSky, false)).not.toThrow();
  });
});

describe("fachadas piedra mineral Astra 128x128", () => {
  const stoneVariants: readonly BuildingFacadeVariant[] = ["stone-a", "stone-b", "stone-c"];

  it("genera texturas 128x128 RGBA deterministas y distintas entre stone-a, stone-b y stone-c", () => {
    const first = stoneVariants.map((v) => createBuildingFacadeImage(v));
    const second = stoneVariants.map((v) => createBuildingFacadeImage(v));

    for (let i = 0; i < stoneVariants.length; i++) {
      expect(first[i].width).toBe(128);
      expect(first[i].height).toBe(128);
      expect(first[i].data.length).toBe(128 * 128 * 4);
      expect(first[i].data).toEqual(second[i].data);
    }

    expect(first[0].data).not.toEqual(first[1].data);
    expect(first[1].data).not.toEqual(first[2].data);
    expect(first[0].data).not.toEqual(first[2].data);
  });
});

describe("extrusion: sin minzoom 13.5 y variantes deterministas Astra", () => {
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

    return { map, images, layers, sources };
  }

  it("agrega capas de edificios sin minzoom 13.5 y registra las 5 fachadas", () => {
    const m = mockMap();
    ensureCityLayers(m.map);

    for (const id of Object.values(FACADE_IMAGE_IDS)) {
      expect(m.images.has(id)).toBe(true);
    }

    for (const layerId of ["city-buildings-ao-halo", "city-buildings-blob-shadow", "city-buildings-3d", "city-buildings-3d-anim"]) {
      const layer = m.layers.get(layerId);
      expect(layer).toBeDefined();
      expect(layer?.minzoom).toBeUndefined();
    }

    const parkPaint = m.layers.get("city-parks-fill")?.paint as Record<string, unknown>;
    expect(parkPaint["fill-color"]).toBe(ASTRA_PALETTE.park);
    expect(parkPaint["fill-opacity"]).toBe(0.58);

    const bldPaint = m.layers.get("city-buildings-3d")?.paint as Record<string, unknown>;
    expect(bldPaint["fill-extrusion-height"]).toEqual(["coalesce", ["get", "render_height"], ["get", "height"]]);
    expect(bldPaint["fill-extrusion-color"]).toBeDefined();
    expect(bldPaint["fill-extrusion-pattern"]).toBeUndefined();
    expect(bldPaint["fill-extrusion-vertical-gradient"]).toBe(true);
    expect(bldPaint["fill-extrusion-opacity"]).toBe(1);

    const bldAnimLayer = m.layers.get("city-buildings-3d-anim");
    expect(bldAnimLayer?.source).toBe("city-buildings-anim");
    expect(bldAnimLayer?.paint).toEqual(bldPaint);

    const aoPaint = m.layers.get("city-buildings-ao-halo")?.paint as Record<string, unknown>;
    expect(aoPaint["line-blur"]).toBe(9);
    expect(aoPaint["line-width"]).toEqual(["interpolate", ["linear"], ["zoom"], 13, 3, 15, 6, 17, 10]);
    expect(aoPaint["line-opacity"]).toEqual(["match", ["coalesce", ["get", "lod_tier"], 0], 0, 0.28, 1, 0.15, 2, 0.07, 0]);

    expect(m.layers.get("city-buildings-ao-halo")?.filter).toEqual(["<", ["coalesce", ["get", "lod_tier"], 0], 3]);
    expect(m.layers.get("city-buildings-blob-shadow")?.filter).toEqual(["<", ["coalesce", ["get", "lod_tier"], 0], 3]);
    const blobPaint = m.layers.get("city-buildings-blob-shadow")?.paint as Record<string, unknown>;
    expect(blobPaint["fill-translate"]).toEqual([0, 0]);
    expect(blobPaint["fill-opacity"]).toEqual([
      "*",
      ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], ["get", "height"], 0], 0, 0, 3, 0.14, 18, 0.28, 45, 0.38],
      ["match", ["coalesce", ["get", "lod_tier"], 0], 0, 1, 1, 0.55, 2, 0.25, 0],
    ]);
  });

  it("enriquece facade_variant sin mutar la entrada y asigna assumed o tower cuando corresponde", () => {
    const m = mockMap();
    ensureCityLayers(m.map);

    const inputBuildings: FeatureCollection = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: "b-1",
          geometry: { type: "Polygon", coordinates: [[[-70.61, -33.42], [-70.609, -33.42], [-70.609, -33.419], [-70.61, -33.42]]] },
          properties: { height: 24, height_source: "published" },
        },
        {
          type: "Feature",
          id: "b-2",
          geometry: { type: "Polygon", coordinates: [[[-70.608, -33.42], [-70.607, -33.42], [-70.607, -33.419], [-70.608, -33.42]]] },
          properties: { height: 9.6, height_source: "assumed" },
        },
        {
          type: "Feature",
          id: "b-3",
          geometry: { type: "Polygon", coordinates: [[[-70.606, -33.42], [-70.605, -33.42], [-70.605, -33.419], [-70.606, -33.42]]] },
          properties: { height: 48, height_source: "published" },
        },
      ],
    };
    const parks: FeatureCollection = { type: "FeatureCollection", features: [] };

    setCityData(m.map, inputBuildings, parks);

    expect(inputBuildings.features[0].properties).not.toHaveProperty("facade_variant");
    expect(inputBuildings.features[1].properties).not.toHaveProperty("facade_variant");
    expect(inputBuildings.features[2].properties).not.toHaveProperty("facade_variant");

    const setDataMock = m.sources.get("city-buildings")!.setData;
    const passed = setDataMock.mock.calls[0][0] as FeatureCollection;
    expect(["stone-a", "stone-b", "stone-c"]).toContain(passed.features[0].properties?.facade_variant);
    expect(passed.features[1].properties?.facade_variant).toBe("assumed");
    expect(passed.features[2].properties?.facade_variant).toBe("tower");

    // Segunda llamada con los mismos edificios asentados no re-envía a city-buildings (settledChanged=false).
    setCityData(m.map, inputBuildings, parks);
    expect(setDataMock).toHaveBeenCalledTimes(1);

    // En otro mapa mantiene exactamente la misma variante determinista.
    const m2 = mockMap();
    ensureCityLayers(m2.map);
    setCityData(m2.map, inputBuildings, parks);
    const passedSecond = m2.sources.get("city-buildings")!.setData.mock.calls[0][0] as FeatureCollection;
    expect(passedSecond.features[0].properties?.facade_variant).toBe(passed.features[0].properties?.facade_variant);
  });
});
