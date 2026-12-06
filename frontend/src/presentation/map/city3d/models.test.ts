import type { Map as MlMap } from "maplibre-gl";
import { describe, expect, it, vi } from "vitest";
import {
  CITY_LAYER_IDS,
  CITY_SOURCES,
  FACADE_IMAGE_IDS,
  ensureCityLayers,
  removeCityLayers,
  setCityData,
} from "./extrusion";
import {
  blobShadowGeometry,
  busGeometry,
  carGeometry,
  externalQueueGeometry,
  shelterGeometry,
  signalGeometry,
  treeGeometry,
  triangleCount,
} from "./models";
import {
  CAR_ATLAS_REGIONS,
  createBlobShadowTexture,
  createBuildingFacadeImage,
  createCarAtlasTexture,
} from "./textures";
import { createCityLayer } from "./threeLayer";

describe("modelos low-poly", () => {
  const all = {
    car: carGeometry(),
    bus: busGeometry(),
    signal: signalGeometry(),
    tree0: treeGeometry(0),
    tree1: treeGeometry(1),
    shelter: shelterGeometry(),
    ext: externalQueueGeometry(),
  };

  it.each(Object.entries(all))("%s: presupuesto ≤200 triángulos, color por vértice y suelo en y=0", (_n, g) => {
    expect(triangleCount(g)).toBeLessThanOrEqual(200);
    expect(g.index).toBeNull();
    expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
    expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
  });

  it("turismo Astra: escala real (~4,32 × 1,80 m), y=0, UV + color y 160-196 tris", () => {
    const g = all.car;
    const tris = triangleCount(g);
    expect(tris).toBeGreaterThanOrEqual(160);
    expect(tris).toBeLessThanOrEqual(196);

    const b = g.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(4.32, 2);
    expect(b.max.z - b.min.z).toBeCloseTo(1.8, 1);
    expect(b.min.y).toBeCloseTo(0, 4);

    const uv = g.getAttribute("uv");
    expect(uv).toBeDefined();
    expect(uv.count).toBe(g.getAttribute("position").count);
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(i)).toBeLessThanOrEqual(1);
    }
  });

  it("blobShadowGeometry: quad 2 tris en y=0.04, 5,0 × 2,35 m y UV [0,1]x[0,1]", () => {
    const s = blobShadowGeometry();
    expect(s.index).toBeNull();
    expect(triangleCount(s)).toBe(2);
    const b = s.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(5.0, 2);
    expect(b.max.z - b.min.z).toBeCloseTo(2.35, 2);
    expect(b.min.y).toBeCloseTo(0.04, 4);
    expect(b.max.y).toBeCloseTo(0.04, 4);
    const uv = s.getAttribute("uv");
    expect(uv.count).toBe(6);
    const xs = Array.from({ length: uv.count }, (_, i) => uv.getX(i));
    const ys = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
    expect(Math.min(...xs)).toBeCloseTo(0, 5);
    expect(Math.max(...xs)).toBeCloseTo(1, 5);
    expect(Math.min(...ys)).toBeCloseTo(0, 5);
    expect(Math.max(...ys)).toBeCloseTo(1, 5);
  });
});

describe("texturas procedurales offline (Node/Vitest safe)", () => {
  it("createCarAtlasTexture genera atlas 128x128 determinista con regiones UV diferenciadas", () => {
    const a = createCarAtlasTexture();
    const b = createCarAtlasTexture();
    expect(a.image.width).toBe(128);
    expect(a.image.height).toBe(128);
    expect(a.image.data).toEqual(b.image.data);

    const data = a.image.data as Uint8Array;
    const sampleCenter = (r: { u0: number; v0: number; u1: number; v1: number }) => {
      const px = Math.floor(((r.u0 + r.u1) * 0.5) * 128);
      const py = Math.floor(((r.v0 + r.v1) * 0.5) * 128);
      const idx = (py * 128 + px) * 4;
      return [data[idx], data[idx + 1], data[idx + 2]] as const;
    };
    const paint = sampleCenter(CAR_ATLAS_REGIONS.paint);
    const glass = sampleCenter(CAR_ATLAS_REGIONS.glass);
    const headlight = sampleCenter(CAR_ATLAS_REGIONS.headlight);
    const taillight = sampleCenter(CAR_ATLAS_REGIONS.taillight);

    expect(paint[0]).toBeGreaterThan(220);
    expect(glass[2]).toBeGreaterThan(glass[0]);
    expect(headlight[0]).toBeGreaterThan(230);
    expect(taillight[0]).toBeGreaterThan(taillight[1] * 2);
  });

  it("createBuildingFacadeImage genera 128x128 RGBA distinto para tagged vs assumed", () => {
    const tagged = createBuildingFacadeImage("tagged");
    const assumed = createBuildingFacadeImage("assumed");
    expect(tagged.width).toBe(128);
    expect(tagged.height).toBe(128);
    expect(tagged.data.length).toBe(128 * 128 * 4);
    expect(assumed.data.length).toBe(128 * 128 * 4);

    const avgLum = (buf: Uint8ClampedArray) => {
      let sum = 0;
      for (let i = 0; i < buf.length; i += 4) sum += buf[i] + buf[i + 1] + buf[i + 2];
      return sum / ((buf.length / 4) * 3);
    };
    expect(avgLum(assumed.data)).toBeGreaterThan(avgLum(tagged.data));
  });

  it("createBlobShadowTexture genera sombra gaussiana con pico central y borde transparente", () => {
    const tex = createBlobShadowTexture();
    expect(tex.image.width).toBe(128);
    expect(tex.image.height).toBe(128);
    const data = tex.image.data as Uint8Array;
    const alphaAt = (x: number, y: number) => data[(y * 128 + x) * 4 + 3];
    expect(alphaAt(64, 64)).toBeGreaterThan(220);
    expect(alphaAt(0, 0)).toBe(0);
    expect(alphaAt(127, 64)).toBeLessThan(5);
  });
});

describe("extrusion: sombras de edificios, fachadas y limpieza", () => {
  function mockMap() {
    const images = new Map<string, unknown>();
    const layers = new Map<string, Record<string, unknown>>();
    const layerOrder: string[] = [];
    const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();

    const map = {
      hasImage: vi.fn((id: string) => images.has(id)),
      addImage: vi.fn((id: string, img: unknown) => { images.set(id, img); }),
      getSource: vi.fn((id: string) => sources.get(id)),
      addSource: vi.fn((id: string) => { sources.set(id, { setData: vi.fn() }); }),
      removeSource: vi.fn((id: string) => { sources.delete(id); }),
      getLayer: vi.fn((id: string) => layers.get(id)),
      addLayer: vi.fn((spec: { id: string } & Record<string, unknown>) => {
        layers.set(spec.id, spec);
        layerOrder.push(spec.id);
      }),
      removeLayer: vi.fn((id: string) => { layers.delete(id); }),
      getStyle: vi.fn(() => ({ glyphs: "local" })),
    } as unknown as MlMap;

    return { map, images, layers, layerOrder, sources };
  }

  it("registra fachadas, agrega blob shadow + AO debajo de city-buildings-3d y limpia todo", () => {
    const m = mockMap();
    ensureCityLayers(m.map);

    expect(m.images.has(FACADE_IMAGE_IDS.tagged)).toBe(true);
    expect(m.images.has(FACADE_IMAGE_IDS.assumed)).toBe(true);

    // No re-registra si ya existen.
    ensureCityLayers(m.map);
    expect(m.map.addImage).toHaveBeenCalledTimes(Object.keys(FACADE_IMAGE_IDS).length);

    // Si desaparecen tras recarga de estilo, setCityData re-registra limpiamente.
    m.images.clear();
    setCityData(m.map, { type: "FeatureCollection", features: [] }, { type: "FeatureCollection", features: [] });
    expect(m.images.has(FACADE_IMAGE_IDS.tagged)).toBe(true);
    expect(m.images.has(FACADE_IMAGE_IDS.assumed)).toBe(true);

    const aoIdx = m.layerOrder.indexOf("city-buildings-ao-halo");
    const blobIdx = m.layerOrder.indexOf("city-buildings-blob-shadow");
    const bldIdx = m.layerOrder.indexOf("city-buildings-3d");
    const animIdx = m.layerOrder.indexOf("city-buildings-3d-anim");
    expect(aoIdx).toBeGreaterThanOrEqual(0);
    expect(blobIdx).toBeGreaterThanOrEqual(0);
    expect(aoIdx).toBeLessThan(bldIdx);
    expect(blobIdx).toBeLessThan(bldIdx);
    expect(animIdx).toBe(bldIdx + 1);
    for (const id of ["city-buildings-ao-halo", "city-buildings-blob-shadow", "city-buildings-3d", "city-buildings-3d-anim"]) {
      expect(m.layers.get(id)?.minzoom).toBeUndefined();
    }

    const bldPaint = m.layers.get("city-buildings-3d")!.paint as Record<string, unknown>;
    expect(bldPaint["fill-extrusion-height"]).toEqual(["coalesce", ["get", "render_height"], ["get", "height"]]);
    expect(bldPaint["fill-extrusion-color"]).toBeDefined();
    expect(bldPaint["fill-extrusion-pattern"]).toBeUndefined();
    expect(bldPaint["fill-extrusion-opacity"]).toBe(1);
    expect(bldPaint["fill-extrusion-vertical-gradient"]).toBe(true);
    expect(m.layers.get("city-buildings-3d-anim")!.paint).toEqual(bldPaint);
    expect(m.layers.get("city-buildings-3d-anim")!.source).toBe(CITY_SOURCES.buildingsAnim);

    removeCityLayers(m.map);
    for (const id of CITY_LAYER_IDS) expect(m.layers.has(id)).toBe(false);
    for (const id of Object.values(CITY_SOURCES)) expect(m.sources.has(id)).toBe(false);
  });
});

describe("threeLayer: car + carShadow instancing y limpieza", () => {
  it("sincroniza carShadow con autos en cola/movimiento y reporta stats + dispose", () => {
    const handle = createCityLayer({ lon: -70.606, lat: -33.418 });
    const carTris = triangleCount(carGeometry());
    expect(carTris).toBe(188);

    handle.setDynamic(
      {
        queue: [{ e: 0, n: 0, heading: 0, seed: 1 }],
        moving: [
          { e: 10, n: 5, heading: 0.5, seed: 2 },
          { e: 20, n: 5, heading: 0.5, seed: 3 },
        ],
        ext: [],
      },
      false,
    );
    const s1 = handle.stats();
    expect(s1.cars).toBe(3);
    expect(s1.drawCalls).toBe(2); // car + carShadow
    expect(s1.triangles).toBe(3 * (carTris + 2));

    handle.setMovingVisible(false);
    const s2 = handle.stats();
    expect(s2.cars).toBe(1);
    expect(s2.triangles).toBe(carTris + 2);

    const mockGl = {} as WebGL2RenderingContext;
    handle.layer.onRemove?.({} as MlMap, mockGl);
  });
});
