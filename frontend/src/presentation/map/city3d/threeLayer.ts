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
  WebGLRenderer,
  type BufferGeometry,
} from "three";
import type { CustomLayerInterface, Map as MlMap } from "maplibre-gl";
import type { LonLat } from "../../../domain/osm";
import { blobShadowGeometry, busGeometry, carGeometry, externalQueueGeometry, shelterGeometry, signalGeometry, treeGeometry } from "./models";
import { CAR_TINTS, MAX_CARS, MAX_SIGNALS, MAX_TREES, lerpPlaced, mercatorOf, type DynamicScene, type Placed, type StaticScene } from "./placement";
import { createBlobShadowTexture, createCarAtlasTexture } from "./textures";

export const CITY_LAYER_ID = "city-3d";
const MAX_EXT = 64;

export interface CityLayerHandle {
  layer: CustomLayerInterface;
  setStatic(s: StaticScene): void;
  setDynamic(d: DynamicScene, interpolate: boolean): void;
  /** Autos en movimiento visibles (LOD por zoom / reduced-motion). */
  setMovingVisible(v: boolean): void;
  stats(): { cars: number; trees: number; signals: number; drawCalls: number; triangles: number };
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
  const material = new MeshBasicMaterial({ vertexColors: true });
  const carMaterial = new MeshBasicMaterial({ map: carAtlas, vertexColors: true });
  const shadowMaterial = new MeshBasicMaterial({
    map: blobShadowTex,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    side: DoubleSide, // group.matrix refleja y<->z
  });
  const geos: BufferGeometry[] = [];
  const mk = (g: BufferGeometry, max: number, mat: MeshBasicMaterial = material, shade = true) => {
    if (shade) bakeShade(g);
    geos.push(g);
    const m = new InstancedMesh(g, mat, max);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0;
    m.setColorAt(0, new Color(1, 1, 1));
    m.instanceColor!.setUsage(DynamicDrawUsage);
    group.add(m);
    return m;
  };
  const carShadow = mk(blobShadowGeometry(), MAX_CARS, shadowMaterial, false);
  const car = mk(carGeometry(), MAX_CARS, carMaterial, true);
  const tree0 = mk(treeGeometry(0), MAX_TREES), tree1 = mk(treeGeometry(1), MAX_TREES);
  const signal = mk(signalGeometry(), MAX_SIGNALS), shelter = mk(shelterGeometry(), 1), ext = mk(externalQueueGeometry(), MAX_EXT);
  const busRef = busGeometry(); geos.push(busRef); // modelo disponible (sin datos de buses en la red modelada)

  const dummy = new Object3D(), tmp = new Color(), white = new Color(1, 1, 1);
  const put = (m: InstancedMesh, i: number, p: Placed | { e: number; n: number; heading: number }, color: Color, sx = 1, sy = 1, sz = 1) => {
    dummy.position.set(p.e, 0, -p.n); dummy.rotation.set(0, p.heading, 0); dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix); m.setColorAt(i, color);
  };
  const carColor = (seed: number) => { const t = CAR_TINTS[seed % CAR_TINTS.length]; return tmp.setRGB(t[0], t[1], t[2]); };
  const touch = (m: InstancedMesh) => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; };

  let queue: Placed[] = [], moving: Placed[] = [], movingVisible = true;
  let prevMoving: Placed[] = [], t0 = 0, dur = 33, lastSet = 0, animating = false, dirtyCars = true;

  const writeCars = (mv: readonly Placed[]) => {
    const nq = Math.min(queue.length, MAX_CARS);
    if (dirtyCars) {
      for (let i = 0; i < nq; i++) {
        put(car, i, queue[i], carColor(queue[i].seed));
        put(carShadow, i, queue[i], white);
      }
    }
    const nm = movingVisible ? Math.min(mv.length, MAX_CARS - nq) : 0;
    for (let i = 0; i < nm; i++) {
      put(car, nq + i, mv[i], carColor(mv[i].seed));
      put(carShadow, nq + i, mv[i], white);
    }
    car.count = nq + nm;
    carShadow.count = nq + nm;
    touch(car);
    touch(carShadow);
    dirtyCars = false;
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
        if (animating) {
          const f = (now - t0) / dur;
          if (f >= 1) { animating = false; writeCars(moving); } else writeCars(lerpPlaced(prevMoving, moving, f));
        }
        main.fromArray(args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>);
        mvp.multiplyMatrices(main, base);
        camera.projectionMatrix.copy(mvp);
        camera.projectionMatrixInverse.copy(mvp).invert();
        renderer.resetState();
        renderer.render(scene, camera);
        if (animating) map.triggerRepaint();
      },
      onRemove() {
        for (const g of geos) g.dispose();
        for (const mat of [material, carMaterial, shadowMaterial]) mat.dispose();
        for (const tex of [carAtlas, blobShadowTex]) tex.dispose();
        for (const m of [carShadow, car, tree0, tree1, signal, shelter, ext]) m.dispose();
        renderer?.dispose(); renderer = null; map = null;
      },
    },
    setStatic(s) {
      const t0s: Placed[] = [], t1s: Placed[] = [];
      for (const t of s.trees.slice(0, MAX_TREES)) ((t.seed & 1) ? t1s : t0s).push(t);
      const fill = (m: InstancedMesh, list: Placed[]) => {
        list.forEach((t, i) => { const k = 0.8 + ((t.seed >>> 8) % 40) / 100, g = 0.86 + ((t.seed >>> 16) % 26) / 100; put(m, i, t, tmp.setRGB(g, g, g), k, k, k); });
        m.count = list.length; touch(m);
      };
      fill(tree0, t0s); fill(tree1, t1s);
      s.signals.slice(0, MAX_SIGNALS).forEach((p, i) => put(signal, i, p, tmp.setRGB(1, 1, 1)));
      signal.count = Math.min(s.signals.length, MAX_SIGNALS); touch(signal);
      if (s.shelter) put(shelter, 0, s.shelter, tmp.setRGB(1, 1, 1)); shelter.count = s.shelter ? 1 : 0; touch(shelter);
      map?.triggerRepaint();
    },
    setDynamic(d, interpolate) {
      const nowMs = performance.now();
      queue = d.queue; dirtyCars = true;
      prevMoving = interpolate && lastSet ? lerpPlaced(prevMoving, moving, Math.min(1, (nowMs - t0) / dur)) : d.moving;
      if (lastSet) dur = Math.min(120, Math.max(16, 0.6 * dur + 0.4 * (nowMs - lastSet)));
      lastSet = nowMs; t0 = nowMs; moving = d.moving;
      animating = interpolate && movingVisible && moving.length > 0 && prevMoving.length === moving.length;
      if (!animating) writeCars(moving);
      d.ext.slice(0, MAX_EXT).forEach((x, i) => put(ext, i, { e: x.e, n: x.n, heading: 0 }, PURPLE, 2.6, Math.min(28, Math.max(3, 2 + x.count / 4)), 2.6));
      ext.count = Math.min(d.ext.length, MAX_EXT); touch(ext);
      map?.triggerRepaint();
    },
    setMovingVisible(v) {
      if (v === movingVisible) return;
      movingVisible = v; dirtyCars = true; if (!v) animating = false;
      writeCars(moving); map?.triggerRepaint();
    },
    stats() {
      const meshes = [carShadow, car, tree0, tree1, signal, shelter, ext];
      const calls = meshes.filter((m) => m.count > 0).length;
      const tri = meshes.reduce((a, m) => a + m.count * ((m.geometry.getAttribute("position").count) / 3), 0);
      return { cars: car.count, trees: tree0.count + tree1.count, signals: signal.count, drawCalls: calls, triangles: tri };
    },
  };
  return handle;
}
