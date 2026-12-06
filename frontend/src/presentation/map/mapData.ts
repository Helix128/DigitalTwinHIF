import type { FeatureCollection, Feature, LineString, Point } from "geojson";
import type { ComparisonResult, Network, SimulationRunResult } from "../../domain/types";

export const LOCAL_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: "bg", type: "background" as const, paint: { "background-color": "#0f172a" } }],
};
/** Fondo con calles reales (OpenFreeMap Positron, datos OSM). Si `style.load` no llega, ScenarioMap cae a LOCAL_STYLE. */
export const REMOTE_STYLE: string =
  import.meta.env.VITE_MAPLIBRE_STYLE_URL || "https://tiles.openfreemap.org/styles/positron";

export interface MapFrame { links: FeatureCollection<LineString>; nodes: FeatureCollection<Point>; ext: FeatureCollection<Point> }

export function spilloverLinkIds(c: ComparisonResult | null): Set<string> {
  return new Set(c ? c.spillover_alerts.map((a) => a.link_id) : []);
}

/** Construye GeoJSON de un escenario en el instante idx (o agregados si no hay timeline). */
export function buildFrame(
  network: Network, run: SimulationRunResult | null, idx: number, alertIds: Set<string>,
): MapFrame {
  const tl = run?.timeline ?? [];
  const pt = tl.length ? tl[Math.min(idx, tl.length - 1)] : null;
  const metrics = new Map((run?.link_metrics ?? []).map((m) => [m.link_id, m]));
  const links: Feature<LineString>[] = [];
  const ext: Feature<Point>[] = [];
  for (const l of network.links) {
    const m = metrics.get(l.id);
    const q = pt ? (pt.link_queues[l.id] ?? 0) : (m?.max_queue_veh ?? 0);
    const e = pt ? (pt.external_queues[l.id] ?? 0) : (m?.max_external_queue_veh ?? 0);
    const spill = pt ? pt.spillback_links.includes(l.id) : (m?.spillback_steps ?? 0) > 0;
    const ratio = Math.min(1, q / Math.max(1, l.storage_capacity_veh));
    const coords = l.coordinates.map((p) => [p.lon, p.lat]);
    links.push({
      type: "Feature", geometry: { type: "LineString", coordinates: coords },
      properties: { id: l.id, name: l.name, q, cap: l.storage_capacity_veh, e, ratio, spill: spill || alertIds.has(l.id), alert: alertIds.has(l.id) },
    });
    if (e > 0 && coords.length) {
      ext.push({ type: "Feature", geometry: { type: "Point", coordinates: coords[0] }, properties: { e, label: `${e} ext.` } });
    }
  }
  const nodes: Feature<Point>[] = network.intersections.map((i) => ({
    type: "Feature", geometry: { type: "Point", coordinates: [i.location.lon, i.location.lat] }, properties: { name: i.name },
  }));
  return {
    links: { type: "FeatureCollection", features: links },
    nodes: { type: "FeatureCollection", features: nodes },
    ext: { type: "FeatureCollection", features: ext },
  };
}
