import type { Feature, FeatureCollection, Geometry, Position } from "geojson";

export const LOD_NEAR_M = 320;
export const LOD_MID_M = 680;
export const LOD_FAR_M = 1350;
export const LOD_HORIZON_M = 2300;
export const ENTER_DURATION_MS = 520;
export const EXIT_DURATION_MS = 420;
export const LOD_TRANSITION_MS = 240;
export const MAX_ANIMATING_BUILDINGS = 120;

export type BuildingLodTier = 0 | 1 | 2 | 3;

export function easeOutExpo(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return 1 - Math.pow(2, -10 * t);
}

function collectBounds(geometry: Geometry | null | undefined): [number, number, number, number] | null {
  if (!geometry) return null;
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  const visit = (pos: Position) => {
    const lon = pos[0];
    const lat = pos[1];
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  };

  if (geometry.type === "Point") {
    visit(geometry.coordinates);
  } else if (geometry.type === "LineString" || geometry.type === "MultiPoint") {
    for (const p of geometry.coordinates) visit(p);
  } else if (geometry.type === "Polygon" || geometry.type === "MultiLineString") {
    for (const ring of geometry.coordinates) for (const p of ring) visit(p);
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) for (const ring of poly) for (const p of ring) visit(p);
  } else {
    return null;
  }

  return Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null;
}

function coordKeyFromGeometry(geometry: Geometry | null | undefined): string {
  if (!geometry) return "";
  if (geometry.type === "Point") return `${geometry.coordinates[0].toFixed(5)},${geometry.coordinates[1].toFixed(5)}`;
  if (geometry.type === "Polygon") {
    const c = geometry.coordinates[0]?.[0];
    return c ? `${c[0].toFixed(5)},${c[1].toFixed(5)}` : "";
  }
  if (geometry.type === "MultiPolygon") {
    const c = geometry.coordinates[0]?.[0]?.[0];
    return c ? `${c[0].toFixed(5)},${c[1].toFixed(5)}` : "";
  }
  return "";
}

export function buildingFeatureKey(feature: Feature): string {
  const idPart = feature.id ?? feature.properties?.id;
  if (idPart != null) return String(idPart);
  return coordKeyFromGeometry(feature.geometry);
}

function horizontalDistanceM(lon: number, lat: number, center: { lon: number; lat: number }): number {
  const cosLat = Math.cos((center.lat * Math.PI) / 180);
  const dx = (lon - center.lon) * 111320 * cosLat;
  const dy = (lat - center.lat) * 110540;
  return Math.hypot(dx, dy);
}

function boundingPolygon(bounds: readonly [number, number, number, number]): Geometry {
  const [minLon, minLat, maxLon, maxLat] = bounds;
  return {
    type: "Polygon",
    coordinates: [
      [
        [minLon, minLat],
        [maxLon, minLat],
        [maxLon, maxLat],
        [minLon, maxLat],
        [minLon, minLat],
      ],
    ],
  };
}

const CLUSTER_CELL_LON = 0.00028; // ~26 m
const CLUSTER_CELL_LAT = 0.00023; // ~25 m
const MAX_MERGE_GAP_M = 7.5;
const MAX_CLUSTER_SPAN_M = 65;

interface FarCandidate {
  tier: 2 | 3;
  band: 0 | 1 | 2;
  bounds: [number, number, number, number];
  areaM2: number;
  height: number;
  feature: Feature;
}

interface FarCluster {
  tier: 2 | 3;
  band: 0 | 1 | 2;
  bounds: [number, number, number, number];
  sumAreaHeight: number;
  sumArea: number;
  maxArea: number;
  dominantFeature: Feature;
}

function boundsGapM(a: readonly [number, number, number, number], b: readonly [number, number, number, number], cosLat: number): number {
  const dLon = Math.max(0, a[0] - b[2], b[0] - a[2]) * 111320 * cosLat;
  const dLat = Math.max(0, a[1] - b[3], b[1] - a[3]) * 110540;
  return Math.hypot(dLon, dLat);
}

/**
 * Une edificios lejanos contiguos (hueco <= 7,5 m, misma banda de altura y envergadura <= 65 m)
 * preservando calles y calzadas abiertas, con altura promedio ponderada por área.
 */
function mergeNearbyFarBuildings(candidates: readonly FarCandidate[], result: Feature[]): void {
  const clusters: FarCluster[] = [];
  const grid = new Map<string, number[]>();

  for (const cand of candidates) {
    const cLon = (cand.bounds[0] + cand.bounds[2]) * 0.5;
    const cLat = (cand.bounds[1] + cand.bounds[3]) * 0.5;
    const cosLat = Math.cos((cLat * Math.PI) / 180);
    const cx = Math.floor(cLon / CLUSTER_CELL_LON);
    const cy = Math.floor(cLat / CLUSTER_CELL_LAT);

    let targetIdx = -1;
    let bestGap = Infinity;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${cx + dx}:${cy + dy}`);
        if (!bucket) continue;
        for (const idx of bucket) {
          const cl = clusters[idx];
          if (cl.tier !== cand.tier || cl.band !== cand.band) continue;
          const gap = boundsGapM(cl.bounds, cand.bounds, cosLat);
          if (gap > MAX_MERGE_GAP_M || gap >= bestGap) continue;
          const nextW = (Math.max(cl.bounds[2], cand.bounds[2]) - Math.min(cl.bounds[0], cand.bounds[0])) * 111320 * cosLat;
          const nextD = (Math.max(cl.bounds[3], cand.bounds[3]) - Math.min(cl.bounds[1], cand.bounds[1])) * 110540;
          if (nextW > MAX_CLUSTER_SPAN_M || nextD > MAX_CLUSTER_SPAN_M) continue;
          bestGap = gap;
          targetIdx = idx;
        }
      }
    }

    if (targetIdx >= 0) {
      const cl = clusters[targetIdx];
      if (cand.bounds[0] < cl.bounds[0]) cl.bounds[0] = cand.bounds[0];
      if (cand.bounds[1] < cl.bounds[1]) cl.bounds[1] = cand.bounds[1];
      if (cand.bounds[2] > cl.bounds[2]) cl.bounds[2] = cand.bounds[2];
      if (cand.bounds[3] > cl.bounds[3]) cl.bounds[3] = cand.bounds[3];
      cl.sumArea += cand.areaM2;
      cl.sumAreaHeight += cand.areaM2 * cand.height;
      if (cand.areaM2 > cl.maxArea) {
        cl.maxArea = cand.areaM2;
        cl.dominantFeature = cand.feature;
      }
    } else {
      const idx = clusters.length;
      clusters.push({
        tier: cand.tier,
        band: cand.band,
        bounds: [cand.bounds[0], cand.bounds[1], cand.bounds[2], cand.bounds[3]],
        sumArea: cand.areaM2,
        sumAreaHeight: cand.areaM2 * cand.height,
        maxArea: cand.areaM2,
        dominantFeature: cand.feature,
      });
      const key = `${cx}:${cy}`;
      const bucket = grid.get(key);
      if (bucket) bucket.push(idx);
      else grid.set(key, [idx]);
    }
  }

  const usedIds = new Map<string, number>();
  for (const cl of clusters) {
    const cLon = (cl.bounds[0] + cl.bounds[2]) * 0.5;
    const cLat = (cl.bounds[1] + cl.bounds[3]) * 0.5;
    const baseId = `cluster:${cl.tier}:${cl.band}:${Math.floor(cLon / CLUSTER_CELL_LON)}:${Math.floor(cLat / CLUSTER_CELL_LAT)}`;
    const seen = usedIds.get(baseId) ?? 0;
    usedIds.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}#${seen}`;
    const baseProps = cl.dominantFeature.properties ?? {};
    const meanHeight = Math.round((cl.sumAreaHeight / Math.max(1e-3, cl.sumArea)) * 10) / 10;
    result.push({
      type: "Feature",
      id,
      geometry: boundingPolygon(cl.bounds),
      properties: {
        ...baseProps,
        height: meanHeight,
        lod_tier: cl.tier,
      },
    });
  }
}

/**
 * Aplica 4 niveles de LoD horizontales con ajuste agresivo por zoom en los anillos internos
 * (manteniendo fijo el horizonte de 2300 m) y agrupación espacial (~48x48 m) en Tiers 2 y 3.
 */
/**
 * Factor de tolerancia LoD según tamaño 3D real del edificio (huella + altura).
 * Casas chicas (~12 m) caen antes (`0.75×`); torres/malls grandes (≥72 m) retienen alto detalle hasta `4.0×` más lejos.
 */
export function buildingScreenSizeFactor(
  bounds: readonly [number, number, number, number],
  height: number,
): number {
  const cLat = (bounds[1] + bounds[3]) * 0.5;
  const cosLat = Math.cos((cLat * Math.PI) / 180);
  const widthM = (bounds[2] - bounds[0]) * 111320 * cosLat;
  const depthM = (bounds[3] - bounds[1]) * 110540;
  const sizeM = Math.max(height, Math.hypot(widthM, depthM));
  return Math.min(4.0, Math.max(0.75, sizeM / 18));
}

export function applyBuildingLod(
  features: readonly Feature[],
  center?: { lon: number; lat: number },
  zoom?: number,
): Feature[] {
  if (!center) {
    return features.map((feature) => ({
      ...feature,
      properties: {
        ...(feature.properties ?? {}),
        lod_tier: 0 satisfies BuildingLodTier,
      },
    }));
  }

  const zoomScale = Math.min(1.35, Math.max(0.3, Math.pow(2, (zoom ?? 16) - 16)));
  const nearM = LOD_NEAR_M * zoomScale;
  const midM = LOD_MID_M * zoomScale;
  const farM = LOD_FAR_M * zoomScale;

  const result: Feature[] = [];
  const farCandidates: FarCandidate[] = [];

  for (const feature of features) {
    const bounds = collectBounds(feature.geometry);
    if (!bounds) continue;

    const cLon = (bounds[0] + bounds[2]) * 0.5;
    const cLat = (bounds[1] + bounds[3]) * 0.5;
    const distM = horizontalDistanceM(cLon, cLat, center);
    if (distM > LOD_HORIZON_M) continue;

    const height = Number(feature.properties?.height ?? 9);
    const effectiveDistM = distM / buildingScreenSizeFactor(bounds, height);

    if (effectiveDistM <= nearM) {
      result.push({
        ...feature,
        properties: {
          ...(feature.properties ?? {}),
          lod_tier: 0 satisfies BuildingLodTier,
        },
      });
      continue;
    }

    if (effectiveDistM <= midM) {
      if (height < 5) continue;
      result.push({
        ...feature,
        properties: {
          ...(feature.properties ?? {}),
          lod_tier: 1 satisfies BuildingLodTier,
        },
      });
      continue;
    }

    const tier: 2 | 3 = effectiveDistM <= farM ? 2 : 3;
    if (tier === 2 && height < 10) continue;
    if (tier === 3 && height < 18) continue;

    const cosLat = Math.cos((cLat * Math.PI) / 180);
    const wM = Math.max(1, (bounds[2] - bounds[0]) * 111320 * cosLat);
    const dM = Math.max(1, (bounds[3] - bounds[1]) * 110540);
    const band: 0 | 1 | 2 = height < 20 ? 0 : height < 45 ? 1 : 2;
    farCandidates.push({ tier, band, bounds, areaM2: wM * dM, height, feature });
  }

  mergeNearbyFarBuildings(farCandidates, result);
  return result;
}

interface BuildingTrack {
  feature: Feature;
  targetHeight: number;
  currentScale: number;
  fromScale: number;
  lodOpacity: number;
  phase: "entering" | "settled" | "exiting" | "lodFade";
  startMs: number;
  durationMs: number;
  settledFeature?: Feature;
}

/**
 * Anima aparición (crecimiento Ease-Out Expo), transición sutil de LoD y desaparición (encogimiento y borrado) por edificio.
 */
export class BuildingLifecycleAnimator {
  private tracks = new Map<string, BuildingTrack>();
  private settledDirty = false;
  private cachedSettled: FeatureCollection = { type: "FeatureCollection", features: [] };

  get size(): number {
    return this.tracks.size;
  }

  isActive(): boolean {
    for (const track of this.tracks.values()) {
      if (track.phase !== "settled") return true;
    }
    return false;
  }

  sync(incomingFeatures: readonly Feature[], nowMs: number, animate: boolean): boolean {
    const incoming = new Map<string, Feature>();
    for (const feature of incomingFeatures) {
      incoming.set(buildingFeatureKey(feature), feature);
    }

    let changed = false;
    let activeAnimCount = 0;
    if (animate) {
      for (const track of this.tracks.values()) {
        if (track.phase !== "settled") activeAnimCount++;
      }
    }

    for (const [key, feature] of incoming) {
      const targetHeight = Math.max(0, Number(feature.properties?.height ?? 0));
      const existing = this.tracks.get(key);
      if (existing) {
        const prevTier = existing.feature.properties?.lod_tier;
        const nextTier = feature.properties?.lod_tier;
        const featureChanged = existing.feature !== feature || existing.targetHeight !== targetHeight;
        if (featureChanged) {
          existing.feature = feature;
          existing.targetHeight = targetHeight;
          existing.settledFeature = undefined;
          if (existing.phase === "settled") {
            this.settledDirty = true;
          }
        }
        if (existing.phase === "exiting") {
          if (animate) {
            existing.phase = "entering";
            existing.fromScale = existing.currentScale;
            existing.startMs = nowMs;
            existing.durationMs = ENTER_DURATION_MS;
          } else {
            existing.phase = "settled";
            existing.fromScale = 1;
            existing.currentScale = 1;
            this.settledDirty = true;
          }
          existing.settledFeature = undefined;
          changed = true;
        } else if (
          existing.phase === "settled" &&
          animate &&
          prevTier !== undefined &&
          nextTier !== undefined &&
          prevTier !== nextTier &&
          activeAnimCount < MAX_ANIMATING_BUILDINGS
        ) {
          existing.phase = "lodFade";
          existing.fromScale = 1;
          existing.currentScale = 1;
          existing.lodOpacity = 0.25;
          existing.startMs = nowMs;
          existing.durationMs = LOD_TRANSITION_MS;
          existing.settledFeature = undefined;
          this.settledDirty = true;
          activeAnimCount++;
          changed = true;
        } else if (!animate && existing.phase !== "settled") {
          existing.phase = "settled";
          existing.fromScale = 1;
          existing.currentScale = 1;
          existing.lodOpacity = 1;
          existing.settledFeature = undefined;
          this.settledDirty = true;
          changed = true;
        }
      } else {
        const shouldAnimate = animate && activeAnimCount < MAX_ANIMATING_BUILDINGS;
        if (shouldAnimate) {
          activeAnimCount++;
        } else {
          this.settledDirty = true;
        }
        this.tracks.set(key, {
          feature,
          targetHeight,
          currentScale: shouldAnimate ? 0 : 1,
          fromScale: shouldAnimate ? 0 : 1,
          lodOpacity: 1,
          phase: shouldAnimate ? "entering" : "settled",
          startMs: nowMs,
          durationMs: ENTER_DURATION_MS,
        });
        changed = true;
      }
    }

    for (const [key, track] of this.tracks) {
      if (incoming.has(key)) continue;
      if (animate && (track.phase === "exiting" || activeAnimCount < MAX_ANIMATING_BUILDINGS)) {
        if (track.phase !== "exiting") {
          if (track.phase === "settled") {
            this.settledDirty = true;
          }
          track.phase = "exiting";
          track.fromScale = track.currentScale;
          track.startMs = nowMs;
          track.durationMs = EXIT_DURATION_MS;
          track.settledFeature = undefined;
          activeAnimCount++;
          changed = true;
        }
      } else {
        if (track.phase === "settled") {
          this.settledDirty = true;
        }
        this.tracks.delete(key);
        changed = true;
      }
    }

    return changed;
  }

  step(nowMs: number): boolean {
    let advanced = false;

    for (const [key, track] of this.tracks) {
      if (track.phase === "settled") continue;
      advanced = true;

      if (track.phase === "entering") {
        const t = (nowMs - track.startMs) / track.durationMs;
        if (t >= 1) {
          track.currentScale = 1;
          track.fromScale = 1;
          track.lodOpacity = 1;
          track.phase = "settled";
          track.settledFeature = undefined;
          this.settledDirty = true;
        } else {
          const e = easeOutExpo(t);
          track.currentScale = track.fromScale + (1 - track.fromScale) * e;
        }
      } else if (track.phase === "lodFade") {
        const t = (nowMs - track.startMs) / track.durationMs;
        if (t >= 1) {
          track.currentScale = 1;
          track.fromScale = 1;
          track.lodOpacity = 1;
          track.phase = "settled";
          track.settledFeature = undefined;
          this.settledDirty = true;
        } else {
          track.lodOpacity = 0.25 + 0.75 * easeOutExpo(t);
        }
      } else {
        const t = (nowMs - track.startMs) / EXIT_DURATION_MS;
        if (t >= 1) {
          this.tracks.delete(key);
        } else {
          const e = easeOutExpo(t);
          track.currentScale = track.fromScale * (1 - e);
        }
      }
    }

    return advanced;
  }

  /** Opacidad activa para edificios en transición LoD (`0.25 -> 1`); `1` en reposo o aparición/desaparición. */
  lodFadeOpacity(): number {
    let minOp = 1;
    for (const track of this.tracks.values()) {
      if (track.phase === "lodFade" && track.lodOpacity < minOp) {
        minOp = track.lodOpacity;
      }
    }
    return minOp;
  }

  private buildSettledFeature(track: BuildingTrack): Feature {
    track.settledFeature ??= {
      ...track.feature,
      properties: {
        ...(track.feature.properties ?? {}),
        render_height: Math.max(0, track.targetHeight),
      },
    };
    return track.settledFeature;
  }

  private buildAnimatingFeature(track: BuildingTrack): Feature {
    return {
      ...track.feature,
      properties: {
        ...(track.feature.properties ?? {}),
        render_height: Math.max(0, track.targetHeight * track.currentScale),
      },
    };
  }

  /**
   * Separa edificios asentados (fuente estática) de los que están entrando o saliendo (fuente animada).
   * `settledChanged` solo es true cuando cambia el conjunto asentado, evitando re-triangular la ciudad en cada tick.
   */
  splitFeatureCollections(): {
    settled: FeatureCollection;
    animating: FeatureCollection;
    settledChanged: boolean;
  } {
    const settledChanged = this.settledDirty;
    const settledFeatures: Feature[] | null = settledChanged ? [] : null;
    const animatingFeatures: Feature[] = [];

    for (const track of this.tracks.values()) {
      if (track.phase === "settled") {
        if (settledFeatures) {
          settledFeatures.push(this.buildSettledFeature(track));
        }
      } else {
        animatingFeatures.push(this.buildAnimatingFeature(track));
      }
    }

    if (settledFeatures) {
      this.cachedSettled = { type: "FeatureCollection", features: settledFeatures };
      this.settledDirty = false;
    }

    return {
      settled: this.cachedSettled,
      animating: { type: "FeatureCollection", features: animatingFeatures },
      settledChanged,
    };
  }

  toFeatureCollection(): FeatureCollection {
    const features: Feature[] = [];
    for (const track of this.tracks.values()) {
      features.push(
        track.phase === "settled"
          ? this.buildSettledFeature(track)
          : this.buildAnimatingFeature(track),
      );
    }
    return { type: "FeatureCollection", features };
  }

  clear(): void {
    if (this.tracks.size > 0) {
      this.settledDirty = true;
    }
    this.tracks.clear();
    this.cachedSettled = { type: "FeatureCollection", features: [] };
  }
}
