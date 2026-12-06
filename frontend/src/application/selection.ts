/**
 * Selección coordinada (Overdrive A): un único tramo seleccionado (`linkId`) y, opcionalmente, un hito de la línea de tiempo.
 * Funciones puras: el contenedor (Workspace/ComparisonMap) solo las aplica a su estado.
 */
import type { TimelineEvent } from "./timeline/events";

/** Ids de hitos que aluden al tramo (los hitos de red completa, sin `linkIds`, no se relacionan con ningún tramo). */
export function eventsForLink(events: readonly TimelineEvent[], linkId: string | null): string[] {
  if (!linkId) return [];
  return events.filter((e) => e.linkIds?.includes(linkId)).map((e) => e.id);
}

/** Tramo que se selecciona al elegir un hito: conserva el tramo vigente si el hito lo incluye; si no, el primero del hito; sin tramos, no cambia. */
export function linkForEvent(event: TimelineEvent | undefined, current: string | null): string | null {
  const ids = event?.linkIds ?? [];
  if (ids.length === 0) return current;
  return current && ids.includes(current) ? current : ids[0];
}

/** Un hito seleccionado sigue vigente si es de red completa o si alude al tramo seleccionado; si no, se libera. */
export function reconcileEvent(events: readonly TimelineEvent[], eventId: string | null, linkId: string | null): string | null {
  if (!eventId) return null;
  const e = events.find((x) => x.id === eventId);
  if (!e) return null;
  if (!e.linkIds || e.linkIds.length === 0) return eventId;
  return linkId && e.linkIds.includes(linkId) ? eventId : null;
}

/** El resaltado efectivo es el del cursor/foco y, sin él, el tramo seleccionado. */
export const effectiveHighlight = (hover: string | null, selected: string | null) => hover ?? selected;

export interface EscapeContext {
  key: string; defaultPrevented: boolean; tag: string; inputType?: string; editable: boolean; inDialog: boolean;
  popupOpen: boolean; hasSelection: boolean;
}
/** Escape limpia la selección salvo que ya lo consuma otro control (campo de texto, select, diálogo, burbuja abierta). */
export function shouldClearOnEscape(c: EscapeContext): boolean {
  if (c.key !== "Escape" || c.defaultPrevented || !c.hasSelection || c.inDialog || c.popupOpen || c.editable) return false;
  const tag = c.tag.toUpperCase();
  if (tag === "SELECT" || tag === "TEXTAREA") return false;
  if (tag === "INPUT" && c.inputType !== "range" && c.inputType !== "checkbox" && c.inputType !== "button") return false;
  return true;
}
