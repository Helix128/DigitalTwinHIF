import type { Bbox, OsmFeature, OsmTile } from "../../domain/osm";

export type GeodataSourceId = "overpass" | "vector_tiles" | "chile_open_data" | "inferred_blocks" | "case_layer";

export interface VectorTileQueryFeature {
  id?: string | number;
  geometry: { type: string; coordinates: unknown } | null;
  properties?: Record<string, unknown> | null;
  layer?: { id?: string; "source-layer"?: string } | null;
  sourceLayer?: string;
}

export interface VectorTileQueryLike {
  getStyle?(): { sources?: Record<string, { type?: string } | undefined> } | undefined;
  querySourceFeatures(
    sourceId: string,
    parameters?: { sourceLayer?: string; filter?: unknown },
  ): readonly VectorTileQueryFeature[];
}

export interface TileFeatureGroup {
  tileKey: string;
  features: OsmFeature[];
}

export interface OsmBatch {
  features: OsmFeature[];
  tileFeatures?: TileFeatureGroup[];
  done: number;
  failed: number;
  total: number;
  cached: number;
  mirrors?: string[];
}
export interface OsmLoadResult { done: number; failed: number }

export interface SupplementalGeoRequest {
  bbox: Bbox;
  existingFeatures: readonly OsmFeature[];
  getVectorMap?: () => VectorTileQueryLike | null | undefined;
  signal: AbortSignal;
}

export interface SupplementalGeoResult {
  features: OsmFeature[];
  roadsCount?: number;
  sources: GeodataSourceId[];
}

/** Puerto de descarga OSM por streaming: lotes por teselas; `signal` cancela todo (cambio de caso/proyecto, desmontaje). */
export interface OsmSource {
  load(tiles: OsmTile[], onBatch: (b: OsmBatch) => void, signal: AbortSignal): Promise<OsmLoadResult>;
  seedFromVectorTiles?(req: Omit<SupplementalGeoRequest, "signal">): SupplementalGeoResult;
  loadFallback?(opts: SupplementalGeoRequest): Promise<SupplementalGeoResult>;
}
