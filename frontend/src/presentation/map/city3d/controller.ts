import type { Map as MlMap } from "maplibre-gl";
import type { FeatureCollection, LineString, Point } from "geojson";
import { hashStr, type LonLat } from "../../../domain/osm";
import type { CityScene } from "../../../application/osm/osmCity";
import type { MapFrame } from "../mapData";
import { ensureCityLayers, removeCityLayers, setCityData, setSpillPoints } from "./extrusion";
import { applyAstraAtmosphere } from "./atmosphere";
import type { CityLayerHandle } from "./threeLayer";
import {
  MAX_CARS, capInstances, facing, isOnRoad, lodMoving, lodStatic, MAX_SIGNALS, MAX_TREES, nearestRoad, placeMoving, placeQueues, polyOf, splitMovingVehicles, toLocal,
  type DynamicScene, type ExtMarker, type LinkInput, type Placed, type Poly, type QueuePlacement, type StaticScene,
} from "./placement";

const SCENE_MS = 100; // ≤ 10 setData/s
interface CachedStaticPlacement { key: string; trees: Placed[]; signals: Placed[] }
const staticPlacementCache: CachedStaticPlacement[] = [];

/**
 * Orquesta la vista 2.5D de UN mapa: capas nativas (parques, extrusión, rótulo de derrame) + capa three (carga diferida).
 * Imperativo (sin estado React por cuadro). La política de repintado es de la capa three: solo al cambiar algo o mientras interpola.
 */
export class CityController {
  private on = false; private styleReady = false; private disposed = false;
  private handle: CityLayerHandle | null = null; private loading = false;
  private scene: CityScene | null = null; private sceneTimer: number | null = null; private sceneApplied = -1;
  private frame: MapFrame | null = null; private stops: FeatureCollection | null | undefined;
  private motion = true;
  private linksRef: unknown; private links: LinkInput[] = []; private polys: Poly[] = []; private queue: QueuePlacement | null = null;
  private roadVersion = 0;
  private partsRef: unknown; private moving: Placed[] = []; private extRef: unknown; private ext: ExtMarker[] = [];
  private staticDirty = true; private lastLod = { moving: false, stat: true };
  private lastCityZoom: number | null = null; private lastCityCenter: string | null = null;
  private quantizeZoom = (z: number) => Math.round(z * 2) / 2;
  private cityCenterKey = () => {
    const c = this.map.getCenter?.();
    return c ? `${c.lng.toFixed(3)},${c.lat.toFixed(3)}` : null;
  };
  private onZoom = () => this.refreshLod();
  private onMove = () => {
    if (this.disposed || !this.on || !this.styleReady || !this.scene) return;
    const z = this.map.getZoom?.();
    const qz = typeof z === "number" ? this.quantizeZoom(z) : null;
    const ck = this.cityCenterKey();
    if (qz === this.lastCityZoom && ck === this.lastCityCenter) return;
    this.pushCityData(this.scene);
  };

  constructor(private map: MlMap, private origin: LonLat) {
    map.on("zoomend", this.onZoom);
    map.on("moveend", this.onMove);
  }

  /** Estilo cargado/recargado: las capas deben re-crearse. */
  onStyle(): void {
    this.styleReady = true; this.handle = null; this.loading = false;
    if (this.on) void this.ensure();
  }
  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (on) void this.ensure(); else this.teardown();
  }
  setMotion(m: boolean): void {
    this.motion = m;
    this.handle?.setMotion?.(this.motion);
    this.pushDynamic(false);
    this.refreshLod();
  }
  setStops(fc: FeatureCollection | null | undefined): void { if (fc !== this.stops) { this.stops = fc; this.staticDirty = true; this.pushStatic(); } }
  setScene(s: CityScene): void {
    this.scene = s;
    if (!this.on) return;
    if (this.sceneApplied === -1 && this.styleReady) {
      if (this.sceneTimer !== null) { window.clearTimeout(this.sceneTimer); this.sceneTimer = null; }
      this.flushScene();
      return;
    }
    if (this.sceneTimer !== null) return;
    this.sceneTimer = window.setTimeout(() => { this.sceneTimer = null; this.flushScene(); }, SCENE_MS);
  }
  setFrame(f: MapFrame): void {
    if (!this.on) { this.frame = f; return; }
    const prev = this.frame; this.frame = f;
    this.derive(prev !== f);
    this.pushDynamic(true);
  }
  /** Estadísticas de la capa three (para verificación). */
  stats() { return this.handle?.stats() ?? null; }

  dispose(): void {
    this.disposed = true;
    this.map.off("zoomend", this.onZoom);
    this.map.off("moveend", this.onMove);
    if (this.sceneTimer !== null) window.clearTimeout(this.sceneTimer);
    if (this.styleReady && this.map.getStyle()) this.teardown();
  }

  private async ensure(): Promise<void> {
    if (!this.styleReady || this.disposed) return;
    ensureCityLayers(this.map);
    applyAstraAtmosphere(this.map, true);
    this.sceneApplied = -1; this.lastCityZoom = null; this.lastCityCenter = null; this.flushScene(); this.staticDirty = true;
    if (this.handle || this.loading) return;
    this.loading = true;
    try {
      // three y la capa se cargan SOLO al activar 2.5D (el bundle inicial no crece).
      const { createCityLayer, CITY_LAYER_ID } = await import("./threeLayer");
      if (this.disposed || !this.on || !this.styleReady) return;
      const h = createCityLayer(this.origin);
      if (!this.map.getLayer(CITY_LAYER_ID)) this.map.addLayer(h.layer);
      this.handle = h;
      this.handle.setMotion?.(this.motion);
      this.handle.setZoom?.(this.map.getZoom?.() ?? 16);
      this.derive(true); this.pushStatic(); this.pushDynamic(false); this.refreshLod();
    } finally { this.loading = false; }
  }

  private teardown(): void {
    try {
      if (this.map.getLayer("city-3d")) this.map.removeLayer("city-3d");
      removeCityLayers(this.map);
      applyAstraAtmosphere(this.map, false);
    } catch { /* mapa ya destruido */ }
    this.handle = null;
  }

  private pushCityData(s: CityScene): void {
    const c = this.map.getCenter?.();
    const zoom = this.map.getZoom?.();
    this.lastCityZoom = typeof zoom === "number" ? this.quantizeZoom(zoom) : null;
    this.lastCityCenter = c ? `${c.lng.toFixed(3)},${c.lat.toFixed(3)}` : null;
    const opts: { center?: { lon: number; lat: number }; zoom?: number; animate?: boolean } = {
      ...(c ? { center: { lon: c.lng, lat: c.lat } } : {}),
      ...(typeof zoom === "number" ? { zoom } : {}),
      animate: this.motion,
    };
    (setCityData as (
      map: MlMap,
      buildings: FeatureCollection,
      parks: FeatureCollection,
      opts?: { center?: { lon: number; lat: number }; zoom?: number; animate?: boolean },
    ) => void)(this.map, s.buildings, s.parks, opts);
  }

  private flushScene(): void {
    const s = this.scene;
    if (!s || !this.on || !this.styleReady || s.version === this.sceneApplied) return;
    this.sceneApplied = s.version;
    this.pushCityData(s);
    this.staticDirty = true; this.pushStatic();
  }

  private derive(framesChanged: boolean): void {
    const f = this.frame;
    if (!f || !framesChanged) return;
    if (f.links !== this.linksRef) {
      this.linksRef = f.links;
      this.links = (f.links as FeatureCollection<LineString>).features.map((x) => {
        const p = x.properties ?? {};
        return { id: String(p.id), coords: x.geometry.coordinates as [number, number][], q: Number(p.q) || 0, cap: Number(p.cap) || 1, lanes: Number(p.lanes) || 1, spill: p.spill === true, instant: p.instant === true };
      });
      this.polys = this.links.map((l) => polyOf(l.coords, this.origin));
      this.roadVersion++;
      this.staticDirty = true;
      this.pushStatic();
      this.queue = placeQueues(this.links, this.origin, MAX_CARS);
      this.partsRef = null; // la zona de fila cambió: recolocar los autos en movimiento
      setSpillPoints(this.map, this.queue.spills.map((s) => ({ lon: this.origin.lon + s.e / (111320 * Math.cos((this.origin.lat * Math.PI) / 180)), lat: this.origin.lat + s.n / 110540 })));
    }
    if (f.particles !== this.partsRef) {
      this.partsRef = f.particles;
      const parts = (f.particles as FeatureCollection<Point>).features.map((x) => ({
        id: String(x.properties?.id), lon: x.geometry.coordinates[0], lat: x.geometry.coordinates[1], bearing: Number(x.properties?.bearing) || 0,
      }));
      this.moving = placeMoving(parts, this.links, this.queue?.extent ?? new Map(), this.origin, MAX_CARS - (this.queue?.cars.length ?? 0));
    }
    if (f.ext !== this.extRef) {
      this.extRef = f.ext;
      this.ext = (f.ext as FeatureCollection<Point>).features.map((x) => {
        const [e, n] = toLocal(this.origin, x.geometry.coordinates[0], x.geometry.coordinates[1]);
        return { e, n, count: Number(x.properties?.e) || 0 };
      });
    }
  }

  private pushDynamic(interpolate: boolean): void {
    if (!this.handle) return;
    const { cars, buses } = splitMovingVehicles(this.moving);
    const d: DynamicScene = { queue: this.queue?.cars ?? [], moving: cars, buses, ext: this.ext };
    this.handle.setDynamic(d, interpolate && this.motion);
  }

  private refreshLod(): void {
    if (!this.handle) return;
    const z = this.map.getZoom();
    const mv = lodMoving(z, this.motion), st = lodStatic(z);
    this.handle.setMovingVisible(mv);
    this.handle.setDetailVisible?.(z >= 14.5);
    this.handle.setZoom?.(z);
    const qz = this.quantizeZoom(z);
    const ck = this.cityCenterKey();
    if (this.scene && this.on && this.styleReady && (this.lastCityZoom !== qz || this.lastCityCenter !== ck)) this.pushCityData(this.scene);
    if (st !== this.lastLod.stat) { this.lastLod.stat = st; this.staticDirty = true; this.pushStatic(); }
    this.lastLod.moving = mv;
  }

  private pushStatic(): void {
    if (!this.handle || !this.staticDirty) return;
    this.staticDirty = false;
    const sc = this.scene, o = this.origin;
    const nearest = (e: number, n: number) => nearestRoad(this.polys, e, n);
    const roads = this.polys.map((poly, i) => ({ poly, lanes: this.links[i]?.lanes ?? 1 }));
    const onRoad = (e: number, n: number, extra = 1.5) => isOnRoad(roads, e, n, extra);
    const orient = (e: number, n: number, maxM: number) => { const r = nearest(e, n); return r && r.dist <= maxM ? facing(r.toE, r.toN) : 0; };
    const cacheKey = sc && this.polys.length > 0 ? `${sc.version}:${this.roadVersion}:${o.lon.toFixed(5)},${o.lat.toFixed(5)}:${this.lastLod.stat}` : null;
    let cached = cacheKey ? staticPlacementCache.find((e) => e.key === cacheKey) : undefined;
    if (!cached) {
      const trees: Placed[] = !this.lastLod.stat ? [] : capInstances((sc?.trees ?? []).filter((t) => { const [e, n] = toLocal(o, t.lon, t.lat); return !onRoad(e, n, 2.5); }), MAX_TREES).map((t) => { const [e, n] = toLocal(o, t.lon, t.lat); return { e, n, heading: (hashStr(t.id) % 628) / 100, seed: hashStr(t.id) }; });
      const signals: Placed[] = capInstances((sc?.signals ?? []).filter((t) => { const [e, n] = toLocal(o, t.lon, t.lat); return !onRoad(e, n, 1); }), MAX_SIGNALS).map((t) => { const [e, n] = toLocal(o, t.lon, t.lat); return { e, n, heading: orient(e, n, 60), seed: hashStr(t.id) }; });
      cached = { key: cacheKey ?? "", trees, signals };
      if (cacheKey) {
        staticPlacementCache.push(cached);
        if (staticPlacementCache.length > 2) staticPlacementCache.shift();
      }
    }
    let shelter: Placed | null = null;
    const pc = (this.stops?.features ?? []).find((f) => f.properties?.is_pc207 === true && f.geometry.type === "Point");
    if (pc && pc.geometry.type === "Point") { const [e, n] = toLocal(o, pc.geometry.coordinates[0], pc.geometry.coordinates[1]); if (!onRoad(e, n, 2.5)) shelter = { e, n, heading: orient(e, n, 80), seed: 1 }; }
    const s: StaticScene = { trees: cached.trees, signals: cached.signals, shelter };
    this.handle.setStatic(s);
  }
}
