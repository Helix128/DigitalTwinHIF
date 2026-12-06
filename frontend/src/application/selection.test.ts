import { describe, expect, it } from "vitest";
import { effectiveHighlight, eventsForLink, linkForEvent, reconcileEvent, shouldClearOnEscape } from "./selection";
import type { TimelineEvent } from "./timeline/events";

const ev = (id: string, linkIds?: string[]): TimelineEvent => ({ id, kind: "derrame", t: 0, label: id, title: id, detail: "", linkIds });
const events = [ev("a", ["L1", "L2"]), ev("b", ["L2"]), ev("c"), ev("d", [])];
const ctx = { key: "Escape", defaultPrevented: false, tag: "BODY", editable: false, inDialog: false, popupOpen: false, hasSelection: true };

describe("selección coordinada", () => {
  it("lista los hitos que aluden al tramo", () => {
    expect(eventsForLink(events, "L2")).toEqual(["a", "b"]);
    expect(eventsForLink(events, "L1")).toEqual(["a"]);
    expect(eventsForLink(events, "L9")).toEqual([]);
    expect(eventsForLink(events, null)).toEqual([]);
  });
  it("elegir un hito selecciona su tramo, conservando el vigente si pertenece", () => {
    expect(linkForEvent(events[0], null)).toBe("L1");
    expect(linkForEvent(events[0], "L2")).toBe("L2");
    expect(linkForEvent(events[0], "L9")).toBe("L1");
    expect(linkForEvent(events[2], "L9")).toBe("L9");
    expect(linkForEvent(events[3], null)).toBeNull();
    expect(linkForEvent(undefined, "L1")).toBe("L1");
  });
  it("el hito seleccionado se libera al cambiar a un tramo ajeno", () => {
    expect(reconcileEvent(events, "a", "L2")).toBe("a");
    expect(reconcileEvent(events, "b", "L1")).toBeNull();
    expect(reconcileEvent(events, "b", null)).toBeNull();
    expect(reconcileEvent(events, "c", null)).toBe("c");
    expect(reconcileEvent(events, "zz", "L1")).toBeNull();
    expect(reconcileEvent(events, null, "L1")).toBeNull();
  });
  it("el cursor prima sobre la selección en el resaltado", () => {
    expect(effectiveHighlight("L1", "L2")).toBe("L1");
    expect(effectiveHighlight(null, "L2")).toBe("L2");
    expect(effectiveHighlight(null, null)).toBeNull();
  });
  it("Escape limpia salvo que lo consuma otro control", () => {
    expect(shouldClearOnEscape(ctx)).toBe(true);
    expect(shouldClearOnEscape({ ...ctx, tag: "BUTTON" })).toBe(true);
    expect(shouldClearOnEscape({ ...ctx, tag: "INPUT", inputType: "range" })).toBe(true);
    expect(shouldClearOnEscape({ ...ctx, tag: "INPUT", inputType: "text" })).toBe(false);
    expect(shouldClearOnEscape({ ...ctx, tag: "SELECT" })).toBe(false);
    expect(shouldClearOnEscape({ ...ctx, inDialog: true })).toBe(false);
    expect(shouldClearOnEscape({ ...ctx, popupOpen: true })).toBe(false);
    expect(shouldClearOnEscape({ ...ctx, defaultPrevented: true })).toBe(false);
    expect(shouldClearOnEscape({ ...ctx, hasSelection: false })).toBe(false);
    expect(shouldClearOnEscape({ ...ctx, key: "Enter" })).toBe(false);
  });
});
