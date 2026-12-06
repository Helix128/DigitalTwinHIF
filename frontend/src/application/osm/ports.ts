import type { OsmFeature, OsmTile } from "../../domain/osm";

export interface OsmBatch { features: OsmFeature[]; done: number; failed: number; total: number; cached: number }
export interface OsmLoadResult { done: number; failed: number }
/** Puerto de descarga OSM por streaming: lotes por teselas; `signal` cancela todo (cambio de caso/proyecto, desmontaje). */
export interface OsmSource {
  load(tiles: OsmTile[], onBatch: (b: OsmBatch) => void, signal: AbortSignal): Promise<OsmLoadResult>;
}
