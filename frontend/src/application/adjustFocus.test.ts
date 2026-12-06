import { describe, expect, it } from "vitest";
import { orderTabs, showEmptyIntersections } from "./adjustFocus";

const ALL = ["intersections", "links", "demand"] as const;

describe("adjustFocus", () => {
  it("sin familia conserva el orden de siempre", () => {
    expect(orderTabs("", [...ALL])).toEqual(["intersections", "links", "demand"]);
    expect(orderTabs(null, [...ALL])).toEqual(["intersections", "links", "demand"]);
  });
  it("un acceso abre en demanda y un cruce en intersecciones", () => {
    expect(orderTabs("acceso", [...ALL])[0]).toBe("demand");
    expect(orderTabs("cruce", [...ALL])[0]).toBe("intersections");
    expect(orderTabs("corredor", [...ALL])[0]).toBe("links");
  });
  it("no inventa pestañas que el modelo no tiene", () => {
    expect(orderTabs("acceso", ["links"])).toEqual(["links"]);
  });
  it("solo el cruce o el proyecto sin tipo ven intersecciones vacías", () => {
    expect(showEmptyIntersections("cruce")).toBe(true);
    expect(showEmptyIntersections("")).toBe(true);
    expect(showEmptyIntersections("acceso")).toBe(false);
  });
});
