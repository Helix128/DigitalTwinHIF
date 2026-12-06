import type { Map as MlMap } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import {
  brakeGlowGeometry,
  busGeometry,
  carGeometry,
  carLodGeometry,
  signalGeometry,
  signalLampGeometry,
  treeLodGeometry,
  triangleCount,
} from "./models";
import { MAX_BUSES, signalPhase, splitMovingVehicles, type Placed } from "./placement";
import { createCityLayer } from "./threeLayer";

describe("liveTraffic: geometrías de luces de freno y semáforo", () => {
  it("brakeGlowGeometry: 4 tris, ≤200, no indexada, color [1,1,1] y x < -2.1", () => {
    const g = brakeGlowGeometry();
    expect(g.index).toBeNull();
    expect(triangleCount(g)).toBe(4);
    expect(triangleCount(g)).toBeLessThanOrEqual(200);
    expect(g.boundingBox!.max.x).toBeLessThan(-2.1);
    expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(0);
    const c = g.getAttribute("color");
    expect(c.count).toBe(g.getAttribute("position").count);
    for (let i = 0; i < c.count; i++) {
      expect(c.getX(i)).toBe(1);
      expect(c.getY(i)).toBe(1);
      expect(c.getZ(i)).toBe(1);
    }
  });

  it("signalLampGeometry: 12 tris, ≤200, no indexada, color [1,1,1] centrada en (0.195, 0, 3.0)", () => {
    const g = signalLampGeometry();
    expect(g.index).toBeNull();
    expect(triangleCount(g)).toBe(12);
    expect(triangleCount(g)).toBeLessThanOrEqual(200);
    const b = g.boundingBox!;
    expect((b.min.x + b.max.x) / 2).toBeCloseTo(0.195, 4);
    expect((b.min.y + b.max.y) / 2).toBeCloseTo(0, 4);
    expect((b.min.z + b.max.z) / 2).toBeCloseTo(3.0, 4);
    const c = g.getAttribute("color");
    expect(c.count).toBe(g.getAttribute("position").count);
    for (let i = 0; i < c.count; i++) {
      expect(c.getX(i)).toBe(1);
      expect(c.getY(i)).toBe(1);
      expect(c.getZ(i)).toBe(1);
    }
  });
  it("carLodGeometry: ≤36 tris, no indexada, color por vértice y min.y ≥ 0", () => {
    const g = carLodGeometry();
    expect(g.index).toBeNull();
    expect(triangleCount(g)).toBe(24);
    expect(triangleCount(g)).toBeLessThanOrEqual(36);
    expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
  });

  it("treeLodGeometry: ≤20 tris (≤24), no indexada, color por vértice y min.y ≥ 0", () => {
    const g = treeLodGeometry();
    expect(g.index).toBeNull();
    expect(triangleCount(g)).toBeLessThanOrEqual(20);
    expect(triangleCount(g)).toBeLessThanOrEqual(24);
    expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
    expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
  });
});

describe("liveTraffic: buses Red Movilidad y fases de semáforo", () => {
  it("splitMovingVehicles: partición disjunta, determinista y con tope MAX_BUSES", () => {
    const fleet: Placed[] = Array.from({ length: 3000 }, (_, i) => ({
      e: i,
      n: i * 0.5,
      heading: 0.2,
      seed: i * 11, // todos múltiplos de 11
    }));
    const r1 = splitMovingVehicles(fleet);
    const r2 = splitMovingVehicles(fleet);
    expect(r1).toEqual(r2);
    expect(r1.buses).toHaveLength(MAX_BUSES);
    expect(r1.cars).toHaveLength(fleet.length - MAX_BUSES);
    const busSet = new Set(r1.buses);
    for (const c of r1.cars) expect(busSet.has(c)).toBe(false);

    const mixed: Placed[] = Array.from({ length: 110 }, (_, i) => ({ e: i, n: 0, heading: 0, seed: i }));
    const mSplit = splitMovingVehicles(mixed);
    expect(mSplit.buses).toHaveLength(10); // seeds 0, 11, 22, ..., 99
    expect(mSplit.cars).toHaveLength(100);
    expect(mSplit.buses.every((b) => b.seed % 11 === 0)).toBe(true);
    expect(mSplit.cars.every((c) => c.seed % 11 !== 0)).toBe(true);
  });

  it("signalPhase: ciclo determinista de 24 s (verde/ámbar/rojo) con desfase ortogonal", () => {
    expect(signalPhase(0, 0)).toEqual({ color: [0.18, 0.92, 0.48], lensY: 3.7 });
    expect(signalPhase(0, 10_499).lensY).toBe(3.7);
    expect(signalPhase(0, 10_500)).toEqual({ color: [0.98, 0.72, 0.12], lensY: 4.0 });
    expect(signalPhase(0, 12_499).lensY).toBe(4.0);
    expect(signalPhase(0, 12_500)).toEqual({ color: [0.98, 0.24, 0.24], lensY: 4.3 });
    expect(signalPhase(0, 24_000)).toEqual(signalPhase(0, 0));
    expect(signalPhase(1, 1000).lensY).not.toBe(signalPhase(0, 1000).lensY);
  });
});

describe("liveTraffic: createCityLayer buses, semáforos, stats y limpieza", () => {
  it("contabiliza buses, semáforos y limpia recursos en onRemove", () => {
    const handle = createCityLayer({ lon: -70.606, lat: -33.418 });
    const carTris = triangleCount(carGeometry());
    const busTris = triangleCount(busGeometry());
    const sigTris = triangleCount(signalGeometry());
    const lampTris = triangleCount(signalLampGeometry());

    handle.setStatic({
      trees: [],
      signals: [
        { e: 5, n: 5, heading: 0, seed: 10 },
        { e: 15, n: 5, heading: 1.57, seed: 11 },
      ],
      shelter: null,
    });
    handle.setDynamic(
      {
        queue: [{ e: 0, n: 0, heading: 0, seed: 1 }],
        moving: [{ e: 10, n: 5, heading: 0.5, seed: 2 }],
        buses: [{ e: 30, n: 5, heading: 0.5, seed: 11 }],
        ext: [],
      },
      false,
    );

    const s1 = handle.stats();
    expect(s1.cars).toBe(2);
    expect(s1.buses).toBe(1);
    expect(s1.signals).toBe(2);
    expect(s1.drawCalls).toBe(5); // carShadow + car + bus + signal + signalLamp
    expect(s1.triangles).toBe(2 * carTris + busTris + 3 * 2 + 2 * (sigTris + lampTris));

    handle.setMotion?.(false);
    handle.setMovingVisible(false);
    const s2 = handle.stats();
    expect(s2.cars).toBe(1);
    expect(s2.buses).toBe(0);

    handle.setMotion?.(true);
    handle.layer.onRemove?.({} as MlMap, {} as WebGL2RenderingContext);
  });

  it("setDetailVisible(false) oculta brakeGlow manteniendo sombras activas y setDetailVisible(true) restaura", () => {
    const handle = createCityLayer({ lon: -70.606, lat: -33.418 });
    handle.setDynamic(
      {
        queue: [{ e: 0, n: 0, heading: 0, seed: 1 }],
        moving: [{ e: 10, n: 5, heading: 0.5, seed: 2 }],
        buses: [{ e: 30, n: 5, heading: 0.5, seed: 11 }],
        ext: [],
      },
      false,
    );

    const before = handle.stats();
    expect(before.shadows).toBe(3);
    expect(before.brakeGlow).toBe(1);
    expect(before.drawCalls).toBe(3); // carShadow + car + bus

    handle.setDetailVisible?.(false);
    const hidden = handle.stats();
    expect(hidden.shadows).toBe(3); // sombras visibles en todos los LoD
    expect(hidden.brakeGlow).toBe(0);
    expect(hidden.drawCalls).toBe(3);

    handle.setDetailVisible?.(true);
    const restored = handle.stats();
    expect(restored.shadows).toBe(3);
    expect(restored.brakeGlow).toBe(1);
    expect(restored.drawCalls).toBe(3);
    expect(restored.triangles).toBe(before.triangles);

    handle.layer.onRemove?.({} as MlMap, {} as WebGL2RenderingContext);
  });

  it("setZoom(14.5) cambia a proxies carLod/treeLod manteniendo carShadow y staticShadow activos", () => {
    const handle = createCityLayer({ lon: -70.606, lat: -33.418 });
    const fullCarTris = triangleCount(carGeometry());
    const lodCarTris = triangleCount(carLodGeometry());
    const lodTreeTris = triangleCount(treeLodGeometry());

    handle.setMotion?.(false);
    handle.setStatic({
      trees: [
        { e: 2, n: 2, heading: 0, seed: 0 },
        { e: 6, n: 2, heading: 1, seed: 1 },
      ],
      signals: [],
      shelter: { e: 12, n: 4, heading: 0, seed: 3 },
    });
    handle.setDynamic(
      {
        queue: [{ e: 0, n: 0, heading: 0, seed: 1 }],
        moving: [{ e: 10, n: 5, heading: 0.5, seed: 2 }],
        buses: [],
        ext: [],
      },
      false,
    );

    handle.setZoom?.(16.0);
    const hi = handle.stats();
    expect(hi.cars).toBe(2);
    expect(hi.trees).toBe(2);
    expect(hi.shadows).toBe(5); // 2 carShadow + 3 staticShadow (2 trees + 1 shelter)

    handle.setZoom?.(14.5);
    const lo = handle.stats();
    expect(lo.cars).toBe(2);
    expect(lo.trees).toBe(2);
    expect(lo.shadows).toBe(5); // sombras siguen activas en LoD bajo
    expect(lo.triangles).toBeLessThan(hi.triangles);
    expect(lo.triangles).toBeGreaterThanOrEqual(2 * lodCarTris + 2 * lodTreeTris + 5 * 2);
    expect(fullCarTris).toBeGreaterThan(lodCarTris);

    handle.layer.onRemove?.({} as MlMap, {} as WebGL2RenderingContext);
  });
});
