import type { AssumptionSpec, VariableItem } from "../domain/types";

/** Parámetros visibles: los de variables activas, los sin variable registrada y los que ya tienen un ajuste aplicado. */
export function visibleSpecs(specs: AssumptionSpec[], items: VariableItem[] | null, overridden: ReadonlySet<string>): AssumptionSpec[] {
  if (!items) return specs;
  const active = new Set(items.filter((i) => i.active).map((i) => i.id));
  return specs.filter((s) => !s.variable_id || active.has(s.variable_id) || overridden.has(s.parametro));
}

export const activeIds = (items: VariableItem[]): string[] => items.filter((i) => i.active).map((i) => i.id);

export function toggle(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** Hay que dejar al menos una palanca activa: sin ella no hay nada que ajustar ni optimizar. */
export const hasLever = (items: VariableItem[], ids: string[]): boolean =>
  items.some((i) => i.role === "palanca" && i.applicable && ids.includes(i.id));

export const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Variables que se pueden activar (simuladas y aplicables) frente a las «no simuladas». */
export function splitItems(items: VariableItem[]): { usable: VariableItem[]; notSimulated: VariableItem[] } {
  return { usable: items.filter((i) => i.applicable), notSimulated: items.filter((i) => !i.applicable && i.level === "B") };
}
