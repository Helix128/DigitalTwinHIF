import type { OsmBatch, OsmLoadResult, OsmSource } from "../../application/osm/ports";
import type { OsmTile } from "../../domain/osm";
import type { WorkerIn, WorkerOut } from "./osm.worker";

/** Endpoint principal y alterno de Overpass (el cargador alterna ante 429/504). */
export const OVERPASS_ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];

/** Fuente OSM real: un Web Worker módulo por carga; `abort` lo termina. */
export function createWorkerOsmSource(endpoints: string[] = OVERPASS_ENDPOINTS): OsmSource {
  return {
    load(tiles: OsmTile[], onBatch: (b: OsmBatch) => void, signal: AbortSignal): Promise<OsmLoadResult> {
      return new Promise((resolve, reject) => {
        if (signal.aborted) { resolve({ done: 0, failed: 0 }); return; }
        const worker = new Worker(new URL("./osm.worker.ts", import.meta.url), { type: "module" });
        const end = () => { signal.removeEventListener("abort", onAbort); worker.terminate(); };
        const onAbort = () => { try { worker.postMessage({ type: "abort" } satisfies WorkerIn); } catch { /* ya cerrado */ } end(); resolve({ done: 0, failed: 0 }); };
        signal.addEventListener("abort", onAbort, { once: true });
        worker.onmessage = (ev: MessageEvent<WorkerOut>) => {
          const m = ev.data;
          if (m.type === "batch") onBatch({ features: m.features, done: m.done, failed: m.failed, total: m.total, cached: m.cached });
          else if (m.type === "done") { end(); resolve({ done: m.done, failed: m.failed }); }
          else { end(); reject(new Error(m.message)); }
        };
        worker.onerror = (e) => { end(); reject(new Error(e.message || "Error en el worker OSM")); };
        worker.postMessage({ type: "start", tiles, endpoints } satisfies WorkerIn);
      });
    },
  };
}
