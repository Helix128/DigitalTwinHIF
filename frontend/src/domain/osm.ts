/**
 * Dominio OSM (puro): teselas, consultas Overpass, altura de edificios, caché y features compactas.
 * Sin red, DOM ni dependencias: se usa tanto en el hilo principal como en el Web Worker.
 * Procedencia: geometría y tags = «publicado (OSM, colaborativo)»; alturas sin tag = «supuesto».
 */
export interface LonLat { lon: number; lat: number }
export interface Bbox { south: number; west: number; north: number; east: number }
export interface OsmTile { id: string; i: number; j: number; ring: number; bbox: Bbox }

/** Misma proyección plana local que FlowModel (metros por grado). */
export const M_LAT = 110540;
export const M_LON = 111320;
export const TILE_SIZE_M = 300;
export const BBOX_MARGIN_M = 250;
export const MAX_TILES = 120;
export const LEVEL_HEIGHT_M = 3.2;
export const ASSUMED_LEVELS = 3;
/** Altura supuesta: 3 pisos × 3,2 m. */
export const ASSUMED_HEIGHT_M = ASSUMED_LEVELS * LEVEL_HEIGHT_M;
export const OSM_TILE_TTL_MS = 7 * 24 * 3600 * 1000;

export type HeightSource = "height" | "levels" | "assumed";
export const HEIGHT_SOURCE_LABEL: Record<HeightSource, string> = {
  height: "publicado (OSM, colaborativo): tag height",
  levels: "publicado (OSM, colaborativo): tag building:levels × 3,2 m",
  assumed: "supuesto: 3 pisos × 3,2 m",
};

export type OsmFeature =
  | { k: "b"; id: string; r: number[]; h: number; hs: HeightSource }
  | { k: "p"; id: string; r: number[] }
  | { k: "t"; id: string; x: number; y: number }
  | { k: "s"; id: string; x: number; y: number };

/** Caja del caso: extremos de los puntos + margen en metros. */
export function expandedBbox(points: readonly LonLat[], marginM = BBOX_MARGIN_M): Bbox | null {
  const pts = points.filter((p) => Number.isFinite(p.lon) && Number.isFinite(p.lat));
  if (!pts.length) return null;
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  for (const p of pts) { south = Math.min(south, p.lat); north = Math.max(north, p.lat); west = Math.min(west, p.lon); east = Math.max(east, p.lon); }
  const midLat = (south + north) / 2;
  const dLat = marginM / M_LAT, dLon = marginM / (M_LON * Math.cos((midLat * Math.PI) / 180));
  return { south: south - dLat, north: north + dLat, west: west - dLon, east: east + dLon };
}

/**
 * Teselas de ~tileM metros que cubren la caja, ordenadas en espiral desde el centro (anillo de Chebyshev y luego ángulo):
 * lo cercano al caso se descarga y se dibuja primero. Si exceden `maxTiles` el lado crece (nunca se omiten zonas).
 */
export function spiralTiles(bbox: Bbox, tileM = TILE_SIZE_M, maxTiles = MAX_TILES): OsmTile[] {
  const midLat = (bbox.south + bbox.north) / 2;
  const wM = Math.max(1, (bbox.east - bbox.west) * M_LON * Math.cos((midLat * Math.PI) / 180));
  const hM = Math.max(1, (bbox.north - bbox.south) * M_LAT);
  let size = Math.max(50, tileM);
  let nx = Math.ceil(wM / size), ny = Math.ceil(hM / size);
  while (nx * ny > maxTiles) { size *= 1.25; nx = Math.ceil(wM / size); ny = Math.ceil(hM / size); }
  const ci = (nx - 1) / 2, cj = (ny - 1) / 2;
  const tiles: OsmTile[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    tiles.push({
      id: `${i}:${j}`, i, j, ring: Math.max(Math.abs(i - ci), Math.abs(j - cj)),
      bbox: {
        west: bbox.west + ((bbox.east - bbox.west) * i) / nx, east: bbox.west + ((bbox.east - bbox.west) * (i + 1)) / nx,
        south: bbox.south + ((bbox.north - bbox.south) * j) / ny, north: bbox.south + ((bbox.north - bbox.south) * (j + 1)) / ny,
      },
    });
  }
  const ang = (t: OsmTile) => (Math.atan2(t.j - cj, t.i - ci) + 2 * Math.PI) % (2 * Math.PI);
  return tiles.sort((a, b) => a.ring - b.ring || ang(a) - ang(b) || a.j - b.j || a.i - b.i);
}

const f6 = (x: number) => x.toFixed(6);
/** Consulta Overpass de una tesela: solo tags necesarios; sin datos del usuario (únicamente la caja). */
export function overpassQuery(b: Bbox): string {
  const bb = `(${f6(b.south)},${f6(b.west)},${f6(b.north)},${f6(b.east)})`;
  return `[out:json][timeout:25];(way["building"]${bb};node["natural"="tree"]${bb};node["highway"="traffic_signals"]${bb};way["leisure"~"^(park|garden)$"]${bb};way["natural"="wood"]${bb};);out tags geom;`;
}

/** Clave de caché por tesela (versionada por esquema de features). */
export const osmTileKey = (b: Bbox): string => `v1:${[b.south, b.west, b.north, b.east].map((x) => x.toFixed(5)).join(",")}`;
export function isTileFresh(storedAtMs: number, nowMs: number, ttlMs = OSM_TILE_TTL_MS): boolean {
  return Number.isFinite(storedAtMs) && storedAtMs <= nowMs + 60_000 && nowMs - storedAtMs < ttlMs;
}

type Tags = Readonly<Record<string, unknown>>;
function parseMeters(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m|mt|mts|metros?)?\s*$/i.exec(v);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}
const clampH = (h: number) => Math.min(500, Math.max(2, h));

/** Altura: height | building:levels × 3,2 | 9,6 m supuesto. */
export function resolveHeight(tags: Tags | undefined): { h: number; hs: HeightSource } {
  const t = tags ?? {};
  const h = parseMeters(t.height) ?? parseMeters(t["building:height"]);
  if (h !== null) return { h: clampH(h), hs: "height" };
  const lv = parseMeters(t["building:levels"] ?? t.levels);
  if (lv !== null) return { h: clampH(lv * LEVEL_HEIGHT_M), hs: "levels" };
  return { h: ASSUMED_HEIGHT_M, hs: "assumed" };
}

interface GeomPt { lat: number; lon: number }
function ring(geometry: unknown): number[] | null {
  if (!Array.isArray(geometry) || geometry.length < 3) return null;
  const out: number[] = [];
  for (const p of geometry as GeomPt[]) {
    if (!p || !Number.isFinite(p.lon) || !Number.isFinite(p.lat)) return null;
    out.push(Math.round(p.lon * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6);
  }
  if (out[0] !== out[out.length - 2] || out[1] !== out[out.length - 1]) out.push(out[0], out[1]);
  return out.length >= 8 ? out : null;
}

/** Elemento Overpass (`out tags geom`) → feature compacta; null si no interesa o es inválido. */
export function elementToFeature(el: unknown): OsmFeature | null {
  if (!el || typeof el !== "object") return null;
  const e = el as { type?: string; id?: number; tags?: Tags; lat?: number; lon?: number; geometry?: unknown };
  if (typeof e.id !== "number") return null;
  const tags = e.tags ?? {};
  if (e.type === "node") {
    if (!Number.isFinite(e.lat) || !Number.isFinite(e.lon)) return null;
    const x = Math.round((e.lon as number) * 1e6) / 1e6, y = Math.round((e.lat as number) * 1e6) / 1e6;
    if (tags.natural === "tree") return { k: "t", id: `n${e.id}`, x, y };
    if (tags.highway === "traffic_signals") return { k: "s", id: `n${e.id}`, x, y };
    return null;
  }
  if (e.type !== "way") return null;
  const r = ring(e.geometry);
  if (!r) return null;
  if (tags.building !== undefined) { const { h, hs } = resolveHeight(tags); return { k: "b", id: `w${e.id}`, r, h, hs }; }
  if (tags.leisure === "park" || tags.leisure === "garden" || tags.natural === "wood") return { k: "p", id: `w${e.id}`, r };
  return null;
}

/** Hash FNV-1a estable (tinte de autos, variante de árbol, escala). */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Respaldo sin red: polígonos de la capa de edificios del backend → features compactas con la misma resolución de altura. */
export function featuresFromGeoJson(fc: { features: { geometry: { type: string; coordinates: unknown } | null; properties?: Record<string, unknown> | null }[] } | null | undefined): OsmFeature[] {
  const out: OsmFeature[] = [];
  (fc?.features ?? []).forEach((f, idx) => {
    const g = f.geometry;
    if (!g) return;
    const polys = g.type === "Polygon" ? [g.coordinates as number[][][]] : g.type === "MultiPolygon" ? (g.coordinates as number[][][][]) : [];
    const { h, hs } = resolveHeight(f.properties ?? undefined);
    polys.forEach((poly, pi) => {
      const outer = poly?.[0];
      if (!outer || outer.length < 4) return;
      const r: number[] = [];
      for (const c of outer) r.push(c[0], c[1]);
      out.push({ k: "b", id: `f${idx}.${pi}`, r, h, hs });
    });
  });
  return out;
}
