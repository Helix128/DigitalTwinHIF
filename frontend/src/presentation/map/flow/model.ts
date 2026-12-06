import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import type { Network, SimulationRunResult } from "../../../domain/types";

/** Fuentes GeoJSON de un instante t. `particles` vacío si no hay línea de tiempo o hay reduced-motion. */
export interface MapFrame {
  links: FeatureCollection<LineString>; queues: FeatureCollection<LineString>;
  nodes: FeatureCollection<Point>; ext: FeatureCollection<Point>; particles: FeatureCollection<Point>;
}

/** Metros visuales por segundo REAL (a 1×) de una partícula en tramo libre; se atenúa con (1 − ocupación). */
const V_VISUAL_MPS = 90;
/** A 1× la línea de tiempo completa dura ~24 s reales. */
export const PLAYBACK_SECONDS = 24;
const MIN_SPEED_SHARE = 0.04;

const M_LAT = 110540, M_LON = 111320;
interface LinkGeo { coords: [number, number][]; cum: number[]; len: number }
function geoOf(coordinates: { lon: number; lat: number }[]): LinkGeo {
  const coords = coordinates.map((p) => [p.lon, p.lat] as [number, number]);
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    const k = Math.cos((coords[i][1] * Math.PI) / 180);
    cum.push(cum[i - 1] + Math.hypot((coords[i][0] - coords[i - 1][0]) * M_LON * k, (coords[i][1] - coords[i - 1][1]) * M_LAT));
  }
  return { coords, cum, len: cum[cum.length - 1] || 0 };
}
function pointAt(g: LinkGeo, d: number): [number, number] {
  const { cum, coords } = g;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const span = cum[i] - cum[i - 1] || 1;
  const f = Math.min(1, Math.max(0, (d - cum[i - 1]) / span));
  return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * f, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * f];
}
/** Tramo final de la geometría: de la distancia `from` (m) hasta la línea de detención (fin del tramo). */
function sliceFrom(g: LinkGeo, from: number): [number, number][] {
  if (from <= 0) return g.coords;
  const out: [number, number][] = [pointAt(g, from)];
  for (let i = 0; i < g.coords.length; i++) if (g.cum[i] > from) out.push(g.coords[i]);
  return out;
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const speedShare = (ratio: number, spill: boolean) => (spill ? MIN_SPEED_SHARE : Math.max(MIN_SPEED_SHARE, 1 - Math.min(1, ratio)));

interface LinkSeries {
  id: string; code: string; name: string; cap: number; geo: LinkGeo;
  q: Float64Array; e: Float64Array; spill: Uint8Array; phase: Float64Array; // phase[k]: metros visuales acumulados en times[k]
  count: number; // partículas (densidad ∝ flujo)
}

/**
 * Modelo continuo de un escenario: interpola colas entre TimelinePoint vecinos (lerp), dibuja la fila desde la
 * línea de detención hacia atrás (largo = ocupación × largo del tramo) y reparte partículas por tramo.
 * Determinista en t: el scrub hacia atrás o adelante, y los dos mapas, siempre coinciden.
 * Sin timeline: cola máxima por tramo (estático, sin partículas).
 */
export class FlowModel {
  readonly duration: number;
  readonly hasTimeline: boolean;
  private times: number[];
  private series: LinkSeries[];
  private rate1: number;

  constructor(private network: Network, run: SimulationRunResult | null) {
    const tl = run?.timeline ?? [];
    this.hasTimeline = tl.length > 0;
    this.times = tl.map((p) => p.time_s);
    this.duration = this.hasTimeline ? Math.max(0, this.times[this.times.length - 1]) : 0;
    this.rate1 = Math.max(1, this.duration) / PLAYBACK_SECONDS;
    const metrics = new Map((run?.link_metrics ?? []).map((m) => [m.link_id, m]));
    const maxThru = Math.max(1, ...(run?.link_metrics ?? []).map((m) => m.throughput_veh));
    const n = this.times.length || 1;
    this.series = network.links.map((l, i) => {
      const m = metrics.get(l.id);
      const q = new Float64Array(n), e = new Float64Array(n), spill = new Uint8Array(n), phase = new Float64Array(n);
      if (this.hasTimeline) {
        tl.forEach((p, k) => { q[k] = p.link_queues[l.id] ?? 0; e[k] = p.external_queues[l.id] ?? 0; spill[k] = p.spillback_links.includes(l.id) ? 1 : 0; });
      } else { q[0] = m?.max_queue_veh ?? 0; e[0] = m?.max_external_queue_veh ?? 0; spill[0] = (m?.spillback_steps ?? 0) > 0 ? 1 : 0; }
      const cap = Math.max(1, l.storage_capacity_veh);
      const v = (k: number) => (V_VISUAL_MPS / this.rate1) * speedShare(q[k] / cap, spill[k] === 1);
      for (let k = 1; k < n; k++) phase[k] = phase[k - 1] + ((v(k - 1) + v(k)) / 2) * (this.times[k] - this.times[k - 1]);
      const geo = geoOf(l.coordinates);
      const share = m ? m.throughput_veh / maxThru : 0.5;
      const spacing = lerp(70, 16, Math.min(1, Math.max(0, share)));
      return { id: l.id, code: `T${i + 1}`, name: l.name, cap: l.storage_capacity_veh, geo, q, e, spill, phase, count: Math.max(1, Math.min(16, Math.round(geo.len / spacing))) };
    });
  }

  /** Índice k y fracción f tales que t ∈ [times[k], times[k+1]]. */
  private locate(t: number): { k: number; f: number } {
    const ts = this.times, last = ts.length - 1;
    if (last < 1 || t <= ts[0]) return { k: 0, f: 0 };
    if (t >= ts[last]) return { k: last, f: 0 };
    let lo = 0, hi = last;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid; else hi = mid; }
    return { k: lo, f: (t - ts[lo]) / (ts[hi] - ts[lo]) };
  }

  /** GeoJSON de tramos, filas, cruces y colas exteriores en el instante t (segundos, continuo). */
  frame(t: number, alertIds: Set<string>, withParticles: boolean): MapFrame {
    const { k, f } = this.locate(t);
    const k2 = Math.min(k + 1, this.times.length - 1);
    const links: Feature<LineString>[] = [], queues: Feature<LineString>[] = [], ext: Feature<Point>[] = [], parts: Feature<Point>[] = [];
    for (const s of this.series) {
      const q = lerp(s.q[k], s.q[k2], f), e = lerp(s.e[k], s.e[k2], f);
      const ratio = Math.min(1, q / Math.max(1, s.cap));
      const spill = s.spill[k] === 1;
      const alert = alertIds.has(s.id);
      links.push({ type: "Feature", geometry: { type: "LineString", coordinates: s.geo.coords },
        properties: { id: s.id, code: s.code, name: s.name, q, cap: s.cap, e, ratio, spill: spill || alert, alert } });
      if (ratio >= 0.02 && s.geo.len > 0) {
        queues.push({ type: "Feature", geometry: { type: "LineString", coordinates: sliceFrom(s.geo, s.geo.len * (1 - ratio)) }, properties: { id: s.id, ratio } });
      }
      if (e > 0 && s.geo.coords.length) ext.push({ type: "Feature", geometry: { type: "Point", coordinates: s.geo.coords[0] }, properties: { e, label: `${Math.round(e)} ext.` } });
      if (withParticles && this.hasTimeline && s.geo.len > 0) {
        const v = (V_VISUAL_MPS / this.rate1);
        const sp = (kk: number) => v * speedShare(s.q[kk] / Math.max(1, s.cap), s.spill[kk] === 1);
        const ph = s.phase[k] + ((sp(k) + lerp(sp(k), sp(k2), f)) / 2) * (t - this.times[k]);
        const step = s.geo.len / s.count;
        for (let i = 0; i < s.count; i++) {
          const d = (((ph + i * step) % s.geo.len) + s.geo.len) % s.geo.len;
          parts.push({ type: "Feature", geometry: { type: "Point", coordinates: pointAt(s.geo, d) }, properties: { id: s.id, ratio, spill: spill || alert ? 1 : 0 } });
        }
      }
    }
    return {
      links: { type: "FeatureCollection", features: links }, queues: { type: "FeatureCollection", features: queues },
      nodes: this.nodes, ext: { type: "FeatureCollection", features: ext }, particles: { type: "FeatureCollection", features: parts },
    };
  }

  /** Mismo objeto entre cuadros: ScenarioMap omite setData si la referencia no cambió. */
  private get nodes(): FeatureCollection<Point> {
    return (this._nodes ??= {
      type: "FeatureCollection",
      features: this.network.intersections.map((i) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [i.location.lon, i.location.lat] }, properties: { name: i.name } })),
    });
  }
  private _nodes?: FeatureCollection<Point>;
}
