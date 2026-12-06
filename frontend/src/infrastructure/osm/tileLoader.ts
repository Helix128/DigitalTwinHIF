import { isTileFresh, osmTileKey, type OsmFeature, type OsmTile } from "../../domain/osm";
import { OverpassError } from "./overpassStream";

/** Dependencias inyectadas (red, caché, reloj): el cargador no toca `fetch` ni `caches` directamente. */
export interface TileLoaderDeps {
  /** Descarga una tesela en streaming; llama `onFeature` por cada feature apenas llega. */
  fetchTile(tile: OsmTile, endpoint: string, signal: AbortSignal, onFeature: (f: OsmFeature) => void): Promise<void>;
  cacheGet?(key: string): Promise<{ storedAt: number; features: OsmFeature[] } | null>;
  cachePut?(key: string, features: OsmFeature[], storedAt: number): Promise<void>;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
}
export interface TileProgressBatch { features: OsmFeature[]; done: number; failed: number; total: number; cached: number }
export interface TileLoaderOptions {
  tiles: OsmTile[]; endpoints: string[]; signal: AbortSignal; emit: (b: TileProgressBatch) => void;
  concurrency?: number; maxAttempts?: number; backoffMs?: number; batchIntervalMs?: number;
}

/**
 * Carga teselas en orden (espiral), concurrencia ≤ 2, caché por tesela con TTL, reintento con backoff exponencial
 * ante 429/5xx/timeouts y rotación de endpoint. Emite lotes agregados (≤ 1 por `batchIntervalMs`, por defecto 250 ms ⇒ ≤ 4/s).
 * Resuelve con el nº de teselas fallidas; si se aborta, resuelve sin emitir más.
 */
export async function loadTiles(opts: TileLoaderOptions, deps: TileLoaderDeps): Promise<{ failed: number; done: number }> {
  const { tiles, endpoints, signal } = opts;
  const concurrency = Math.max(1, Math.min(2, opts.concurrency ?? 2));
  const maxAttempts = opts.maxAttempts ?? 4, backoff = opts.backoffMs ?? 1000, interval = opts.batchIntervalMs ?? 250;
  let done = 0, failed = 0, cached = 0, next = 0;
  let buf: OsmFeature[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (signal.aborted) return;
    const features = buf; buf = [];
    opts.emit({ features, done, failed, total: tiles.length, cached });
  };
  const schedule = () => { if (!timer && !signal.aborted) timer = setTimeout(flush, interval); };
  const push = (f: OsmFeature) => { buf.push(f); schedule(); };

  const one = async (tile: OsmTile) => {
    const key = osmTileKey(tile.bbox);
    const hit = deps.cacheGet ? await deps.cacheGet(key).catch(() => null) : null;
    if (hit && isTileFresh(hit.storedAt, deps.now())) { for (const f of hit.features) buf.push(f); cached++; done++; schedule(); return; }
    for (let attempt = 0; attempt < maxAttempts && !signal.aborted; attempt++) {
      const got: OsmFeature[] = [];
      try {
        await deps.fetchTile(tile, endpoints[(tile.i + tile.j + attempt) % endpoints.length] ?? endpoints[0], signal, (f) => { got.push(f); push(f); });
        done++;
        if (deps.cachePut) await deps.cachePut(key, got, deps.now()).catch(() => undefined);
        schedule();
        return;
      } catch (err) {
        if (signal.aborted) return;
        const retryable = err instanceof OverpassError ? err.retryable : true;
        if (!retryable || attempt === maxAttempts - 1) break;
        await deps.sleep(backoff * 2 ** attempt, signal).catch(() => undefined);
      }
    }
    if (!signal.aborted) { failed++; done++; schedule(); }
  };

  const lane = async () => { while (!signal.aborted) { const i = next++; if (i >= tiles.length) return; await one(tiles[i]); } };
  await Promise.all(Array.from({ length: concurrency }, lane));
  if (!signal.aborted) flush();
  else if (timer) clearTimeout(timer);
  return { failed, done };
}
