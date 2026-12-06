import type { Map as MlMap } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import {
  brakeGlowGeometry,
  busGeometry,
  busLodGeometry,
  carGeometry,
  carLodGeometry,
  externalQueueLodGeometry,
  shelterLodGeometry,
  signalGeometry,
  signalLampGeometry,
  signalLodGeometry,
  treeLodGeometry,
  triangleCount,
} from "./models";
import { CAR_PITCH_M, MAX_BUSES, signalPhase, splitMovingVehicles, type Placed } from "./placement";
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

  it.each([
    ["busLod", busLodGeometry()],
    ["signalLod", signalLodGeometry()],
    ["shelterLod", shelterLodGeometry()],
    ["externalQueueLod", externalQueueLodGeometry()],
  ])("%s: ≤16 tris, no indexada, color por vértice y min.y ≥ 0", (_name, g) => {
    expect(g.index).toBeNull();
    expect(triangleCount(g)).toBeLessThanOrEqual(16);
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
      seed: i * 11,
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
    expect(mSplit.buses).toHaveLength(10);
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

describe("liveTraffic: createCityLayer LoDs, staticShadows + dynamicShadows y limpieza", () => {
  it("contabiliza buses, semáforos, sombras estáticas/dinámicas y limpia recursos en onRemove", () => {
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
    expect(s1.shadows).toBe(5); // 2 estáticas (semáforos) + 3 dinámicas (1 cola + 1 auto + 1 bus)
    expect(s1.drawCalls).toBe(6); // staticShadows + dynamicShadows + car + bus + signal + signalLamp
    expect(s1.triangles).toBe(2 * carTris + busTris + 5 * 2 + 2 * (sigTris + lampTris));

    handle.setMotion?.(false);
    handle.setMovingVisible(false);
    const s2 = handle.stats();
    expect(s2.cars).toBe(1);
    expect(s2.buses).toBe(0);

    handle.setMotion?.(true);
    handle.layer.onRemove?.({} as MlMap, {} as WebGL2RenderingContext);
  });

  it("setDetailVisible(false) oculta brakeGlow manteniendo allShadows activas y setDetailVisible(true) restaura", () => {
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
    expect(before.drawCalls).toBe(3); // allShadows + car + bus

    handle.setDetailVisible?.(false);
    const hidden = handle.stats();
    expect(hidden.shadows).toBe(3);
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

  it("fusiona colas contiguas y racimos de árboles en allShadows, atenúa opacidad por zoom y corta bajo 13.5", () => {
    const handle = createCityLayer({ lon: -70.606, lat: -33.418 });
    handle.setMotion?.(false);

    // 4 árboles dentro de una celda 12m x 12m -> 1 sombra de racimo
    // 2 semáforos + 1 paradero -> 3 sombras adicionales = 4 sombras estáticas en total
    handle.setStatic({
      trees: [
        { e: 2, n: 2, heading: 0, seed: 0 },
        { e: 5, n: 3, heading: 1, seed: 1 },
        { e: 8, n: 4, heading: 2, seed: 2 },
        { e: 9, n: 9, heading: 3, seed: 3 },
      ],
      signals: [
        { e: 20, n: 5, heading: 0, seed: 10 },
        { e: 40, n: 5, heading: 0, seed: 11 },
      ],
      shelter: { e: 30, n: 4, heading: 0, seed: 3 },
    });

    // 5 autos contiguos en cola sobre la misma pista -> 1 tira de sombra
    const queue = Array.from({ length: 5 }, (_, i) => ({
      e: 100 - i * CAR_PITCH_M,
      n: 0,
      heading: 0,
      seed: i + 1,
    }));
    handle.setDynamic(
      {
        queue,
        moving: [{ e: 10, n: 20, heading: 0, seed: 4 }],
        buses: [{ e: 25, n: 20, heading: 0, seed: 11 }],
        ext: [{ e: -10, n: -10, count: 8 }],
      },
      false,
    );

    handle.setZoom?.(16.5);
    const hi = handle.stats();
    // 15 modelos totales (4 árb + 2 sem + 1 paradero + 5 cola + 1 mov + 1 bus + 1 ext) -> 8 instancias de sombra
    expect(hi.shadows).toBe(8);
    expect(hi.shadowOpacity).toBeCloseTo(0.56, 3);

    handle.setZoom?.(14.5);
    const mid = handle.stats();
    expect(mid.cars).toBe(6);
    expect(mid.buses).toBe(1);
    expect(mid.trees).toBe(4);
    expect(mid.signals).toBe(2);
    expect(mid.shadows).toBe(8); // sombras activas con proxies LoD
    expect(mid.shadowOpacity).toBeLessThan(hi.shadowOpacity);
    expect(mid.triangles).toBeLessThan(hi.triangles);

    handle.setZoom?.(13.0);
    const far = handle.stats();
    expect(far.shadows).toBe(0);
    expect(far.shadowOpacity).toBe(0);

    // Al volver sobre 13.5 restaura las 8 sombras
    handle.setZoom?.(15.0);
    expect(handle.stats().shadows).toBe(8);

    handle.layer.onRemove?.({} as MlMap, {} as WebGL2RenderingContext);
  });

  it("limita árboles estáticos activos a 1200 en setStatic", () => {
    const handle = createCityLayer({ lon: -70.606, lat: -33.418 });
    const trees = Array.from({ length: 1500 }, (_, i) => ({
      e: (i % 50) * 15,
      n: Math.floor(i / 50) * 15,
      heading: 0,
      seed: i,
    }));
    handle.setStatic({ trees, signals: [], shelter: null });
    expect(handle.stats().trees).toBe(1200);
    handle.layer.onRemove?.({} as MlMap, {} as WebGL2RenderingContext);
  });
});
