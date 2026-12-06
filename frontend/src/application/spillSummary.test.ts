import { describe, expect, it } from "vitest";
import { spillLine, spillSummary } from "./spillSummary";
import type { TimelinePoint } from "../domain/types";

const pt = (time_s: number, spill: string[]): TimelinePoint => ({ time_s, link_queues: {}, external_queues: {}, spillback_links: spill, completed_so_far: 0 });
const name = (id: string) => id.toUpperCase();

describe("spillSummary", () => {
  it("sin timeline declara que no puede afirmar", () => {
    expect(spillSummary({ timeline: [] }).hasTimeline).toBe(false);
    expect(spillLine("Base", { timeline: [] }, name)).toMatch(/sin línea de tiempo/);
  });
  it("sin derrame en ninguna muestra", () => {
    const r = { timeline: [pt(0, []), pt(5, [])] };
    expect(spillSummary(r)).toMatchObject({ hasTimeline: true, firstTimeS: null });
    expect(spillLine("Base", r, name)).toMatch(/sin derrame instantáneo/);
  });
  it("primer instante y tramos, aunque la timeline venga desordenada", () => {
    const r = { timeline: [pt(20, ["a", "b"]), pt(10, ["a"]), pt(0, [])] };
    const s = spillSummary(r);
    expect(s.firstTimeS).toBe(10);
    expect(s.linkIdsAtFirst).toEqual(["a"]);
    expect(s.allLinkIds.sort()).toEqual(["a", "b"]);
    expect(spillLine("Propuesta", r, name)).toBe("Propuesta: primer derrame en t = 10 s en A (tramos con derrame en algún instante: A, B).");
  });
});
