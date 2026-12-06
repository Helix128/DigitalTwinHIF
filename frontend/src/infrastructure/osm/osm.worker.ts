/// <reference lib="webworker" />
/**
 * Web Worker OSM: descarga teselas de Overpass en streaming, las convierte a features compactas y las envía por lotes.
 * Privacidad: solo se envía la caja de la tesela (consulta pública); ningún dato del usuario.
 */
import { overpassQuery, type OsmFeature, type OsmTile } from "../../domain/osm";
import type { TileFeatureGroup } from "../../application/osm/ports";
import { loadTiles, type TileLoaderDeps } from "./tileLoader";
import { streamOverpassResponse } from "./overpassStream";

export type WorkerIn = { type: "start"; tiles: OsmTile[]; endpoints: string[] } | { type: "abort" };
export type WorkerOut =
  | { type: "batch"; features: OsmFeature[]; tileFeatures?: TileFeatureGroup[]; done: number; failed: number; total: number; cached: number; mirrors?: string[] }
  | { type: "done"; failed: number; done: number } | { type: "error"; message: string };

const CACHE_NAME = "remus-osm-v1";
const TILE_TIMEOUT_MS = 28_000;
const cacheUrl = (key: string) => `https://remus-osm-cache.invalid/${encodeURIComponent(key)}`;
let ctl: AbortController | null = null;

const deps: TileLoaderDeps = {
  async fetchTile(tile, endpoint, signal, onFeature) {
    const reqCtl = new AbortController();
    const onAbort = () => reqCtl.abort(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => reqCtl.abort(new DOMException("timeout", "TimeoutError")), TILE_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        body: new URLSearchParams({ data: overpassQuery(tile.bbox) }),
        signal: reqCtl.signal,
        headers: { Accept: "application/json" },
      });
      await streamOverpassResponse(res, onFeature, reqCtl.signal);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  },
  async cacheGet(key) {
    if (typeof caches === "undefined") return null;
    const hit = await (await caches.open(CACHE_NAME)).match(cacheUrl(key));
    if (!hit) return null;
    return { storedAt: Number(hit.headers.get("x-stored-at")), features: (await hit.json()) as OsmFeature[] };
  },
  async cachePut(key, features, storedAt) {
    if (typeof caches === "undefined") return;
    await (await caches.open(CACHE_NAME)).put(cacheUrl(key), new Response(JSON.stringify(features), { headers: { "x-stored-at": String(storedAt), "content-type": "application/json" } }));
  },
  sleep: (ms, signal) => new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("abortado", "AbortError")); }, { once: true });
  }),
  now: () => Date.now(),
};

const post = (m: WorkerOut) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data;
  if (m.type === "abort") { ctl?.abort(); return; }
  ctl?.abort();
  const c = (ctl = new AbortController());
  loadTiles({ tiles: m.tiles, endpoints: m.endpoints, signal: c.signal, emit: (b) => post({ type: "batch", ...b }) }, deps)
    .then((r) => { if (!c.signal.aborted) post({ type: "done", ...r }); })
    .catch((e: unknown) => { if (!c.signal.aborted) post({ type: "error", message: e instanceof Error ? e.message : String(e) }); });
};
