import { describe, expect, it } from "vitest";
import { expandedBbox, spiralTiles, type OsmFeature } from "../../domain/osm";
import { loadTiles, type TileLoaderDeps, type TileProgressBatch } from "./tileLoader";
import { OverpassError } from "./overpassStream";

const tiles = spiralTiles(expandedBbox([{ lon: -70.6, lat: -33.417 }, { lon: -70.598, lat: -33.415 }], 100)!).slice(0, 4);
const feat = (id: string): OsmFeature => ({ k: "t", id, x: 0, y: 0 });
const base = (over: Partial<TileLoaderDeps>): TileLoaderDeps => ({
  fetchTile: async (t, _e, _s, on) => on(feat(`t${t.id}`)), sleep: async () => undefined, now: () => 1000, ...over,
});
const run = async (deps: TileLoaderDeps, extra = {}) => {
  const batches: TileProgressBatch[] = [];
  const ac = new AbortController();
  const r = await loadTiles({ tiles, endpoints: ["A", "B"], signal: ac.signal, emit: (b) => batches.push(b), batchIntervalMs: 0, ...extra }, deps);
  return { r, batches, all: batches.flatMap((b) => b.features) };
};

describe("cargador de teselas", () => {
  it("carga todas con progreso real y respeta concurrencia ≤ 2", async () => {
    let active = 0, peak = 0;
    const { r, batches, all } = await run(base({ fetchTile: async (t, _e, _s, on) => { active++; peak = Math.max(peak, active); await new Promise((x) => setTimeout(x, 5)); on(feat(t.id)); active--; } }));
    expect(peak).toBeLessThanOrEqual(2);
    expect(r).toEqual({ failed: 0, done: tiles.length });
    expect(all).toHaveLength(tiles.length);
    expect(batches.at(-1)).toMatchObject({ done: tiles.length, total: tiles.length, failed: 0 });
  });
  it("reintenta con backoff y cambia de endpoint ante 429/504", async () => {
    const seen: string[] = [], sleeps: number[] = [];
    let n = 0;
    const { r } = await run(base({
      fetchTile: async (t, e, _s, on) => { seen.push(e); if (n++ < 2) throw new OverpassError("429", 429, true); on(feat(t.id)); },
      sleep: async (ms) => { sleeps.push(ms); },
    }), { tiles: tiles.slice(0, 1), concurrency: 1, backoffMs: 100 });
    expect(r.failed).toBe(0);
    expect(new Set(seen).size).toBe(2);
    expect(sleeps).toEqual([100, 200]);
  });
  it("marca tesela fallida tras agotar intentos y no reintenta errores no recuperables", async () => {
    let calls = 0;
    const { r } = await run(base({ fetchTile: async () => { calls++; throw new OverpassError("400", 400, false); } }), { tiles: tiles.slice(0, 1) });
    expect(r.failed).toBe(1); expect(calls).toBe(1);
    calls = 0;
    const r2 = await run(base({ fetchTile: async () => { calls++; throw new OverpassError("504", 504, true); } }), { tiles: tiles.slice(0, 1), maxAttempts: 3 });
    expect(r2.r.failed).toBe(1); expect(calls).toBe(3);
  });
  it("usa la caché fresca sin red y descarta la vencida", async () => {
    let fetched = 0;
    const store = new Map<string, { storedAt: number; features: OsmFeature[] }>();
    const deps = base({
      fetchTile: async (t, _e, _s, on) => { fetched++; on(feat(t.id)); },
      cacheGet: async (k) => store.get(k) ?? null, cachePut: async (k, features, storedAt) => { store.set(k, { features, storedAt }); },
    });
    await run(deps);
    expect(fetched).toBe(tiles.length);
    const second = await run(deps);
    expect(fetched).toBe(tiles.length);
    expect(second.batches.at(-1)?.cached).toBe(tiles.length);
    const old = base({ ...deps, now: () => 1000 + 8 * 24 * 3600e3 });
    await run(old);
    expect(fetched).toBe(tiles.length * 2);
  });
  it("abortar detiene todo sin emitir más", async () => {
    const ac = new AbortController();
    const batches: TileProgressBatch[] = [];
    const p = loadTiles({ tiles, endpoints: ["A"], signal: ac.signal, emit: (b) => batches.push(b), batchIntervalMs: 0 },
      base({ fetchTile: (_t, _e, s) => new Promise((_res, rej) => s.addEventListener("abort", () => rej(new DOMException("a", "AbortError")))) }));
    ac.abort();
    await p;
    expect(batches).toHaveLength(0);
  });
});
