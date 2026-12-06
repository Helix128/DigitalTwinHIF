import { describe, expect, it } from "vitest";
import { createElementScanner } from "./elementScanner";
import { streamOverpassResponse } from "./overpassStream";

const payload = JSON.stringify({
  version: 0.6, generator: "Overpass", osm3s: { copyright: "x" },
  elements: [
    { type: "node", id: 1, lat: -33.4, lon: -70.6, tags: { natural: "tree", name: "Árbol \"raro\" \\ ñandú 🌳 }{" } },
    { type: "way", id: 2, tags: { building: "yes", "building:levels": "4", name: "Torre ] [ 日本語" }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 0, lon: 0 }] },
    { type: "node", id: 3, lat: 1, lon: 2, tags: { highway: "traffic_signals" } },
  ],
  remark: "ok",
});
const bytes = new TextEncoder().encode(payload);

describe("escáner JSON incremental", () => {
  it("emite todos los elementos con cortes en cada byte (UTF-8, escapes, llaves en cadenas)", () => {
    for (let cut = 1; cut < bytes.length; cut++) {
      const dec = new TextDecoder(), got: unknown[] = [];
      const sc = createElementScanner((e) => got.push(e));
      sc.push(dec.decode(bytes.slice(0, cut), { stream: true }));
      sc.push(dec.decode(bytes.slice(cut), { stream: true }));
      expect(got.length, `corte ${cut}`).toBe(3);
      expect((got[0] as { tags: { name: string } }).tags.name).toBe("Árbol \"raro\" \\ ñandú 🌳 }{");
      expect(sc.end().complete).toBe(true);
    }
  });
  it("trozos de 1 byte", () => {
    const dec = new TextDecoder(), got: unknown[] = [];
    const sc = createElementScanner((e) => got.push(e));
    for (const b of bytes) sc.push(dec.decode(new Uint8Array([b]), { stream: true }));
    expect(got).toHaveLength(3);
  });
  it("emite cada objeto antes de terminar la respuesta", () => {
    const got: unknown[] = [];
    const sc = createElementScanner((e) => got.push(e));
    sc.push('{"elements":[{"type":"node","id":1},{"type":"node","id":2},{"type":"no');
    expect(got).toHaveLength(2);
    expect(sc.end().complete).toBe(false);
  });
  it("detecta remark de error", () => {
    const sc = createElementScanner(() => undefined);
    sc.push('{"elements":[],"remark":"runtime error: Query timed out"}');
    expect(sc.end()).toMatchObject({ complete: true, remark: "runtime error: Query timed out" });
  });
});

const streamOf = (chunks: Uint8Array[]) => new ReadableStream<Uint8Array>({ start(c) { chunks.forEach((x) => c.enqueue(x)); c.close(); } });

describe("lectura de respuesta en streaming", () => {
  it("convierte a features mientras llegan los trozos", async () => {
    const mid = 90;
    const res = new Response(streamOf([bytes.slice(0, mid), bytes.slice(mid)]));
    const out: string[] = [];
    await streamOverpassResponse(res, (f) => out.push(f.k));
    expect(out).toEqual(["t", "b", "s"]);
  });
  it("HTTP 429 es reintentable; runtime error también", async () => {
    await expect(streamOverpassResponse(new Response("x", { status: 429 }), () => undefined)).rejects.toMatchObject({ status: 429, retryable: true });
    const bad = new Response(JSON.stringify({ elements: [], remark: "runtime error: out of memory" }));
    await expect(streamOverpassResponse(bad, () => undefined)).rejects.toMatchObject({ retryable: true });
  });
  it("HTTP 400 no es reintentable", async () => {
    await expect(streamOverpassResponse(new Response("x", { status: 400 }), () => undefined)).rejects.toMatchObject({ retryable: false });
  });
});

import { readFileSync } from "node:fs";
describe("muestra real de Overpass (overpass.osm.ch, ODbL; salida `out tags geom` con saltos de línea)", () => {
  const raw = new Uint8Array(readFileSync(new URL("./__fixtures__/overpass-osm-ch-sample.json", import.meta.url)));
  const total = (JSON.parse(new TextDecoder().decode(raw)) as { elements: unknown[] }).elements.length;
  it("emite todos los elementos con cualquier corte de bytes", () => {
    for (let cut = 1; cut < raw.length; cut += 7) {
      const dec = new TextDecoder(); let n = 0;
      const sc = createElementScanner(() => { n++; });
      sc.push(dec.decode(raw.slice(0, cut), { stream: true })); sc.push(dec.decode(raw.slice(cut), { stream: true }));
      expect(n, `corte ${cut}`).toBe(total);
    }
  });
  it("convierte a features de semáforo/árbol/edificio", async () => {
    const out: string[] = [];
    await streamOverpassResponse(new Response(streamOf([raw.slice(0, 1500), raw.slice(1500)])), (f) => out.push(f.k));
    expect(out.length).toBeGreaterThan(0);
    expect(new Set(out).has("s")).toBe(true);
  });
});
