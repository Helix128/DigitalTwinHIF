import { describe, expect, it } from "vitest";
import { busGeometry, carGeometry, externalQueueGeometry, shelterGeometry, signalGeometry, treeGeometry, triangleCount } from "./models";

describe("modelos low-poly", () => {
  const all = { car: carGeometry(), bus: busGeometry(), signal: signalGeometry(), tree0: treeGeometry(0), tree1: treeGeometry(1), shelter: shelterGeometry(), ext: externalQueueGeometry() };
  it.each(Object.entries(all))("%s: presupuesto ≤200 triángulos, color por vértice y suelo en y=0", (_n, g) => {
    expect(triangleCount(g)).toBeLessThanOrEqual(200);
    expect(g.getAttribute("color").count).toBe(g.getAttribute("position").count);
    expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-1e-6);
  });
  it("turismo mide ~4,3 m de largo en +X", () => {
    const b = all.car.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(4.32, 1);
  });
});
