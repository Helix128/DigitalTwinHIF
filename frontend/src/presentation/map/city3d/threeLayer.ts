/**
 * Capa custom MapLibre con three.js (carga diferida con import()). Comparte el contexto GL del mapa; un InstancedMesh
 * por modelo (un draw call por tipo), buffers preasignados y material único con vertexColors + tinte por instancia.
 * Material sin luces con sombreado horneado. Marco de modelo: Y-arriba, +X adelante, metros. La matriz de MapLibre (mercator) se compone en doble precisión en la CPU
 * (origen + escala) y el grupo solo aplica la reflexión (x,y,z)→(x,z,y), de modo que three invierte la orientación de caras.
 */
import {
  Camera,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  LinearSRGBColorSpace,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  Scene,
  StaticDrawUsage,
  WebGLRenderer,
  type BufferGeometry,
  type Usage,
} from "three";
import type { CustomLayerInterface, Map as MlMap } from "maplibre-gl";
import type { LonLat } from "../../../domain/osm";
import {
  blobShadowGeometry,
  brakeGlowGeometry,
  busGeometry,
  busLodGeometry,
  carGeometry,
  carLodGeometry,
  externalQueueGeometry,
  externalQueueLodGeometry,
  shelterGeometry,
  shelterLodGeometry,
  signalGeometry,
  signalLampGeometry,
  signalLodGeometry,
  treeGeometry,
  treeLodGeometry,
} from "./models";
import {
  BUS_TINTS,
  CAR_PITCH_M,
  CAR_TINTS,
  MAX_BUSES,
  MAX_CARS,
  MAX_SIGNALS,
  MAX_TREES,
  lerpPlaced,
  mercatorOf,
  signalPhase,
  type DynamicScene,
  type ExtMarker,
  type Placed,
  type StaticScene,
} from "./placement";
import { createBlobShadowTexture, createCarAtlasTexture } from "./textures";

export const CITY_LAYER_ID = "city-3d";
const MAX_EXT = 64;
const MAX_ACTIVE_TREES = 1200;
const MAX_STATIC_SHADOWS = MAX_ACTIVE_TREES + MAX_SIGNALS + 1;
const MAX_DYNAMIC_SHADOWS = MAX_CARS + MAX_BUSES + MAX_EXT;
const CAR_LOD_ZOOM = 15.8;
const TREE_LOD_ZOOM = 15.5;
const SHADOW_CUTOFF_ZOOM = 13.5;
const LOD_MORPH_MS = 220;

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface CityLayerHandle {
  layer: CustomLayerInterface;
  setStatic(s: StaticScene): void;
  setDynamic(d: DynamicScene, interpolate: boolean): void;
  /** Autos en movimiento visibles (LOD por zoom / reduced-motion). */
  setMovingVisible(v: boolean): void;
  /** Detalles cercanos (luces de freno) visibles según LOD de zoom. */
  setDetailVisible?(v: boolean): void;
  /** Actualiza zoom para LoDs, transición easeOutExpo y atenuación de sombras. */
  setZoom?(z: number): void;
  /** Habilita o pausa animación y ciclos de semáforos. */
  setMotion?(v: boolean): void;
  stats(): {
    cars: number;
    buses: number;
    shadows: number;
    shadowOpacity: number;
    brakeGlow: number;
    trees: number;
    signals: number;
    drawCalls: number;
    triangles: number;
  };
}

interface ShadowEntry {
  e: number;
  n: number;
  heading: number;
  sx: number;
  sz: number;
}

const PURPLE = new Color(0.66, 0.33, 0.97);

/**
 * Sombreado horneado en el color de vértice (luz fija desde el sur-oeste y arriba, marco de modelo E,U,S): material sin
 * luces ⇒ sin dependencia de uniformes de iluminación del contexto compartido y un único programa de shader barato.
 */
function bakeShade(g: BufferGeometry): void {
  const n = g.getAttribute("normal"), c = g.getAttribute("color");
  if (!n || !c) return;
  const L = [-0.35, 0.82, 0.45], len = Math.hypot(L[0], L[1], L[2]);
  for (let i = 0; i < n.count; i++) {
    const d = Math.max(0, (n.getX(i) * L[0] + n.getY(i) * L[1] + n.getZ(i) * L[2]) / len);
    const k = 0.58 + 0.5 * d;
    c.setXYZ(i, Math.min(1, c.getX(i) * k), Math.min(1, c.getY(i) * k), Math.min(1, c.getZ(i) * k));
  }
  c.needsUpdate = true;
}

function lerpInto(
  buf: Placed[],
  pool: Placed[],
  a: readonly Placed[],
  b: readonly Placed[],
  f: number,
  maxJump = 40,
): readonly Placed[] {
  if (a.length !== b.length || f >= 1) return b;
  const n = b.length;
  while (pool.length < n) pool.push({ e: 0, n: 0, heading: 0, seed: 0 });
  buf.length = n;
  for (let i = 0; i < n; i++) {
    const p = a[i], q = b[i], dst = pool[i];
    if (Math.hypot(q.e - p.e, q.n - p.n) > maxJump) {
      dst.e = q.e; dst.n = q.n; dst.heading = q.heading; dst.seed = q.seed;
    } else {
      let dh = q.heading - p.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      dst.e = p.e + (q.e - p.e) * f;
      dst.n = p.n + (q.n - p.n) * f;
      dst.heading = p.heading + dh * f;
      dst.seed = q.seed;
    }
    buf[i] = dst;
  }
  return buf;
}

function buildQueueShadowStrips(queue: readonly Placed[]): ShadowEntry[] {
  const runs: { head: Placed; tail: Placed; count: number }[] = [];
  const limit = Math.min(queue.length, MAX_CARS);
  for (let i = 0; i < limit; i++) {
    const p = queue[i];
    let matched: { head: Placed; tail: Placed; count: number } | null = null;
    const minIdx = Math.max(0, runs.length - 8);
    for (let r = runs.length - 1; r >= minIdx; r--) {
      const cand = runs[r];
      const dh = Math.abs(Math.atan2(Math.sin(p.heading - cand.tail.heading), Math.cos(p.heading - cand.tail.heading)));
      if (dh >= 0.14) continue;
      const de = p.e - cand.tail.e, dn = p.n - cand.tail.n;
      if (Math.hypot(de, dn) > CAR_PITCH_M + 1.2) continue;
      const lat = Math.abs(-de * Math.sin(cand.tail.heading) + dn * Math.cos(cand.tail.heading));
      if (lat < 1.2) { matched = cand; break; }
    }
    if (matched) { matched.tail = p; matched.count++; }
    else runs.push({ head: p, tail: p, count: 1 });
  }
  return runs.map((run) => {
    if (run.count === 1) return { e: run.head.e, n: run.head.n, heading: run.head.heading, sx: 1, sz: 1 };
    const de = run.tail.e - run.head.e, dn = run.tail.n - run.head.n;
    const span = Math.hypot(de, dn);
    return {
      e: (run.head.e + run.tail.e) * 0.5,
      n: (run.head.n + run.tail.n) * 0.5,
      heading: span > 0.1 ? Math.atan2(dn, de) : run.head.heading,
      sx: (span + 5.0) / 5.0,
      sz: 1,
    };
  });
}

function buildStaticShadowEntries(
  trees: readonly Placed[],
  signals: readonly Placed[],
  shelter: Placed | null,
): ShadowEntry[] {
  const out: ShadowEntry[] = [];
  const cells = new Map<string, { minE: number; maxE: number; minN: number; maxN: number }>();
  for (const t of trees) {
    const k = 0.8 + ((t.seed >>> 8) % 40) / 100;
    const r = 2.15 * k;
    const key = `${Math.floor(t.e / 12)}:${Math.floor(t.n / 12)}`;
    const box = cells.get(key);
    if (!box) {
      cells.set(key, { minE: t.e - r, maxE: t.e + r, minN: t.n - r, maxN: t.n + r });
    } else {
      if (t.e - r < box.minE) box.minE = t.e - r;
      if (t.e + r > box.maxE) box.maxE = t.e + r;
      if (t.n - r < box.minN) box.minN = t.n - r;
      if (t.n + r > box.maxN) box.maxN = t.n + r;
    }
  }
  for (const b of cells.values()) {
    out.push({
      e: (b.minE + b.maxE) * 0.5,
      n: (b.minN + b.maxN) * 0.5,
      heading: 0,
      sx: (b.maxE - b.minE) / 5.0,
      sz: (b.maxN - b.minN) / 2.35,
    });
  }
  for (const s of signals) {
    out.push({ e: s.e, n: s.n, heading: s.heading, sx: 1.4 / 5.0, sz: 1.4 / 2.35 });
  }
  if (shelter) {
    out.push({ e: shelter.e, n: shelter.n, heading: shelter.heading, sx: 0.88, sz: 0.98 });
  }
  return out;
}

export function createCityLayer(origin: LonLat): CityLayerHandle {
  const om = mercatorOf(origin.lon, origin.lat);
  let map: MlMap | null = null, renderer: WebGLRenderer | null = null;
  const scene = new Scene(), camera = new Camera();
  const group = new Group();
  group.matrixAutoUpdate = false;
  group.matrix.set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1); // reflexión y↔z
  scene.add(group);
  // Base mercator (doble precisión): T(origen) · S(1 m).
  const base = new Matrix4().makeTranslation(om.x, om.y, 0).multiply(new Matrix4().makeScale(om.meter, om.meter, om.meter));
  const mvp = new Matrix4(), main = new Matrix4();

  const carAtlas = createCarAtlasTexture();
  const blobShadowTex = createBlobShadowTexture();
  const material = new MeshBasicMaterial({ vertexColors: true, transparent: false, opacity: 1 });
  const hiDynamicMat = new MeshBasicMaterial({ vertexColors: true, transparent: false, opacity: 1 });
  const lodDynamicMat = new MeshBasicMaterial({ vertexColors: true, transparent: false, opacity: 1 });
  const lodStaticMat = new MeshBasicMaterial({ vertexColors: true, transparent: false, opacity: 1 });
  const carMaterial = new MeshBasicMaterial({ map: carAtlas, vertexColors: true, transparent: false, opacity: 1 });
  const shadowMaterial = new MeshBasicMaterial({
    map: blobShadowTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    side: DoubleSide, // group.matrix refleja y<->z
  });
  const brakeGlowMaterial = new MeshBasicMaterial({
    color: 0xff2b2b,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    side: DoubleSide,
  });
  const signalLampMaterial = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
  const geos: BufferGeometry[] = [];
  const mk = (g: BufferGeometry, max: number, mat: MeshBasicMaterial = material, shade = true, usage: Usage = DynamicDrawUsage) => {
    if (shade) bakeShade(g);
    geos.push(g);
    const m = new InstancedMesh(g, mat, max);
    m.instanceMatrix.setUsage(usage);
    m.frustumCulled = false; m.count = 0;
    m.setColorAt(0, new Color(1, 1, 1));
    m.instanceColor!.setUsage(usage);
    group.add(m);
    return m;
  };
  const staticShadows = mk(blobShadowGeometry(), MAX_STATIC_SHADOWS, shadowMaterial, false, StaticDrawUsage);
  const dynamicShadows = mk(blobShadowGeometry(), MAX_DYNAMIC_SHADOWS, shadowMaterial, false, DynamicDrawUsage);
  const car = mk(carGeometry(), MAX_CARS, carMaterial, true);
  const carLod = mk(carLodGeometry(), MAX_CARS, lodDynamicMat, true);
  const bus = mk(busGeometry(), MAX_BUSES, hiDynamicMat, true);
  const busLod = mk(busLodGeometry(), MAX_BUSES, lodDynamicMat, true);
  const brakeGlow = mk(brakeGlowGeometry(), MAX_CARS, brakeGlowMaterial, false);
  const treeCap = Math.min(MAX_TREES, MAX_ACTIVE_TREES);
  const tree0 = mk(treeGeometry(0), treeCap), tree1 = mk(treeGeometry(1), treeCap);
  const treeLod = mk(treeLodGeometry(), treeCap, lodStaticMat, true);
  const signal = mk(signalGeometry(), MAX_SIGNALS);
  const signalLod = mk(signalLodGeometry(), MAX_SIGNALS, lodStaticMat, true);
  const signalLamp = mk(signalLampGeometry(), MAX_SIGNALS, signalLampMaterial, false);
  const shelter = mk(shelterGeometry(), 1), shelterLod = mk(shelterLodGeometry(), 1, lodStaticMat, true);
  const ext = mk(externalQueueGeometry(), MAX_EXT, hiDynamicMat), extLod = mk(externalQueueLodGeometry(), MAX_EXT, lodDynamicMat, true);

  const dummy = new Object3D(), tmp = new Color(), white = new Color(1, 1, 1);
  const put = (m: InstancedMesh, i: number, p: Placed | { e: number; n: number; heading: number }, color: Color, sx = 1, sy = 1, sz = 1, y = 0) => {
    dummy.position.set(p.e, y, -p.n); dummy.rotation.set(0, p.heading, 0); dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, color);
  };
  const carColor = (seed: number) => { const t = CAR_TINTS[seed % CAR_TINTS.length]; return tmp.setRGB(t[0], t[1], t[2]); };
  const busColor = (seed: number) => { const t = BUS_TINTS[(seed >>> 0) % BUS_TINTS.length]; return tmp.setRGB(t[0], t[1], t[2]); };
  const touch = (m: InstancedMesh) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };

  let queue: Placed[] = [], moving: Placed[] = [], movingBuses: Placed[] = [], extList: ExtMarker[] = [];
  let movingVisible = true, detailVisible = true, motionAllowed = true;
  let currentZoom = 16, useCarLod = false, useTreeLod = false;
  let carFadeStart = -Infinity, treeFadeStart = -Infinity, carFadeAlpha = 1, treeFadeAlpha = 1;
  const setMatAlpha = (m: MeshBasicMaterial, alpha: number) => {
    const fading = alpha < 0.999;
    m.transparent = fading;
    m.opacity = fading ? Math.max(0, alpha) : 1;
  };
  let prevMoving: Placed[] = [], prevBuses: Placed[] = [], t0 = 0, dur = 33, lastSet = 0, animating = false;
  let dirtyCars = true;
  const interpPool: Placed[] = [], interpBuf: Placed[] = [];
  const interpBusPool: Placed[] = [], interpBusBuf: Placed[] = [];
  let treesList: Placed[] = [], signalsList: Placed[] = [], shelterItem: Placed | null = null;
  let staticShadowEntries: ShadowEntry[] = [], queueShadowStrips: ShadowEntry[] = [];
  let lastSignalMs = -Infinity;
  const lastSignalLensY = new Float32Array(MAX_SIGNALS);

  const syncSignals = (timeMs: number): boolean => {
    if (useTreeLod) {
      signalLamp.count = 0;
      return false;
    }
    const n = signalsList.length;
    signalLamp.count = n;
    if (n === 0) return false;
    let changed = false;
    for (let i = 0; i < n; i++) {
      const p = signalsList[i];
      const phase = signalPhase(p.seed, timeMs);
      if (lastSignalLensY[i] !== phase.lensY) {
        lastSignalLensY[i] = phase.lensY;
        changed = true;
      }
      put(signalLamp, i, p, tmp.setRGB(phase.color[0], phase.color[1], phase.color[2]), 1, 1, 1, phase.lensY);
    }
    touch(signalLamp);
    return changed;
  };

  const writeStaticProps = () => {
    const fading = treeFadeStart >= 0 && treeFadeAlpha < 0.999;
    if (fading) {
      setMatAlpha(material, useTreeLod ? 1 - treeFadeAlpha : treeFadeAlpha);
      setMatAlpha(lodStaticMat, useTreeLod ? treeFadeAlpha : 1 - treeFadeAlpha);
    } else {
      setMatAlpha(material, 1);
      setMatAlpha(lodStaticMat, 1);
    }

    if (useTreeLod || fading) {
      treesList.forEach((t, i) => {
        const k = 0.8 + ((t.seed >>> 8) % 40) / 100, g = 0.86 + ((t.seed >>> 16) % 26) / 100;
        put(treeLod, i, t, tmp.setRGB(g, g, g), k, k, k);
      });
      treeLod.count = treesList.length; touch(treeLod);

      signalsList.forEach((p, i) => put(signalLod, i, p, white));
      signalLod.count = signalsList.length; touch(signalLod);

      if (shelterItem) put(shelterLod, 0, shelterItem, white);
      shelterLod.count = shelterItem ? 1 : 0; touch(shelterLod);
    } else {
      treeLod.count = 0; signalLod.count = 0; shelterLod.count = 0;
    }

    if (!useTreeLod || fading) {
      const t0s: Placed[] = [], t1s: Placed[] = [];
      for (const t of treesList) ((t.seed & 1) ? t1s : t0s).push(t);
      const fill = (m: InstancedMesh, list: Placed[]) => {
        list.forEach((t, i) => {
          const k = 0.8 + ((t.seed >>> 8) % 40) / 100, g = 0.86 + ((t.seed >>> 16) % 26) / 100;
          put(m, i, t, tmp.setRGB(g, g, g), k, k, k);
        });
        m.count = list.length; touch(m);
      };
      fill(tree0, t0s); fill(tree1, t1s);

      signalsList.forEach((p, i) => put(signal, i, p, white));
      signal.count = signalsList.length; touch(signal);
      lastSignalLensY.fill(-1);
      syncSignals(motionAllowed ? performance.now() : 0);

      if (shelterItem) put(shelter, 0, shelterItem, white);
      shelter.count = shelterItem ? 1 : 0; touch(shelter);
    } else {
      tree0.count = 0; tree1.count = 0; signal.count = 0; signalLamp.count = 0; shelter.count = 0;
    }
  };

  const writeExt = () => {
    const fading = carFadeStart >= 0 && carFadeAlpha < 0.999;
    const n = Math.min(extList.length, MAX_EXT);
    const writeTarget = (m: InstancedMesh) => {
      for (let i = 0; i < n; i++) {
        const x = extList[i];
        put(m, i, { e: x.e, n: x.n, heading: 0 }, PURPLE, 2.6, Math.min(28, Math.max(3, 2 + x.count / 4)), 2.6);
      }
      m.count = n;
      touch(m);
    };
    if (!useCarLod || fading) writeTarget(ext); else ext.count = 0;
    if (useCarLod || fading) writeTarget(extLod); else extLod.count = 0;
  };

  const writeStaticShadows = () => {
    const n = Math.min(staticShadowEntries.length, MAX_STATIC_SHADOWS);
    for (let i = 0; i < n; i++) {
      const s = staticShadowEntries[i];
      put(staticShadows, i, s, white, s.sx, 1, s.sz);
    }
    staticShadows.count = currentZoom < SHADOW_CUTOFF_ZOOM ? 0 : n;
    touch(staticShadows);
  };

  const writeDynamicShadows = (mv: readonly Placed[], mb: readonly Placed[]) => {
    if (currentZoom < SHADOW_CUTOFF_ZOOM) {
      dynamicShadows.count = 0;
      return;
    }
    let idx = 0;
    for (let i = 0; i < queueShadowStrips.length && idx < MAX_DYNAMIC_SHADOWS; i++) {
      const s = queueShadowStrips[i];
      put(dynamicShadows, idx++, s, white, s.sx, 1, s.sz);
    }
    const nq = Math.min(queue.length, MAX_CARS);
    const nm = movingVisible ? Math.min(mv.length, MAX_CARS - nq) : 0;
    for (let i = 0; i < nm && idx < MAX_DYNAMIC_SHADOWS; i++) put(dynamicShadows, idx++, mv[i], white);
    const nb = movingVisible ? Math.min(mb.length, MAX_BUSES) : 0;
    for (let i = 0; i < nb && idx < MAX_DYNAMIC_SHADOWS; i++) put(dynamicShadows, idx++, mb[i], white, 2.64, 1, 1.36);
    const ne = Math.min(extList.length, MAX_EXT);
    for (let i = 0; i < ne && idx < MAX_DYNAMIC_SHADOWS; i++) {
      const x = extList[i];
      put(dynamicShadows, idx++, { e: x.e, n: x.n, heading: 0 }, white, 3.25 / 5.0, 1, 3.25 / 2.35);
    }
    dynamicShadows.count = idx;
    touch(dynamicShadows);
  };

  const writeCars = (mv: readonly Placed[], mb: readonly Placed[]) => {
    const fading = carFadeStart >= 0 && carFadeAlpha < 0.999;
    if (fading) {
      const hiAlpha = useCarLod ? 1 - carFadeAlpha : carFadeAlpha;
      const loAlpha = useCarLod ? carFadeAlpha : 1 - carFadeAlpha;
      setMatAlpha(carMaterial, hiAlpha);
      setMatAlpha(hiDynamicMat, hiAlpha);
      setMatAlpha(lodDynamicMat, loAlpha);
    } else {
      setMatAlpha(carMaterial, 1);
      setMatAlpha(hiDynamicMat, 1);
      setMatAlpha(lodDynamicMat, 1);
    }

    const nq = Math.min(queue.length, MAX_CARS);
    const nm = movingVisible ? Math.min(mv.length, MAX_CARS - nq) : 0;
    const nb = movingVisible ? Math.min(mb.length, MAX_BUSES) : 0;

    if (dirtyCars) {
      for (let i = 0; i < nq; i++) {
        if (!useCarLod || fading) put(car, i, queue[i], carColor(queue[i].seed));
        if (useCarLod || fading) put(carLod, i, queue[i], carColor(queue[i].seed));
        if (detailVisible) put(brakeGlow, i, queue[i], white);
      }
      if (detailVisible) {
        brakeGlow.count = nq;
        touch(brakeGlow);
      } else {
        brakeGlow.count = 0;
      }
    }

    if (!useCarLod || fading) {
      for (let i = 0; i < nm; i++) put(car, nq + i, mv[i], carColor(mv[i].seed));
      for (let i = 0; i < nb; i++) put(bus, i, mb[i], busColor(mb[i].seed));
      car.count = nq + nm; bus.count = nb;
      touch(car); touch(bus);
    } else {
      car.count = 0; bus.count = 0;
    }

    if (useCarLod || fading) {
      for (let i = 0; i < nm; i++) put(carLod, nq + i, mv[i], carColor(mv[i].seed));
      for (let i = 0; i < nb; i++) put(busLod, i, mb[i], busColor(mb[i].seed));
      carLod.count = nq + nm; busLod.count = nb;
      touch(carLod); touch(busLod);
    } else {
      carLod.count = 0; busLod.count = 0;
    }

    writeDynamicShadows(mv, mb);
    dirtyCars = false;
  };

  const currentInterp = (now: number) => {
    const f = animating ? Math.min(1, (now - t0) / dur) : 1;
    const curCars = animating && prevMoving.length === moving.length ? lerpInto(interpBuf, interpPool, prevMoving, moving, f) : moving;
    const curBuses = animating && prevBuses.length === movingBuses.length ? lerpInto(interpBusBuf, interpBusPool, prevBuses, movingBuses, f) : movingBuses;
    return { curCars, curBuses };
  };

  const handle: CityLayerHandle = {
    layer: {
      id: CITY_LAYER_ID, type: "custom", renderingMode: "3d",
      onAdd(m, gl) {
        map = m;
        renderer = new WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
        renderer.autoClear = false;
        renderer.outputColorSpace = LinearSRGBColorSpace;
      },
      render(_gl, args) {
        if (!renderer || !map) return;
        const now = performance.now();
        let carFading = false;
        if (carFadeStart >= 0) {
          const t = (now - carFadeStart) / LOD_MORPH_MS;
          if (t >= 1) { carFadeStart = -Infinity; carFadeAlpha = 1; }
          else { carFadeAlpha = 1 - Math.pow(2, -10 * t); carFading = true; }
          dirtyCars = true;
        }
        if (animating || carFading) {
          let curCars: readonly Placed[] = moving;
          let curBuses: readonly Placed[] = movingBuses;
          if (animating) {
            const f = (now - t0) / dur;
            if (f >= 1) animating = false;
            else {
              curCars = prevMoving.length === moving.length ? lerpInto(interpBuf, interpPool, prevMoving, moving, f) : moving;
              curBuses = prevBuses.length === movingBuses.length ? lerpInto(interpBusBuf, interpBusPool, prevBuses, movingBuses, f) : movingBuses;
            }
          }
          writeCars(curCars, curBuses);
          if (carFading || carFadeStart === -Infinity) writeExt();
        }
        let treeFading = false;
        if (treeFadeStart >= 0) {
          const t = (now - treeFadeStart) / LOD_MORPH_MS;
          if (t >= 1) { treeFadeStart = -Infinity; treeFadeAlpha = 1; }
          else { treeFadeAlpha = 1 - Math.pow(2, -10 * t); treeFading = true; }
          writeStaticProps();
        }
        let signalChanged = false;
        if (signal.count > 0 && motionAllowed && now - lastSignalMs >= 250) {
          lastSignalMs = now;
          signalChanged = syncSignals(now);
        }
        main.fromArray(args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>);
        mvp.multiplyMatrices(main, base);
        camera.projectionMatrix.copy(mvp);
        camera.projectionMatrixInverse.copy(mvp).invert();
        renderer.resetState();
        renderer.render(scene, camera);
        if (animating || carFading || treeFading || signalChanged) map.triggerRepaint();
      },
      onRemove() {
        for (const g of geos) g.dispose();
        for (const mat of [material, hiDynamicMat, lodDynamicMat, lodStaticMat, carMaterial, shadowMaterial, brakeGlowMaterial, signalLampMaterial]) mat.dispose();
        for (const tex of [carAtlas, blobShadowTex]) tex.dispose();
        for (const m of [
          staticShadows, dynamicShadows, car, carLod, bus, busLod, brakeGlow,
          tree0, tree1, treeLod, signal, signalLod, signalLamp, shelter, shelterLod, ext, extLod,
        ]) m.dispose();
        renderer?.dispose(); renderer = null; map = null;
      },
    },
    setStatic(s) {
      treesList = s.trees.slice(0, MAX_ACTIVE_TREES);
      signalsList = s.signals.slice(0, MAX_SIGNALS);
      shelterItem = s.shelter;
      lastSignalMs = performance.now();
      writeStaticProps();

      staticShadowEntries = buildStaticShadowEntries(treesList, signalsList, shelterItem);
      writeStaticShadows();
      map?.triggerRepaint();
    },
    setDynamic(d, interpolate) {
      const nowMs = performance.now();
      const busesIn = d.buses ?? [];
      queue = d.queue; extList = d.ext; dirtyCars = true;
      queueShadowStrips = buildQueueShadowStrips(queue);
      const f = Math.min(1, (nowMs - t0) / dur);
      prevMoving = interpolate && lastSet ? lerpPlaced(prevMoving, moving, f) : d.moving;
      prevBuses = interpolate && lastSet ? lerpPlaced(prevBuses, movingBuses, f) : busesIn;
      if (lastSet) dur = Math.min(120, Math.max(16, 0.6 * dur + 0.4 * (nowMs - lastSet)));
      lastSet = nowMs; t0 = nowMs; moving = d.moving; movingBuses = busesIn;
      animating = interpolate && movingVisible && (
        (moving.length > 0 && prevMoving.length === moving.length) ||
        (movingBuses.length > 0 && prevBuses.length === movingBuses.length)
      );
      if (!animating) writeCars(moving, movingBuses);
      writeExt();
      map?.triggerRepaint();
    },
    setMovingVisible(v) {
      if (v === movingVisible) return;
      movingVisible = v; dirtyCars = true; if (!v) animating = false;
      writeCars(moving, movingBuses); map?.triggerRepaint();
    },
    setDetailVisible(v) {
      if (v === detailVisible) return;
      detailVisible = v;
      dirtyCars = true;
      const { curCars, curBuses } = currentInterp(performance.now());
      writeCars(curCars, curBuses);
      map?.triggerRepaint();
    },
    setZoom(z) {
      const prevCutoff = currentZoom < SHADOW_CUTOFF_ZOOM;
      const nextCutoff = z < SHADOW_CUTOFF_ZOOM;
      const prevShadowOp = shadowMaterial.opacity;
      const prevBrakeOp = brakeGlowMaterial.opacity;
      currentZoom = z;
      shadowMaterial.opacity = nextCutoff ? 0 : 0.14 + 0.42 * smoothstep(SHADOW_CUTOFF_ZOOM, 16.5, z);
      brakeGlowMaterial.opacity = smoothstep(14.5, 15.5, z) * 0.92;

      const nextCarLod = z < CAR_LOD_ZOOM;
      const nextTreeLod = z < TREE_LOD_ZOOM;
      let changed = prevCutoff !== nextCutoff || prevShadowOp !== shadowMaterial.opacity || prevBrakeOp !== brakeGlowMaterial.opacity;
      const { curCars, curBuses } = currentInterp(performance.now());

      if (prevCutoff !== nextCutoff) {
        staticShadows.count = nextCutoff ? 0 : Math.min(staticShadowEntries.length, MAX_STATIC_SHADOWS);
      }

      if (nextCarLod !== useCarLod) {
        useCarLod = nextCarLod;
        changed = true;
        dirtyCars = true;
        if (motionAllowed && (queue.length > 0 || extList.length > 0 || (movingVisible && (moving.length > 0 || movingBuses.length > 0)))) {
          carFadeStart = performance.now();
          carFadeAlpha = 0.05;
        } else {
          carFadeStart = -Infinity;
          carFadeAlpha = 1;
        }
        writeCars(curCars, curBuses);
        writeExt();
      } else if (prevCutoff !== nextCutoff) {
        writeDynamicShadows(curCars, curBuses);
      }

      if (nextTreeLod !== useTreeLod) {
        useTreeLod = nextTreeLod;
        changed = true;
        if (motionAllowed && (treesList.length > 0 || signalsList.length > 0 || shelterItem !== null)) {
          treeFadeStart = performance.now();
          treeFadeAlpha = 0.05;
        } else {
          treeFadeStart = -Infinity;
          treeFadeAlpha = 1;
        }
        writeStaticProps();
      }

      if (changed) map?.triggerRepaint();
    },
    setMotion(v) {
      if (v === motionAllowed) return;
      motionAllowed = v;
      if (!v) {
        animating = false;
        if (carFadeStart >= 0) {
          carFadeStart = -Infinity; carFadeAlpha = 1;
          dirtyCars = true;
          writeCars(moving, movingBuses);
          writeExt();
        }
        if (treeFadeStart >= 0) {
          treeFadeStart = -Infinity; treeFadeAlpha = 1;
          writeStaticProps();
        }
      } else if (signal.count > 0) map?.triggerRepaint();
    },
    stats() {
      const meshes = [staticShadows, dynamicShadows, car, carLod, bus, busLod, tree0, tree1, treeLod, signal, signalLod, signalLamp, shelter, shelterLod, ext, extLod];
      const calls = meshes.filter((m) => m.count > 0).length;
      const tri = meshes.reduce((a, m) => a + m.count * ((m.geometry.getAttribute("position").count) / 3), 0);
      return {
        cars: car.count + carLod.count,
        buses: bus.count + busLod.count,
        shadows: staticShadows.count + dynamicShadows.count,
        shadowOpacity: shadowMaterial.opacity,
        brakeGlow: brakeGlow.count,
        trees: tree0.count + tree1.count + treeLod.count,
        signals: signal.count + signalLod.count,
        drawCalls: calls,
        triangles: tri,
      };
    },
  };
  return handle;
}
