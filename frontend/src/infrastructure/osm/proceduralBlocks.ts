import { M_LAT, M_LON, type Bbox, type OsmFeature } from "../../domain/osm";
import { ringCentroid } from "./vectorTileFallback";

export type InferredBuildingFeature = Extract<OsmFeature, { k: "b" }> & {
  height_source: "assumed";
  provenance: "supuesto";
  source: "inferred_blocks";
};

export interface ProceduralRoadInput {
  coordinates: readonly [number, number][];
  roadClass?: string;
}

const SKIP_ROAD_CLASSES = new Set([
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "rail",
  "transit",
  "ferry",
]);

const SAMPLE_STEP_M = 26;
const ROAD_OFFSET_M = 13;
const MIN_ROAD_DIST_M = 9;
const MIN_BUILDING_DIST_M = 12;

function isSkippedRoadClass(roadClass?: string): boolean {
  if (!roadClass) return false;
  const norm = roadClass.trim().toLowerCase();
  return SKIP_ROAD_CLASSES.has(norm);
}

/** Deterministic [0, 1) value derived from FNV-1a 32-bit hash of string key. */
function hashUnit(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x100000000;
}

/** Squared distance from point (px, py) to segment (ax, ay)-(bx, by) in meters^2. */
function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function insideBbox(lon: number, lat: number, bbox: Bbox): boolean {
  return lon >= bbox.west && lon <= bbox.east && lat >= bbox.south && lat <= bbox.north;
}

/**
 * Generates deterministic road-aligned inferred buildings (`supuesto`) along urban roads inside `bbox`
 * while strictly respecting road clearance (>= 9 m) and existing building spacing (>= 12 m).
 */
export function generateRoadAlignedBuildings(
  bbox: Bbox,
  roads: readonly ProceduralRoadInput[],
  existingFeatures: readonly OsmFeature[],
  maxBuildings = 28,
): InferredBuildingFeature[] {
  const cap = Math.max(0, Math.floor(maxBuildings));
  if (cap === 0 || !roads.length) return [];

  const originLon = (bbox.west + bbox.east) / 2;
  const originLat = (bbox.south + bbox.north) / 2;
  const mLon = M_LON * Math.max(0.2, Math.cos((originLat * Math.PI) / 180));
  const toXY = (lon: number, lat: number): [number, number] => [
    (lon - originLon) * mLon,
    (lat - originLat) * M_LAT,
  ];
  const toLonLat = (x: number, y: number): [number, number] => [
    originLon + x / mLon,
    originLat + y / M_LAT,
  ];

  // Collect all road segments (including skipped classes) so footprints never overlap any street/rail.
  const allSegments: [number, number, number, number][] = [];
  const urbanPolylines: [number, number][][] = [];

  for (const road of roads) {
    const coords = road.coordinates;
    if (!coords || coords.length < 2) continue;
    const pts: [number, number][] = [];
    for (const pt of coords) {
      if (pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        pts.push(toXY(pt[0], pt[1]));
      }
    }
    if (pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      allSegments.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]]);
    }
    if (!isSkippedRoadClass(road.roadClass)) {
      urbanPolylines.push(pts);
    }
  }

  if (!urbanPolylines.length) return [];

  const occupied: [number, number][] = [];
  for (const f of existingFeatures) {
    if (f.k !== "b") continue;
    const c = ringCentroid(f.r);
    if (c) occupied.push(toXY(c[0], c[1]));
  }

  const minRoadDistSq = MIN_ROAD_DIST_M * MIN_ROAD_DIST_M;
  const minBldDistSq = MIN_BUILDING_DIST_M * MIN_BUILDING_DIST_M;
  const out: InferredBuildingFeature[] = [];

  for (const pts of urbanPolylines) {
    if (out.length >= cap) break;
    for (let i = 0; i < pts.length - 1 && out.length < cap; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 12) continue;

      const ux = dx / segLen;
      const uy = dy / segLen;
      const nx = -uy;
      const ny = ux;

      const startOffset = segLen < SAMPLE_STEP_M ? segLen / 2 : SAMPLE_STEP_M / 2;
      for (let d = startOffset; d <= segLen - 4 && out.length < cap; d += SAMPLE_STEP_M) {
        const sx = ax + ux * d;
        const sy = ay + uy * d;

        for (const side of [1, -1] as const) {
          if (out.length >= cap) break;
          const cx = sx + nx * ROAD_OFFSET_M * side;
          const cy = sy + ny * ROAD_OFFSET_M * side;
          const [cLon, cLat] = toLonLat(cx, cy);
          if (!insideBbox(cLon, cLat, bbox)) continue;

          let tooCloseToRoad = false;
          for (const seg of allSegments) {
            if (pointToSegmentDistSq(cx, cy, seg[0], seg[1], seg[2], seg[3]) < minRoadDistSq) {
              tooCloseToRoad = true;
              break;
            }
          }
          if (tooCloseToRoad) continue;

          let tooCloseToBuilding = false;
          for (const [ox, oy] of occupied) {
            const ex = cx - ox;
            const ey = cy - oy;
            if (ex * ex + ey * ey < minBldDistSq) {
              tooCloseToBuilding = true;
              break;
            }
          }
          if (tooCloseToBuilding) continue;

          const qKey = `${cLon.toFixed(6)},${cLat.toFixed(6)}`;
          const uW = hashUnit(`${qKey}:w`);
          const uD = hashUnit(`${qKey}:d`);
          const uH = hashUnit(`${qKey}:h`);

          const halfW = (11 + uW * 4) / 2; // 11-15 m along road
          const halfD = (9 + uD * 3) / 2;  // 9-12 m perpendicular
          const height = Math.round((6 + uH * 5) * 10) / 10; // 6-11 m

          const c1 = toLonLat(cx - ux * halfW - nx * halfD, cy - uy * halfW - ny * halfD);
          const c2 = toLonLat(cx + ux * halfW - nx * halfD, cy + uy * halfW - ny * halfD);
          const c3 = toLonLat(cx + ux * halfW + nx * halfD, cy + uy * halfW + ny * halfD);
          const c4 = toLonLat(cx - ux * halfW + nx * halfD, cy - uy * halfW + ny * halfD);

          occupied.push([cx, cy]);
          out.push({
            k: "b",
            id: `inferred-${qKey}`,
            r: [c1[0], c1[1], c2[0], c2[1], c3[0], c3[1], c4[0], c4[1], c1[0], c1[1]],
            h: height,
            hs: "assumed",
            height_source: "assumed",
            provenance: "supuesto",
            source: "inferred_blocks",
          });
        }
      }
    }
  }

  return out;
}
