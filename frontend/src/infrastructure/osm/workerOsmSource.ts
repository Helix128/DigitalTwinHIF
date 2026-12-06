import type {
  GeodataSourceId,
  OsmBatch,
  OsmLoadResult,
  OsmSource,
  SupplementalGeoRequest,
  SupplementalGeoResult,
} from "../../application/osm/ports";
import type { OsmFeature, OsmTile } from "../../domain/osm";
import type { WorkerIn, WorkerOut } from "./osm.worker";
import { extractVectorTileFallback, SPARSE_BUILDING_THRESHOLD } from "./vectorTileFallback";
import { fetchChileGeoFallback, isChileBbox, type ChileGeoFallbackOptions } from "./chileGeoFallback";

/** Espejos saludables de Overpass en orden de rotación (el cargador rota y evita espejos en enfriamiento ante 429/5xx). */
export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

export interface WorkerOsmSourceOptions {
  endpoints?: string[];
  chileFallback?: ChileGeoFallbackOptions;
}

/**
 * Ejecuta el pipeline de respaldo multi-fuente cuando Overpass devuelve < 8 edificios o falla:
 * 1) Teselas vectoriales cargadas en MapLibre (`querySourceFeatures`)
 * 2) Endpoints públicos chilenos (ArcGIS REST / GeoJSON, timeout estricto 4 s) si la zona sigue escasa dentro de Chile.
 */
export async function runMultiSourceFallback(
  opts: SupplementalGeoRequest,
  chileOpts?: ChileGeoFallbackOptions,
): Promise<SupplementalGeoResult> {
  const accumulated: OsmFeature[] = [...opts.existingFeatures];
  const added: OsmFeature[] = [];
  const sources: GeodataSourceId[] = [];
  let roadsCount = 0;

  if (opts.signal.aborted) {
    return { features: [], roadsCount: 0, sources: [] };
  }

  const map = opts.getVectorMap?.();
  if (map) {
    const vt = extractVectorTileFallback(map, accumulated, { bbox: opts.bbox });
    if (vt.buildings.length > 0 || vt.roads.length > 0) {
      added.push(...vt.buildings);
      accumulated.push(...vt.buildings);
      roadsCount += vt.roads.length;
      sources.push("vector_tiles");
    }
  }

  const buildingCount = accumulated.filter((f) => f.k === "b").length;
  if (!opts.signal.aborted && buildingCount < SPARSE_BUILDING_THRESHOLD && isChileBbox(opts.bbox)) {
    const cl = await fetchChileGeoFallback(opts.bbox, accumulated, {
      ...chileOpts,
      signal: opts.signal,
    });
    if (cl.buildings.length > 0 || cl.roads.length > 0) {
      added.push(...cl.buildings);
      roadsCount += cl.roads.length;
      sources.push("chile_open_data");
    }
  }

  return { features: added, roadsCount, sources };
}

/** Fuente OSM real: un Web Worker módulo por carga + respaldo multi-fuente; `abort` lo termina. */
export function createWorkerOsmSource(endpointsOrOpts: string[] | WorkerOsmSourceOptions = OVERPASS_ENDPOINTS): OsmSource {
  const opts: WorkerOsmSourceOptions = Array.isArray(endpointsOrOpts)
    ? { endpoints: endpointsOrOpts }
    : endpointsOrOpts;
  const endpoints = opts.endpoints?.length ? opts.endpoints : OVERPASS_ENDPOINTS;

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
          if (m.type === "batch") onBatch({ features: m.features, tileFeatures: m.tileFeatures, done: m.done, failed: m.failed, total: m.total, cached: m.cached, mirrors: m.mirrors });
          else if (m.type === "done") { end(); resolve({ done: m.done, failed: m.failed }); }
          else { end(); reject(new Error(m.message)); }
        };
        worker.onerror = (e) => { end(); reject(new Error(e.message || "Error en el worker OSM")); };
        worker.postMessage({ type: "start", tiles, endpoints } satisfies WorkerIn);
      });
    },
    seedFromVectorTiles(req: Omit<SupplementalGeoRequest, "signal">): SupplementalGeoResult {
      const map = req.getVectorMap?.();
      if (!map) return { features: [], roadsCount: 0, sources: [] };
      const vt = extractVectorTileFallback(map, req.existingFeatures, { bbox: req.bbox });
      const hasData = vt.buildings.length > 0 || vt.roads.length > 0;
      return {
        features: vt.buildings,
        roadsCount: vt.roads.length,
        sources: hasData ? ["vector_tiles"] : [],
      };
    },
    loadFallback(req: SupplementalGeoRequest): Promise<SupplementalGeoResult> {
      return runMultiSourceFallback(req, opts.chileFallback);
    },
  };
}
