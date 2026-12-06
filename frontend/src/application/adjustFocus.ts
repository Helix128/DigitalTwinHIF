import type { BaseTipo } from "../domain/types";
import type { ElementGroup } from "./adjustModel";

/**
 * Qué mostrar primero en «Ajustar» según la familia del proyecto. Es solo presentación:
 * no agrega ni quita parámetros del modelo, solo ordena las pestañas y decide cuál abre.
 */
const ORDER: Record<BaseTipo, ElementGroup[]> = {
  cruce: ["intersections", "links", "demand"],
  acceso: ["demand", "links", "intersections"],
  corredor: ["links", "demand", "intersections"],
  barrio: ["demand", "links", "intersections"],
};

/** Pestañas ordenadas para la familia. Sin familia, el orden de siempre. */
export function orderTabs(base: BaseTipo | "" | null | undefined, tabs: ElementGroup[]): ElementGroup[] {
  const order = base ? ORDER[base] : null;
  if (!order) return tabs;
  return [...tabs].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** «Intersecciones» se ofrece aunque no haya planes solo si el proyecto es un cruce (o no declara tipo). */
export const showEmptyIntersections = (base: BaseTipo | "" | null | undefined): boolean => !base || base === "cruce";
