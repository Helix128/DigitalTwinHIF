/**
 * Colocación pura de instancias de la ciudad 2.5D (sin three ni MapLibre; testeable en Node).
 * Marco local: metros ENU relativos a un origen lon/lat (misma proyección plana que FlowModel).
 * `heading` = ángulo matemático desde +Este hacia +Norte (rad) del eje de avance (+X del modelo).
 */
import { hashStr, M_LAT, M_LON, type LonLat } from "../../../domain/osm";
import { MODEL_DIMENSIONS } from "./dimensions";

export const MAX_CARS = 3000;
export const MAX_BUSES = 180;
export const MAX_TREES = 4000;
export const MAX_SIGNALS = 200;
/** Zoom mínimo para dibujar autos en movimiento / árboles (LOD). */
export const MIN_ZOOM_MOVING = 15;
export const MIN_ZOOM_STATIC = 14;
export const LANE_WIDTH_M = 3.2;
/** Holgura entre la línea de detención y el parachoques del primer auto. */
export const STOP_MARGIN_M = 2;
export const CAR_PITCH_M = MODEL_DIMENSIONS.car.length + MODEL_DIMENSIONS.car.gap;

export interface Placed { e: number; n: number; heading: number; seed: number }
export interface LinkInput { id: string; coords: readonly [number, number][]; q: number; cap: number; lanes: number; spill: boolean; instant: boolean }
export interface ParticleInput { id: string; lon: number; lat: number; bearing: number }
export interface Poly { pts: [number, number][]; cum: number[]; len: number }

export const toLocal = (o: LonLat, lon: number, lat: number): [number, number] =>
  [(lon - o.lon) * M_LON * Math.cos((o.lat * Math.PI) / 180), (lat - o.lat) * M_LAT];

export function polyOf(coords: readonly [number, number][], o: LonLat): Poly {
  const pts = coords.map(([lon, lat]) => toLocal(o, lon, lat));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] || 0 };
}

/** Punto a distancia `d` desde el inicio con desplazamiento lateral a la derecha del sentido de avance. */
export function pointOn(pl: Poly, d: number, lateral = 0): { e: number; n: number; heading: number } {
  const { pts, cum } = pl;
  if (pts.length < 2) return { e: pts[0]?.[0] ?? 0, n: pts[0]?.[1] ?? 0, heading: 0 };
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const span = cum[i] - cum[i - 1] || 1;
  const f = Math.min(1, Math.max(0, (d - cum[i - 1]) / span));
  const de = pts[i][0] - pts[i - 1][0], dn = pts[i][1] - pts[i - 1][1];
  const len = Math.hypot(de, dn) || 1;
  return { e: pts[i - 1][0] + de * f + (dn / len) * lateral, n: pts[i - 1][1] + dn * f - (de / len) * lateral, heading: Math.atan2(dn, de) };
}

/** Distancia a lo largo de la polilínea de la proyección de un punto. */
export function alongOf(pl: Poly, e: number, n: number): number {
  let best = Infinity, along = 0;
  for (let i = 1; i < pl.pts.length; i++) {
    const [ae, an] = pl.pts[i - 1], [be, bn] = pl.pts[i];
    const de = be - ae, dn = bn - an, l2 = de * de + dn * dn || 1;
    const f = Math.min(1, Math.max(0, ((e - ae) * de + (n - an) * dn) / l2));
    const dist = Math.hypot(ae + de * f - e, an + dn * f - n);
    if (dist < best) { best = dist; along = pl.cum[i - 1] + f * Math.sqrt(l2); }
  }
  return along;
}

export interface QueueSlots { rows: number; lanes: number; slots: number }
/** Capacidad geométrica de la fila: filas por pista (paso = largo + separación) × pistas. */
export function queueSlots(len: number, lanes: number): QueueSlots {
  const ln = Math.max(1, Math.round(lanes) || 1);
  const rows = Math.max(0, Math.floor((len - STOP_MARGIN_M) / CAR_PITCH_M));
  return { rows, lanes: ln, slots: rows * ln };
}

export interface QueuePlacement {
  cars: Placed[];
  /** Autos pedidos por el modelo que no caben (tramo lleno o tope de instancias). */
  hidden: number;
  /** Largo ocupado por la fila, por tramo (m desde la línea de detención). */
  extent: Map<string, number>;
  /** Tramos con derrame del instante: se rotulan en el inicio del tramo. */
  spills: { id: string; e: number; n: number }[];
}

/**
 * Colas del instante: autos detenidos desde la línea de detención (fin del tramo) hacia atrás, repartidos por pistas.
 * nº = round(cola del instante); derrame del instante ⇒ la fila llena el tramo hasta su inicio. Sin instante
 * (timeline ausente) no se dibujan autos: el máximo del horizonte no es un estado.
 */
export function placeQueues(links: readonly LinkInput[], o: LonLat, maxCars = MAX_CARS): QueuePlacement {
  const cars: Placed[] = [], extent = new Map<string, number>(), spills: QueuePlacement["spills"] = [];
  let hidden = 0;
  for (const l of links) {
    if (!l.instant) continue;
    const pl = polyOf(l.coords, o);
    const { lanes, slots } = queueSlots(pl.len, l.lanes);
    const want = l.spill ? Math.max(slots, Math.round(l.q)) : Math.round(l.q);
    if (want <= 0) continue;
    const n = Math.min(want, slots, Math.max(0, maxCars - cars.length));
    hidden += want - n;
    for (let j = 0; j < n; j++) {
      const row = Math.floor(j / lanes), lane = j % lanes;
      const d = pl.len - STOP_MARGIN_M - MODEL_DIMENSIONS.car.length / 2 - row * CAR_PITCH_M;
      const p = pointOn(pl, d, (lane - (lanes - 1) / 2) * LANE_WIDTH_M);
      cars.push({ e: p.e, n: p.n, heading: p.heading, seed: hashStr(`${l.id}#${j}`) });
    }
    if (n > 0) extent.set(l.id, STOP_MARGIN_M + Math.ceil(n / lanes) * CAR_PITCH_M);
    if (l.spill) { const s = pointOn(pl, Math.min(pl.len, 4), 0); spills.push({ id: l.id, e: s.e, n: s.n }); }
  }
  return { cars, hidden, extent, spills };
}

/**
 * Autos en movimiento en las posiciones/rumbos de las partículas del frame; se omiten los que caen dentro de la
 * zona de fila (ya ocupada por autos detenidos). `bearing` en grados desde el Norte.
 */
export function placeMoving(parts: readonly ParticleInput[], links: readonly LinkInput[], extent: ReadonlyMap<string, number>, o: LonLat, budget: number): Placed[] {
  const byId = new Map(links.map((l) => [l.id, l]));
  const polys = new Map<string, Poly>();
  const out: Placed[] = [];
  const count = new Map<string, number>();
  for (const p of parts) {
    if (out.length >= budget) break;
    const k = (count.get(p.id) ?? 0) + 1; count.set(p.id, k);
    const l = byId.get(p.id);
    const [e0, n0] = toLocal(o, p.lon, p.lat);
    const ext = extent.get(p.id);
    if (l && ext) {
      let pl = polys.get(p.id);
      if (!pl) polys.set(p.id, (pl = polyOf(l.coords, o)));
      if (alongOf(pl, e0, n0) > pl.len - ext) continue;
    }
    const seed = hashStr(`${p.id}~${k}`);
    const lanes = Math.max(1, Math.round(l?.lanes ?? 1));
    const lat = ((seed % lanes) - (lanes - 1) / 2) * LANE_WIDTH_M;
    const b = (p.bearing * Math.PI) / 180;
    out.push({ e: e0 + Math.cos(b) * lat, n: n0 - Math.sin(b) * lat, heading: Math.PI / 2 - b, seed });
  }
  return out;
}

/** Interpola posiciones entre dos cuadros (misma longitud y orden); saltos > maxJump (m, reinicio de vuelta) no se interpolan. */
export function lerpPlaced(a: readonly Placed[], b: readonly Placed[], f: number, maxJump = 40): Placed[] {
  if (a.length !== b.length || f >= 1) return b.slice();
  return b.map((q, i) => {
    const p = a[i];
    if (Math.hypot(q.e - p.e, q.n - p.n) > maxJump) return q;
    let dh = q.heading - p.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    return { e: p.e + (q.e - p.e) * f, n: p.n + (q.n - p.n) * f, heading: p.heading + dh * f, seed: q.seed };
  });
}

export const capInstances = <T>(items: readonly T[], max: number): T[] => (items.length > max ? items.slice(0, max) : items.slice());
export const lodMoving = (zoom: number, motion: boolean) => motion && zoom >= MIN_ZOOM_MOVING;
export const lodStatic = (zoom: number) => zoom >= MIN_ZOOM_STATIC;

/** Dirección (E,N unitaria) hacia el punto más cercano de la red y distancia: orienta semáforos y refugio hacia la calzada. */
export function nearestRoad(polys: readonly Poly[], e: number, n: number): { dist: number; toE: number; toN: number } | null {
  let best: { dist: number; toE: number; toN: number } | null = null;
  for (const pl of polys) for (let i = 1; i < pl.pts.length; i++) {
    const [ae, an] = pl.pts[i - 1], [be, bn] = pl.pts[i];
    const de = be - ae, dn = bn - an, l2 = de * de + dn * dn || 1;
    const f = Math.min(1, Math.max(0, ((e - ae) * de + (n - an) * dn) / l2));
    const ce = ae + de * f - e, cn = an + dn * f - n, dist = Math.hypot(ce, cn);
    if (!best || dist < best.dist) best = { dist, toE: dist > 1e-6 ? ce / dist : 0, toN: dist > 1e-6 ? cn / dist : 1 };
  }
  return best;
}

/** Detecta si un punto cae dentro del ancho de calzada de algún tramo, con holgura para el modelo. */
export function isOnRoad(roads: readonly { poly: Poly; lanes: number }[], e: number, n: number, extra = 1.5): boolean {
  for (const { poly, lanes } of roads) {
    const radius = Math.max(1, lanes || 1) * LANE_WIDTH_M / 2 + extra;
    for (let i = 1; i < poly.pts.length; i++) {
      const [ax, ay] = poly.pts[i - 1], [bx, by] = poly.pts[i];
      const dx = bx - ax, dy = by - ay;
      const f = Math.max(0, Math.min(1, ((e - ax) * dx + (n - ay) * dy) / (dx * dx + dy * dy || 1)));
      if (Math.hypot(e - ax - f * dx, n - ay - f * dy) <= radius) return true;
    }
  }
  return false;
}

/** Paleta NEUTRA de carrocerías (sin colores de tráfico ni de acento: el estado de cola lo dicen la calzada y los textos). */
export const CAR_TINTS: readonly (readonly [number, number, number])[] = [
  [1, 1, 1], [0.86, 0.88, 0.9], [0.7, 0.72, 0.76], [0.52, 0.54, 0.58],
  [0.94, 0.92, 0.86], [0.8, 0.82, 0.86], [0.4, 0.42, 0.46], [0.9, 0.86, 0.8],
];
export const carTint = (seed: number) => CAR_TINTS[seed % CAR_TINTS.length];

export const BUS_TINTS = [
  [0.84, 0.2, 0.22],
  [0.85, 0.62, 0.16],
] as const;

/** Separa vehículos en movimiento en autos y buses Red Movilidad (~9%, tope MAX_BUSES). */
export function splitMovingVehicles(moving: readonly Placed[]): { cars: Placed[]; buses: Placed[] } {
  const cars: Placed[] = [];
  const buses: Placed[] = [];
  for (const v of moving) {
    if ((v.seed >>> 0) % 11 === 0 && buses.length < MAX_BUSES) buses.push(v);
    else cars.push(v);
  }
  return { cars, buses };
}

const SIGNAL_CYCLE_MS = 24_000;
const PHASE_GREEN = [0.18, 0.92, 0.48] as const;
const PHASE_AMBER = [0.98, 0.72, 0.12] as const;
const PHASE_RED = [0.98, 0.24, 0.24] as const;

/** Fase determinista de 24 s con desfase ortogonal por seed. */
export function signalPhase(seed: number, timeMs: number): { color: readonly [number, number, number]; lensY: number } {
  const offsetMs = ((seed >>> 0) & 1) * 12_000;
  const t = (((timeMs + offsetMs) % SIGNAL_CYCLE_MS) + SIGNAL_CYCLE_MS) % SIGNAL_CYCLE_MS;
  if (t < 10_500) return { color: PHASE_GREEN, lensY: 3.7 };
  if (t < 12_500) return { color: PHASE_AMBER, lensY: 4.0 };
  return { color: PHASE_RED, lensY: 4.3 };
}

/** Mercator (unidades 0–1, y hacia el sur) de lon/lat y tamaño de 1 m en esas unidades a esa latitud. */
export function mercatorOf(lon: number, lat: number): { x: number; y: number; meter: number } {
  const x = (lon + 180) / 360;
  const y = (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360;
  return { x, y, meter: 1 / (40075016.68557849 * Math.cos((lat * Math.PI) / 180)) };
}

/** Orientación (rotación sobre Y, modelo Y-arriba con +Z = cara a la calzada) para mirar hacia (toE,toN). */
export const facing = (toE: number, toN: number) => Math.atan2(toE, -toN);

export interface ExtMarker { e: number; n: number; count: number }
export interface StaticScene { trees: Placed[]; signals: Placed[]; shelter: Placed | null }
export interface DynamicScene { queue: Placed[]; moving: Placed[]; buses?: Placed[]; ext: ExtMarker[] }
