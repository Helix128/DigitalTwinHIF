import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { Network } from "../../domain/types";
import { expandedBbox, spiralTiles, type OsmFeature, type OsmTile } from "../../domain/osm";

export interface CityPoint { id: string; lon: number; lat: number }
export interface CityCounts { buildings: number; parks: number; trees: number; signals: number; assumedHeights: number }
/** Instantánea inmutable de la ciudad cargada (la consume la vista 2.5D). `version` crece con cada lote. */
export interface CityScene {
  version: number; buildings: FeatureCollection<Polygon>; parks: FeatureCollection<Polygon>;
  trees: readonly CityPoint[]; signals: readonly CityPoint[]; counts: CityCounts;
}
export const EMPTY_SCENE: CityScene = {
  version: 0, buildings: { type: "FeatureCollection", features: [] }, parks: { type: "FeatureCollection", features: [] },
  trees: [], signals: [], counts: { buildings: 0, parks: 0, trees: 0, signals: 0, assumedHeights: 0 },
};

const poly = (r: number[]): Polygon => {
  const c: [number, number][] = [];
  for (let i = 0; i + 1 < r.length; i += 2) c.push([r[i], r[i + 1]]);
  return { type: "Polygon", coordinates: [c] };
};

/** Acumula lotes (con deduplicación por id: una geometría que cruza teselas llega repetida). */
export class CityAccumulator {
  private seen = new Set<string>();
  private b: Feature<Polygon>[] = []; private p: Feature<Polygon>[] = [];
  private t: CityPoint[] = []; private s: CityPoint[] = [];
  private assumed = 0; private version = 0;

  /** Devuelve cuántas features nuevas se añadieron. */
  add(features: readonly OsmFeature[]): number {
    let n = 0;
    for (const f of features) {
      const key = `${f.k}${f.id}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key); n++;
      if (f.k === "b") { if (f.hs === "assumed") this.assumed++; this.b.push({ type: "Feature", geometry: poly(f.r), properties: { height: f.h, height_source: f.hs, id: f.id } }); }
      else if (f.k === "p") this.p.push({ type: "Feature", geometry: poly(f.r), properties: { id: f.id } });
      else if (f.k === "t") this.t.push({ id: f.id, lon: f.x, lat: f.y });
      else this.s.push({ id: f.id, lon: f.x, lat: f.y });
    }
    if (n) this.version++;
    return n;
  }
  get counts(): CityCounts { return { buildings: this.b.length, parks: this.p.length, trees: this.t.length, signals: this.s.length, assumedHeights: this.assumed }; }
  scene(): CityScene {
    return { version: this.version, buildings: { type: "FeatureCollection", features: this.b.slice() }, parks: { type: "FeatureCollection", features: this.p.slice() },
      trees: this.t.slice(), signals: this.s.slice(), counts: this.counts };
  }
}

/** Teselas (espiral) que cubren la caja de la red del caso + margen. */
export function tilesForNetwork(network: Network): OsmTile[] {
  const pts = [...network.links.flatMap((l) => l.coordinates), ...network.intersections.map((i) => i.location), network.center];
  const bb = expandedBbox(pts);
  return bb ? spiralTiles(bb) : [];
}
