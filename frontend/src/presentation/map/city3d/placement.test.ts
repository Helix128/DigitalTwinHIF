import { describe, expect, it } from "vitest";
import { CAR_PITCH_M, CAR_TINTS, MAX_CARS, alongOf, capInstances, isOnRoad, lerpPlaced, lodMoving, lodStatic, nearestRoad, placeMoving, placeQueues, polyOf, queueSlots, toLocal, type LinkInput } from "./placement";

const O = { lon: -70.6, lat: -33.417 };
const M_LON_ = 111320 * Math.cos((O.lat * Math.PI) / 180);
// Tramo de 200 m hacia el este desde el origen.
const east = (id: string, over: Partial<LinkInput> = {}): LinkInput => ({ id, coords: [[O.lon, O.lat], [O.lon + 200 / M_LON_, O.lat]], q: 6, cap: 40, lanes: 2, spill: false, instant: true, ...over });

describe("slots de fila", () => {
  it("filas = floor((largo − margen)/paso) por pista", () => {
    const s = queueSlots(200, 2);
    expect(s.rows).toBe(Math.floor((200 - 2) / CAR_PITCH_M));
    expect(s.slots).toBe(s.rows * 2);
    expect(queueSlots(3, 1).slots).toBe(0);
  });
});

describe("colas del instante", () => {
  it("nº de autos = round(cola) y se reparten por pistas desde la línea de detención hacia atrás", () => {
    const r = placeQueues([east("a", { q: 6.4 })], O);
    expect(r.cars).toHaveLength(6);
    const es = r.cars.map((c) => c.e);
    expect(Math.max(...es)).toBeLessThan(200); // detrás de la línea de detención (e=200)
    expect(Math.max(...es)).toBeGreaterThan(190);
    const lanes = new Set(r.cars.map((c) => Math.round(c.n)));
    expect(lanes.size).toBe(2); // dos pistas ocupadas
    // separación longitudinal entre filas = paso del modelo
    const row0 = r.cars[0].e, row1 = r.cars[2].e;
    expect(row0 - row1).toBeCloseTo(CAR_PITCH_M, 5);
    expect(r.cars.every((c) => Math.abs(c.heading) < 1e-6)).toBe(true);
  });
  it("tope por slots del tramo y contador de ocultos", () => {
    const slots = queueSlots(200, 2).slots;
    const r = placeQueues([east("a", { q: 500 })], O);
    expect(r.cars).toHaveLength(slots);
    expect(r.hidden).toBe(500 - slots);
  });
  it("derrame del instante: la fila alcanza el inicio del tramo y se rotula", () => {
    const r = placeQueues([east("a", { q: 3, spill: true })], O);
    expect(r.cars).toHaveLength(queueSlots(200, 2).slots);
    expect(Math.min(...r.cars.map((c) => c.e))).toBeLessThan(CAR_PITCH_M * 2 + 5);
    expect(r.spills).toHaveLength(1);
  });
  it("sin instante (solo máximos del horizonte) no dibuja autos", () => {
    expect(placeQueues([east("a", { instant: false, q: 20 })], O).cars).toHaveLength(0);
  });
  it("tope global de instancias", () => {
    const many = Array.from({ length: 40 }, (_, i) => east(`l${i}`, { q: 100 }));
    expect(placeQueues(many, O, 50).cars.length).toBe(50);
    expect(placeQueues(many, O).cars.length).toBeLessThanOrEqual(MAX_CARS);
    expect(capInstances([1, 2, 3, 4], 2)).toEqual([1, 2]);
  });
  it("determinista: mismo seed por auto entre cuadros", () => {
    expect(placeQueues([east("a")], O).cars.map((c) => c.seed)).toEqual(placeQueues([east("a")], O).cars.map((c) => c.seed));
  });
});

describe("autos en movimiento", () => {
  const [pe] = [toLocal(O, O.lon + 20 / M_LON_, O.lat)];
  it("usa posición y rumbo de la partícula (este = 90°)", () => {
    const m = placeMoving([{ id: "a", lon: O.lon + 20 / M_LON_, lat: O.lat, bearing: 90 }], [east("a")], new Map(), O, 100);
    expect(m).toHaveLength(1);
    expect(m[0].e).toBeCloseTo(pe[0], 0);
    expect(Math.abs(m[0].heading)).toBeLessThan(1e-9);
  });
  it("omite partículas dentro de la zona de fila y respeta el presupuesto", () => {
    const l = east("a", { q: 8 });
    const q = placeQueues([l], O);
    const inQueue = { id: "a", lon: O.lon + 195 / M_LON_, lat: O.lat, bearing: 90 };
    const free = { id: "a", lon: O.lon + 20 / M_LON_, lat: O.lat, bearing: 90 };
    expect(placeMoving([inQueue, free], [l], q.extent, O, 100)).toHaveLength(1);
    expect(placeMoving([free, free, free], [l], q.extent, O, 2)).toHaveLength(2);
  });
  it("interpola entre cuadros y no interpola saltos de reinicio", () => {
    const a = [{ e: 0, n: 0, heading: 0, seed: 1 }], b = [{ e: 10, n: 0, heading: 0, seed: 1 }];
    expect(lerpPlaced(a, b, 0.5)[0].e).toBeCloseTo(5);
    expect(lerpPlaced(a, [{ e: 500, n: 0, heading: 0, seed: 1 }], 0.5)[0].e).toBe(500);
  });
});

describe("LOD, geometría auxiliar y paleta", () => {
  it("autos en movimiento solo con zoom ≥ 15 y movimiento permitido", () => {
    expect(lodMoving(14.9, true)).toBe(false); expect(lodMoving(15, true)).toBe(true); expect(lodMoving(16, false)).toBe(false);
    expect(lodStatic(13.5)).toBe(false);
  });
  it("proyección sobre el tramo y camino más cercano", () => {
    const pl = polyOf(east("a").coords, O);
    expect(alongOf(pl, 50, 7)).toBeCloseTo(50, 3);
    const r = nearestRoad([pl], 80, 10)!;
    expect(r.dist).toBeCloseTo(10); expect(r.toN).toBeCloseTo(-1);
  });
  it("excluye decoración dentro del ancho vial según carriles y holgura del modelo", () => {
    const pl = polyOf(east("a").coords, O);
    expect(isOnRoad([{ poly: pl, lanes: 2 }], 80, 4.7)).toBe(true);
    expect(isOnRoad([{ poly: pl, lanes: 2 }], 80, 4.8)).toBe(false);
    expect(isOnRoad([{ poly: pl, lanes: 3 }], 80, 6.3)).toBe(true);
    expect(isOnRoad([{ poly: pl, lanes: 3 }], 80, 6.4)).toBe(false);
  });
  it("la paleta de carrocerías es neutra (sin tonos saturados de tráfico)", () => {
    for (const [r, g, b] of CAR_TINTS) expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.12);
  });
});
