import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import type { Network, SimulationRunResult, SpilloverAlert, TimelinePoint } from "../../../domain/types";
import { instantLinkState, type InstantLevel } from "../../../domain/linkState";
import { horizonAlertText } from "../../../application/timeline/instant";

/** Alertas de horizonte por tramo (máximos de la corrida; NO describen el instante). */
export type HorizonAlerts = ReadonlyMap<string, SpilloverAlert>;
export const NO_ALERTS: HorizonAlerts = new Map();
const LEVEL_NUM: Record<InstantLevel, number> = { libre: 0, medio: 1, derrame: 2 };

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
const BIDIR_OFFSET_M = 4.2;
const COMPASS_FROM = ["S", "SO", "O", "NO", "N", "NE", "E", "SE"] as const;
const COMPASS_TO = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"] as const;

interface LinkGeo { coords: [number, number][]; cum: number[]; len: number }

function distM(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const k = Math.cos((((a.lat + b.lat) * 0.5) * Math.PI) / 180);
  return Math.hypot((b.lon - a.lon) * M_LON * k, (b.lat - a.lat) * M_LAT);
}

function dirLabelOf(coordinates: { lon: number; lat: number }[]): string {
  if (coordinates.length < 2) return "";
  const a = coordinates[0], b = coordinates[coordinates.length - 1];
  const k = Math.cos((((a.lat + b.lat) * 0.5) * Math.PI) / 180);
  const dx = (b.lon - a.lon) * M_LON * k;
  const dy = (b.lat - a.lat) * M_LAT;
  if (Math.hypot(dx, dy) < 1) return "";
  const deg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  const idx = Math.round(deg / 45) % 8;
  return `${COMPASS_FROM[idx]} → ${COMPASS_TO[idx]}`;
}

/** Desplaza una polilínea hacia la derecha en el sentido de avance (calzada derecha en vías bidireccionales). */
function offsetPolylineRight(coordinates: { lon: number; lat: number }[], offsetM: number): [number, number][] {
  const raw = coordinates.map((p) => [p.lon, p.lat] as [number, number]);
  if (offsetM === 0 || raw.length < 2) return raw;
  const lat0 = raw[0][1];
  const lonScale = M_LON * Math.cos((lat0 * Math.PI) / 180);
  const pts = raw.map(([lon, lat]) => [lon * lonScale, lat * M_LAT] as const);
  const segNormals: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    segNormals.push(len > 1e-3 ? [dy / len, -dx / len] : [0, 0]);
  }
  return pts.map(([x, y], i) => {
    const nPrev = i > 0 ? segNormals[i - 1] : segNormals[0];
    const nNext = i < segNormals.length ? segNormals[i] : segNormals[segNormals.length - 1];
    let nx = nPrev[0] + nNext[0];
    let ny = nPrev[1] + nNext[1];
    const nLen = Math.hypot(nx, ny);
    let scale = offsetM;
    if (nLen > 1e-3) {
      nx /= nLen;
      ny /= nLen;
      const dot = nx * nPrev[0] + ny * nPrev[1];
      scale = offsetM / Math.max(0.67, dot);
    } else {
      nx = nPrev[0];
      ny = nPrev[1];
    }
    return [(x + nx * scale) / lonScale, (y + ny * scale) / M_LAT];
  });
}

function geoOfCoords(coords: [number, number][]): LinkGeo {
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
function bearingAt(g: LinkGeo, d: number): number {
  const { cum, coords } = g;
  if (coords.length < 2) return 0;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const a = coords[i - 1], b = coords[i];
  const k = Math.cos((((a[1] + b[1]) * 0.5) * Math.PI) / 180);
  const dx = (b[0] - a[0]) * M_LON * k;
  const dy = (b[1] - a[1]) * M_LAT;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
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
  id: string; code: string; name: string; cap: number; lanes: number;
  bidirectional: boolean; dirLabel: string; geo: LinkGeo;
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
  private tl: TimelinePoint[];
  private lastSig: Partial<Record<"links" | "queues" | "ext", { sig: string; fc: FeatureCollection }>> = {};

  constructor(private network: Network, run: SimulationRunResult | null) {
    const tl = run?.timeline ?? [];
    this.tl = tl;
    this.hasTimeline = tl.length > 0;
    this.times = tl.map((p) => p.time_s);
    this.duration = this.hasTimeline ? Math.max(0, this.times[this.times.length - 1]) : 0;
    this.rate1 = Math.max(1, this.duration) / PLAYBACK_SECONDS;
    const metrics = new Map((run?.link_metrics ?? []).map((m) => [m.link_id, m]));
    const maxThru = Math.max(1, ...(run?.link_metrics ?? []).map((m) => m.throughput_veh));
    const n = this.times.length || 1;
    const bidirectionalIds = new Set<string>();
    for (const l of network.links) {
      const hasOpposite = network.links.some((o) => {
        if (o.id === l.id) return false;
        if (o.from_node === l.to_node && o.to_node === l.from_node) return true;
        if (l.coordinates.length >= 2 && o.coordinates.length >= 2) {
          return distM(l.coordinates[0], o.coordinates[o.coordinates.length - 1]) < 18
            && distM(l.coordinates[l.coordinates.length - 1], o.coordinates[0]) < 18;
        }
        return false;
      });
      if (hasOpposite) bidirectionalIds.add(l.id);
    }
    this.series = network.links.map((l, i) => {
      const m = metrics.get(l.id);
      const q = new Float64Array(n), e = new Float64Array(n), spill = new Uint8Array(n), phase = new Float64Array(n);
      if (this.hasTimeline) {
        tl.forEach((p, k) => { q[k] = p.link_queues[l.id] ?? 0; e[k] = p.external_queues[l.id] ?? 0; spill[k] = p.spillback_links.includes(l.id) ? 1 : 0; });
      } else { q[0] = m?.max_queue_veh ?? 0; e[0] = m?.max_external_queue_veh ?? 0; spill[0] = 0; /* sin timeline no hay instante: el derrame del horizonte va como alerta, no como estado */ }
      const cap = Math.max(1, l.storage_capacity_veh);
      const v = (k: number) => (V_VISUAL_MPS / this.rate1) * speedShare(q[k] / cap, spill[k] === 1);
      for (let k = 1; k < n; k++) phase[k] = phase[k - 1] + ((v(k - 1) + v(k)) / 2) * (this.times[k] - this.times[k - 1]);
      const bidirectional = bidirectionalIds.has(l.id);
      const geo = geoOfCoords(offsetPolylineRight(l.coordinates, bidirectional ? BIDIR_OFFSET_M : 0));
      const share = m ? m.throughput_veh / maxThru : 0.5;
      const spacing = lerp(70, 16, Math.min(1, Math.max(0, share)));
      return {
        id: l.id, code: `T${i + 1}`, name: l.name, cap: l.storage_capacity_veh, lanes: l.lanes,
        bidirectional, dirLabel: dirLabelOf(l.coordinates), geo, q, e, spill, phase,
        count: Math.max(1, Math.min(16, Math.round(geo.len / spacing))),
      };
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

  /**
   * GeoJSON de tramos, filas, cruces y colas exteriores en el instante t (segundos, continuo).
   * `spill`/`level` salen SOLO de la muestra vigente (contrato domain/linkState); `horizon` y `horizonText`
   * vienen de `alerts` (máximos de la corrida) y nunca activan estilo ni etiqueta de derrame instantáneo.
   * Si nada visible cambió respecto del cuadro anterior (firma cuantizada) devuelve la MISMA referencia de la
   * colección, de modo que ScenarioMap omite setData.
   */
  frame(t: number, alerts: HorizonAlerts, withParticles: boolean): MapFrame {
    const { k, f } = this.locate(t);
    const k2 = Math.max(0, Math.min(k + 1, this.times.length - 1));
    const links: Feature<LineString>[] = [], queues: Feature<LineString>[] = [], ext: Feature<Point>[] = [], parts: Feature<Point>[] = [];
    const sigL: string[] = [], sigQ: string[] = [], sigE: string[] = [];
    const sample = this.hasTimeline ? this.tl[k] : undefined;
    const tq = Math.round(t);
    this.series.forEach((s, i) => {
      const q = lerp(s.q[k], s.q[k2], f), e = lerp(s.e[k], s.e[k2], f);
      const ratio = Math.min(1, q / Math.max(1, s.cap));
      const inst = sample ? instantLinkState(sample, s.id, s.cap) : undefined;
      const spill = inst?.spillbackNow ?? false;
      const level = inst?.level ?? "n/d";
      const a = alerts.get(s.id);
      const rq = Math.round(ratio * 100), qq = Math.round(q * 10);
      sigL.push(`${rq}|${qq}|${spill ? 1 : 0}|${level}|${a ? 1 : 0}|${inst?.sampleTimeS ?? -1}|${tq}`);
      links.push({ type: "Feature", geometry: { type: "LineString", coordinates: s.geo.coords },
        properties: { id: s.id, code: s.code, name: s.name, q, cap: s.cap, e, ratio, spill, level, instant: !!inst,
          qSample: inst?.queueVeh ?? 0, sampleT: inst?.sampleTimeS ?? -1, tS: tq,
          horizon: !!a, horizonText: a ? horizonAlertText(a) : "", horizonReason: a?.reason ?? "",
          bidirectional: s.bidirectional, lanes: s.lanes, dirLabel: s.dirLabel } });
      if (ratio >= 0.02 && s.geo.len > 0) {
        sigQ.push(`${i}:${rq}:${level}`);
        queues.push({ type: "Feature", geometry: { type: "LineString", coordinates: sliceFrom(s.geo, s.geo.len * (1 - ratio)) }, properties: { id: s.id, ratio, level, bidirectional: s.bidirectional } });
      }
      if (e > 0 && s.geo.coords.length) {
        sigE.push(`${i}:${Math.round(e)}`);
        ext.push({ type: "Feature", geometry: { type: "Point", coordinates: s.geo.coords[0] }, properties: { e, label: `${Math.round(e)} ext.` } });
      }
      if (withParticles && this.hasTimeline && s.geo.len > 0) {
        const v = (V_VISUAL_MPS / this.rate1);
        const sp = (kk: number) => v * speedShare(s.q[kk] / Math.max(1, s.cap), s.spill[kk] === 1);
        const ph = s.phase[k] + ((sp(k) + lerp(sp(k), sp(k2), f)) / 2) * (t - this.times[k]);
        const step = s.geo.len / s.count;
        for (let n = 0; n < s.count; n++) {
          const d = (((ph + n * step) % s.geo.len) + s.geo.len) % s.geo.len;
          parts.push({ type: "Feature", geometry: { type: "Point", coordinates: pointAt(s.geo, d) }, properties: { id: s.id, ratio, spill: LEVEL_NUM[level as InstantLevel] === 2 ? 1 : 0, bearing: bearingAt(s.geo, d), bidirectional: s.bidirectional } });
        }
      }
    });
    const cached = (key: "links" | "queues" | "ext", sig: string, features: Feature[]): FeatureCollection => {
      const prev = this.lastSig[key];
      if (prev && prev.sig === sig) return prev.fc;
      const fc = { type: "FeatureCollection" as const, features };
      this.lastSig[key] = { sig, fc };
      return fc;
    };
    return {
      links: cached("links", sigL.join(";"), links) as FeatureCollection<LineString>,
      queues: cached("queues", sigQ.join(";"), queues) as FeatureCollection<LineString>,
      nodes: this.nodes, ext: cached("ext", sigE.join(";"), ext) as FeatureCollection<Point>,
      particles: { type: "FeatureCollection", features: parts },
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
