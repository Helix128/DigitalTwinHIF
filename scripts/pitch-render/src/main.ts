/**
 * Maqueta 3D pre-renderizada del pitch REMUS.
 *
 * Reusa SIN copiar los modelos Astra (`city3d/models.ts`), sus texturas (`textures.ts`), la paleta
 * (`palette.ts`) y la colocación pura (`placement.ts`) de la app. Las colas salen de `data/frames.json`
 * (motor real, ver `scripts/export_scene_frames.py`); los edificios son huellas OSM de `cases/layers/`
 * extruidas (alturas por etiqueta `height`/`building:levels`, o supuestas, recortadas a MAX_H_M).
 *
 * Expone `window.renderShot(id)`: dibuja la toma y devuelve las anclas en pantalla (0..1) de las etiquetas.
 */
import {
  ACESFilmicToneMapping, AmbientLight, BoxGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry,
  DataTexture, DirectionalLight, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, HemisphereLight, InstancedMesh,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, MeshBasicMaterial, OrthographicCamera,
  PCFShadowMap, PlaneGeometry, Quaternion, RGBAFormat, RepeatWrapping, Scene, Shape, SRGBColorSpace, TorusGeometry,
  UnsignedByteType, Vector2, Vector3, WebGLRenderer,
} from "three";
import frames from "../data/frames.json";
import bldRaw from "../../../cases/layers/osm_costanera_buildings.geojson?raw";
import waysRaw from "../../../cases/layers/osm_costanera_ways.geojson?raw";
import { busGeometry, carGeometry, externalQueueGeometry, signalGeometry, treeGeometry } from "../../../frontend/src/presentation/map/city3d/models";
import { createBuildingFacadeImage, createCarAtlasTexture, type BuildingFacadeVariant } from "../../../frontend/src/presentation/map/city3d/textures";
import { ASTRA_PALETTE } from "../../../frontend/src/presentation/map/palette";
import {
  CAR_PITCH_M, LANE_WIDTH_M, carTint, placeQueues, pointOn, polyOf, toLocal, type LinkInput, type Placed, type Poly,
} from "../../../frontend/src/presentation/map/city3d/placement";
import { hashStr } from "../../../frontend/src/domain/osm";

const W = 3840, H = 2160;
const MAX_H_M = 34; // recorte de altura para la composición: volúmenes simplificados (la Gran Torre Costanera mide ~300 m)
const TURQUOISE = "#2DD4BF", SPILL = "#EF4444", EXTERNAL = "#A855F7";

type Kind = "ok" | "full" | "spill";
interface Callout { link: string; id: string }
interface ShotCfg {
  caseId: "costanera_nueva_tajamar" | "costanera_holanda_hospital";
  scenario: "base" | "fixed" | "karp";
  focus: [number, number]; // e, n locales (m) respecto al centro del caso
  view: number; // alto visible (m) de la proyección ortográfica
  az: number; // grados: acimut desde el que mira la cámara (0 = desde el norte, 90 = desde el este)
  el: number; // elevación de la cámara (grados); 35,264 = isométrica
  sun: { az: number; el: number; color: string; intensity: number; hemi: number; ambient?: number };
  bg: string; // CSS del fondo (detrás del canvas transparente)
  callouts: Callout[];
  markers: boolean; // dibuja banderas de estado (forma) sobre los tramos con callout
  strips?: boolean; // huella y bordes de la fila (por defecto sí; la toma de cierre va sin señalética)
  clock?: "day" | "sunset";
  /** Desplazamiento de la cámara en pantalla (fracción del alto) para dejar aire a texto/recortes. */
  shift?: [number, number];
}

const DAY_SUN = { az: 250, el: 34, color: "#FFD9A8", intensity: 4.6, hemi: 1.15, ambient: 0.4 };
const BG_DAY = "radial-gradient(120% 90% at 50% 40%, #14171c 0%, #09090B 70%)";

const SHOTS: Record<string, ShotCfg> = {
  hook: {
    caseId: "costanera_nueva_tajamar", scenario: "base", focus: [4, 4], view: 185, az: 315, el: 35.264,
    sun: DAY_SUN, bg: BG_DAY, markers: true,
    callouts: [{ link: "lk_ab_west_in", id: "west" }, { link: "lk_ab_mid", id: "mid" }, { link: "lk_tajamar_south_in", id: "tajamar" }],
  },
  "compare-base": {
    caseId: "costanera_nueva_tajamar", scenario: "base", focus: [4, 4], view: 185, az: 315, el: 35.264,
    sun: DAY_SUN, bg: BG_DAY, markers: true,
    callouts: [{ link: "lk_ab_west_in", id: "west" }, { link: "lk_ab_mid", id: "mid" }, { link: "lk_tajamar_south_in", id: "tajamar" }],
  },
  "compare-karp": {
    caseId: "costanera_nueva_tajamar", scenario: "karp", focus: [4, 4], view: 185, az: 315, el: 35.264,
    sun: DAY_SUN, bg: BG_DAY, markers: true,
    callouts: [{ link: "lk_ab_west_in", id: "west" }, { link: "lk_ab_mid", id: "mid" }, { link: "lk_tajamar_south_in", id: "tajamar" }],
  },
  "holanda-fixed": {
    caseId: "costanera_holanda_hospital", scenario: "fixed", focus: [38, -150], view: 215, az: 188, el: 35.264,
    sun: DAY_SUN, bg: BG_DAY, markers: true,
    callouts: [{ link: "lk_holanda_south_in", id: "access" }, { link: "lk_ab_holanda_in", id: "ab" }],
  },
  cierre: {
    caseId: "costanera_nueva_tajamar", scenario: "karp", focus: [10, 6], view: 170, az: 300, el: 35.264,
    sun: { az: 262, el: 9, color: "#FF9448", intensity: 7.5, hemi: 1.7, ambient: 0.7 }, markers: false, strips: false, callouts: [], clock: "sunset",
    bg: "radial-gradient(130% 100% at 70% 15%, #5a311a 0%, #1f1210 40%, #09090B 80%)", shift: [-0.12, 0],
  },
};

// ---------- utilidades de geometría ----------
interface Ctx { origin: { lon: number; lat: number }; buildings: BuildingFp[]; }
interface BuildingFp { pts: [number, number][]; h: number; tall: boolean; variant: BuildingFacadeVariant; cx: number; cy: number; name?: string }

function ribbon(pts: [number, number][], width: number, y: number, uvPerM = 0): BufferGeometry {
  const n = pts.length;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let d = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const nx = -tz, nz = tx;
    if (i > 0) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const hw = width / 2;
    // marco local (e,n) → three (x=e, z=-n)
    pos.push(pts[i][0] + nx * hw, y, -(pts[i][1] + nz * hw), pts[i][0] - nx * hw, y, -(pts[i][1] - nz * hw));
    uv.push(d * uvPerM, 0, d * uvPerM, 1);
    if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  // normales hacia +Y sin importar el sentido de bobinado
  const nrm = g.getAttribute("normal"); for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return g;
}

function pointInPoly(x: number, y: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function facadeTexture(kind: BuildingFacadeVariant): DataTexture {
  const img = createBuildingFacadeImage(kind);
  const t = new DataTexture(new Uint8Array(img.data.buffer.slice(0)), img.width, img.height, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

function stripeTexture(color: string, mode: "hatch" | "solid"): CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 128, 128);
  if (mode === "solid") { g.fillStyle = color; g.globalAlpha = 0.30; g.fillRect(0, 0, 128, 128); }
  else {
    g.fillStyle = color; g.globalAlpha = 0.10; g.fillRect(0, 0, 128, 128);
    g.globalAlpha = 0.55; g.lineWidth = 9; g.strokeStyle = color;
    for (let k = -128; k < 256; k += 64) { g.beginPath(); g.moveTo(k, 128); g.lineTo(k + 128, 0); g.stroke(); }
  }
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function radialDisc(r: number, color: string): Mesh {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.62, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  const tex = new CanvasTexture(c);
  const m = new Mesh(new PlaneGeometry(r * 2, r * 2), new MeshStandardMaterial({ color, roughness: 1, metalness: 0, alphaMap: tex, transparent: true }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true;
  return m;
}

function instanced(geo: BufferGeometry, mat: MeshStandardMaterial, items: Placed[], opts: { y?: number; scale?: (p: Placed) => number | [number, number, number]; tint?: (p: Placed) => Color; cast?: boolean } = {}): InstancedMesh {
  const mesh = new InstancedMesh(geo, mat, Math.max(1, items.length));
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), sc = new Vector3(1, 1, 1);
  items.forEach((p, i) => {
    q.setFromAxisAngle(up, p.heading);
    pos.set(p.e, opts.y ?? 0, -p.n);
    const s = opts.scale?.(p) ?? 1;
    if (typeof s === "number") sc.set(s, s, s); else sc.set(s[0], s[1], s[2]);
    m.compose(pos, q, sc); mesh.setMatrixAt(i, m);
    if (opts.tint) mesh.setColorAt(i, opts.tint(p));
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = opts.cast ?? true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}

// ---------- escena ----------
function heightOf(props: Record<string, unknown>, seed: number): { h: number; tall: boolean } {
  const h = Number.parseFloat(String(props.height ?? ""));
  const lv = Number.parseFloat(String(props["building:levels"] ?? ""));
  let v = Number.isFinite(h) ? h : Number.isFinite(lv) ? lv * 3.3 : 10 + (seed % 9);
  const tall = v > MAX_H_M; v = Math.min(v, MAX_H_M);
  return { h: Math.max(6, v), tall };
}

function loadBuildings(o: { lon: number; lat: number }, radius: number, focus: [number, number]): BuildingFp[] {
  const fc = JSON.parse(bldRaw) as { features: { geometry: { type: string; coordinates: number[][][] | number[][][][] } | null; properties: Record<string, unknown>; id?: string }[] };
  const out: BuildingFp[] = [];
  const variants: BuildingFacadeVariant[] = ["stone-a", "stone-b", "stone-c", "stone-a"];
  fc.features.forEach((f, idx) => {
    const g = f.geometry; if (!g) return;
    const polys = g.type === "Polygon" ? [g.coordinates as number[][][]] : g.type === "MultiPolygon" ? (g.coordinates as number[][][][]) : [];
    polys.forEach((poly) => {
      const ring = poly[0]; if (!ring || ring.length < 4) return;
      const pts = ring.map(([lon, lat]) => toLocal(o, lon, lat)) as [number, number][];
      const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      if (Math.hypot(cx - focus[0], cy - focus[1]) > radius) return;
      const seed = hashStr(String(f.properties.osm_id ?? idx));
      const { h, tall } = heightOf(f.properties, seed);
      out.push({ pts, h, tall, variant: variants[seed % variants.length], cx, cy, name: String(f.properties.name ?? "") });
    });
  });
  return out;
}

let renderer: WebGLRenderer | null = null;

async function renderShot(id: string, patch: Partial<ShotCfg> = {}): Promise<{ anchors: Record<string, unknown>; meta: Record<string, unknown> }> {
  const base = SHOTS[id]; if (!base) throw new Error(`toma desconocida: ${id}`);
  const cfg: ShotCfg = { ...base, ...patch };
  const caseData = (frames as Record<string, any>)[cfg.caseId];
  const o = { lon: caseData.center[0] as number, lat: caseData.center[1] as number };
  const sc = caseData.scenarios[cfg.scenario];
  const frame = sc.frame as { link_queues: Record<string, number>; external_queues: Record<string, number>; spillback_links: string[] };
  const spillAny = new Set<string>(frame.spillback_links);

  document.body.style.background = cfg.bg;
  const scene = new Scene();
  const R = 300;

  // suelo oscuro de marca
  const ground = radialDisc(R, "#222931"); ground.position.set(cfg.focus[0], -0.05, -cfg.focus[1]); scene.add(ground);

  // ----- calles de contexto (OSM) -----
  const ways = JSON.parse(waysRaw) as { features: { geometry: { type: string; coordinates: number[][] }; properties: Record<string, string> }[] };
  const ctxRoadPolys: { poly: Poly; w: number }[] = [];
  const wayGroup = new Group();
  const asphaltCtx = new MeshStandardMaterial({ color: "#2a3036", roughness: 0.95 });
  ways.features.forEach((f) => {
    if (f.geometry.type !== "LineString") return;
    const hw = f.properties.highway;
    const lanes = Number.parseInt(f.properties.lanes ?? "", 10);
    const w = Number.isFinite(lanes) ? Math.max(5, lanes * 3.2) : hw === "primary" ? 11 : hw === "secondary" ? 9.5 : hw === "tertiary" ? 7.5 : hw === "residential" ? 6 : 5.5;
    const pl = polyOf(f.geometry.coordinates as [number, number][], o);
    if (!pl.pts.some(([e, n]) => Math.hypot(e - cfg.focus[0], n - cfg.focus[1]) < R)) return;
    ctxRoadPolys.push({ poly: pl, w });
    const mesh = new Mesh(ribbon(pl.pts, w, 0.01), asphaltCtx); mesh.receiveShadow = true; wayGroup.add(mesh);
  });
  scene.add(wayGroup);

  // ----- tramos de la red (motor) -----
  const links = caseData.links as { id: string; name: string; length_m: number; lanes: number; capacity_veh: number; coordinates: [number, number][] }[];
  const netGroup = new Group();
  const asphaltNet = new MeshStandardMaterial({ color: "#3b434a", roughness: 0.9 });
  const lineMat = new MeshStandardMaterial({ color: "#d8d6cc", roughness: 0.8 });
  const polys = new Map<string, Poly>();
  for (const l of links) {
    const pl = polyOf(l.coordinates, o); polys.set(l.id, pl);
    const w = l.lanes * LANE_WIDTH_M + 1.2;
    const road = new Mesh(ribbon(pl.pts, w, 0.03), asphaltNet); road.receiveShadow = true; netGroup.add(road);
    // eje discontinuo
    const dashes = Math.floor(pl.len / 9);
    for (let k = 0; k < dashes; k++) {
      const p = pointOn(pl, k * 9 + 4.5, 0);
      const dash = new Mesh(new BoxGeometry(3.4, 0.02, 0.18), lineMat);
      dash.position.set(p.e, 0.045, -p.n); dash.rotation.y = p.heading; dash.receiveShadow = true; netGroup.add(dash);
    }
    // línea de detención
    const sp = pointOn(pl, Math.max(0, pl.len - 1.2), 0);
    const bar = new Mesh(new BoxGeometry(0.6, 0.03, l.lanes * LANE_WIDTH_M), lineMat);
    bar.position.set(sp.e, 0.05, -sp.n); bar.rotation.y = sp.heading; bar.receiveShadow = true; netGroup.add(bar);
    ctxRoadPolys.push({ poly: pl, w });
  }
  scene.add(netGroup);

  // ----- edificios (OSM extruidos) -----
  const blds = loadBuildings(o, R * 0.78, cfg.focus);
  const bGroup = new Group();
  const texCache = new Map<BuildingFacadeVariant, MeshStandardMaterial>();
  const roofMat = new MeshStandardMaterial({ color: new Color(ASTRA_PALETTE.stoneA).multiplyScalar(0.62), roughness: 0.92 });
  const sideMat = (v: BuildingFacadeVariant) => {
    let m = texCache.get(v);
    if (!m) { const t = facadeTexture(v); t.repeat.set(1 / 16, 1 / 16); m = new MeshStandardMaterial({ map: t, color: new Color("#b4bab4"), roughness: 0.9 }); texCache.set(v, m); }
    return m;
  };
  // corredor visible: los volúmenes a menos de 18 m de un tramo de la red se bajan a 12 m (composición, no medición)
  for (const b of blds) {
    const near = links.some((l) => polys.get(l.id)!.pts.some(([e, n]) => b.pts.some(([pe, pn]) => Math.hypot(pe - e, pn - n) < 18)) || b.pts.some((pt) => nearestDist(polys.get(l.id)!, pt[0], pt[1]) < 18));
    if (near) b.h = Math.min(b.h, 12);
  }
  for (const b of blds) {
    const shape = new Shape(b.pts.map(([e, n]) => new Vector2(e, n)));
    const geo = new ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2); // (e, n, h) → (x=e, y=h, z=-n)
    // reescala UV de las fachadas a metros (mapeo plano por pared): lado → (along, altura)
    const mesh = new Mesh(geo, [roofMat, sideMat(b.variant)]);
    mesh.castShadow = true; mesh.receiveShadow = true; bGroup.add(mesh);
  }
  scene.add(bGroup);

  // ----- autos: colas del motor + flujo libre -----
  const linkInputs: LinkInput[] = links.map((l) => {
    const q = frame.link_queues[l.id] ?? 0;
    return { id: l.id, coords: l.coordinates, q, cap: l.capacity_veh, lanes: l.lanes, spill: q >= l.capacity_veh || spillAny.has(l.id), instant: true };
  });
  const placement = placeQueues(linkInputs, o);
  const carMat = new MeshStandardMaterial({ map: createCarAtlasTexture(), vertexColors: true, roughness: 0.55, metalness: 0.15 });
  const tint = (p: Placed) => { const t = carTint(p.seed); return new Color(t[0], t[1], t[2]); };
  const inside = (e: number, n: number) => blds.some((b) => pointInPoly(e, n, b.pts));
  scene.add(instanced(carGeometry(), carMat, placement.cars, { tint }));

  // flujo libre: pocos autos separados, solo donde no hay fila
  const moving: Placed[] = [];
  for (const l of links) {
    const pl = polys.get(l.id)!; const ext = placement.extent.get(l.id) ?? 0;
    const free = pl.len - ext - 14; if (free < 20) continue;
    const count = Math.max(1, Math.floor(free / 55));
    for (let k = 0; k < count; k++) {
      const seed = hashStr(`${l.id}~${k}`);
      const d = 6 + (free - 6) * ((k + 0.35 + (seed % 100) / 400) / count);
      const lane = seed % l.lanes;
      const p = pointOn(pl, Math.min(d, free), (lane - (l.lanes - 1) / 2) * LANE_WIDTH_M);
      moving.push({ e: p.e, n: p.n, heading: p.heading, seed });
    }
  }
  scene.add(instanced(carGeometry(), carMat, moving, { tint }));

  // un bus de contexto en la avenida principal (flujo libre)
  const busMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const busPl = polys.get(cfg.caseId === "costanera_nueva_tajamar" ? "lk_ab_east_out" : "lk_ab_holanda_out");
  if (busPl) { const bp = pointOn(busPl, busPl.len * 0.55, LANE_WIDTH_M * 0.5); scene.add(instanced(busGeometry(), busMat, [{ e: bp.e, n: bp.n, heading: bp.heading, seed: 3 }], { tint: () => new Color("#F59E0B") })); }

  // ----- árboles y semáforos -----
  const trees: Placed[] = [];
  for (const { poly, w } of ctxRoadPolys.filter((r) => r.w < 11)) {
    for (let d = 14; d < poly.len; d += 22) {
      const side = (hashStr(`t${d}${poly.len}`) % 2) * 2 - 1;
      const p = pointOn(poly, d, side * (w / 2 + 3.2));
      if (Math.hypot(p.e - cfg.focus[0], p.n - cfg.focus[1]) > R * 0.7 || inside(p.e, p.n)) continue;
      if (ctxRoadPolys.some((r) => { const q = nearestDist(r.poly, p.e, p.n); return q < r.w / 2 + 1.5; })) continue;
      trees.push({ e: p.e, n: p.n, heading: 0, seed: hashStr(`${p.e.toFixed(1)}${p.n.toFixed(1)}`) });
      if (trees.length > 900) break;
    }
  }
  const treeMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  scene.add(instanced(treeGeometry(0), treeMat, trees.filter((t) => t.seed % 3 !== 0), { scale: (p) => 0.8 + (p.seed % 5) * 0.1 }));
  scene.add(instanced(treeGeometry(1), treeMat, trees.filter((t) => t.seed % 3 === 0), { scale: (p) => 0.8 + (p.seed % 5) * 0.1 }));

  const signals: Placed[] = [];
  for (const l of links) {
    const pl = polys.get(l.id)!; const end = pointOn(pl, pl.len, 0);
    const off = (l.lanes * LANE_WIDTH_M) / 2 + 2;
    const p = pointOn(pl, Math.max(0, pl.len - 3), off);
    // brazo (+Z del modelo) hacia el eje de la calzada: orientar el modelo a lo largo del sentido contrario al desplazamiento lateral
    const toE = end.e - p.e, toN = end.n - p.n;
    signals.push({ e: p.e, n: p.n, heading: Math.atan2(toE, -toN), seed: 1 });
  }
  // el modelo apunta su brazo a +Z (three); rotY = atan2(dx, dz) con dx=E, dz=-N
  const sigMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 });
  scene.add(instanced(signalGeometry(), sigMat, signals.filter((s) => !inside(s.e, s.n)).map((s) => s), {}));

  // ----- estado de cola: huella con patrón (forma) + banderas -----
  const stateOf = (l: (typeof links)[number]): Kind => {
    const q = frame.link_queues[l.id] ?? 0;
    if (spillAny.has(l.id)) return "spill";
    return q >= l.capacity_veh ? "full" : "ok";
  };
  const stripOk = stripeTexture(TURQUOISE, "solid"), stripBad = stripeTexture(SPILL, "hatch");
  const anchors: Record<string, unknown> = {};
  const flagGroup = new Group(); scene.add(flagGroup);
  const flagTargets: { id: string; pos: Vector3; kind: Kind; link: string; q: number; cap: number; ext: number }[] = [];
  for (const l of links) {
    const q = frame.link_queues[l.id] ?? 0; if (q <= 0 || cfg.strips === false) continue;
    const pl = polys.get(l.id)!; const kind = stateOf(l);
    const ext = placement.extent.get(l.id) ?? 0; if (ext <= 0) continue;
    const a = Math.max(0, pl.len - ext), steps = Math.max(2, Math.ceil((pl.len - a) / 4));
    const pts: [number, number][] = []; for (let i = 0; i <= steps; i++) { const p = pointOn(pl, a + ((pl.len - a) * i) / steps, 0); pts.push([p.e, p.n]); }
    const width = l.lanes * LANE_WIDTH_M + 0.6;
    const g = ribbon(pts, width, 0.07, 1 / 6);
    const mat = new MeshBasicMaterial({ map: kind === "ok" ? stripOk : stripBad, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const strip = new Mesh(g, mat); strip.renderOrder = 2; flagGroup.add(strip);
    // bordes continuos del largo de la fila (legibles también en miniatura)
    const edgeMat = new MeshBasicMaterial({ color: kind === "ok" ? TURQUOISE : SPILL });
    for (const side of [-1, 1]) {
      const edge: [number, number][] = pts.map((_, i) => { const p = pointOn(pl, a + ((pl.len - a) * i) / steps, side * (width / 2 + 0.5)); return [p.e, p.n]; });
      const em = new Mesh(ribbon(edge, 0.9, 0.09), edgeMat); em.renderOrder = 3; flagGroup.add(em);
    }
    const co = cfg.callouts.find((c) => c.link === l.id);
    if (co) {
      const tail = pointOn(pl, a, 0);
      flagTargets.push({ id: co.id, pos: new Vector3(tail.e, 0, -tail.n), kind, link: l.id, q, cap: l.capacity_veh, ext: frame.external_queues[l.id] ?? 0 });
    }
  }
  // banderas: círculo (dentro de capacidad), cuadrado rojo (lleno), triángulo rojo (traslado)
  if (cfg.markers) {
    for (const t of flagTargets) {
      const color = t.kind === "ok" ? TURQUOISE : SPILL;
      const pole = new Mesh(new CylinderGeometry(0.4, 0.4, 24, 8), new MeshStandardMaterial({ color: "#F7F4EF", roughness: 0.6 }));
      pole.position.set(t.pos.x, 12, t.pos.z); pole.castShadow = true; flagGroup.add(pole);
      const matF = new MeshStandardMaterial({ color, roughness: 0.45, emissive: color, emissiveIntensity: 0.28 });
      let head: Mesh;
      if (t.kind === "ok") head = new Mesh(new TorusGeometry(4, 1.1, 8, 28), matF);
      else if (t.kind === "full") head = new Mesh(new BoxGeometry(7.5, 7.5, 7.5), matF);
      else head = new Mesh(new ConeGeometry(5.4, 9, 3), matF);
      head.position.set(t.pos.x, 27, t.pos.z); head.castShadow = true; flagGroup.add(head);
      // la bandera mira siempre a la cámara: rotación Y fija a su acimut
      head.rotation.y = (cfg.az * Math.PI) / 180;
    }
  }

  // cola externa: pilar Astra púrpura al inicio del tramo si cae dentro de la vista
  const extPillars: Placed[] = []; const extScale = new Map<number, number>();
  for (const l of links) {
    const ext = frame.external_queues[l.id] ?? 0; if (ext <= 0) continue;
    const pl = polys.get(l.id)!; const p = pointOn(pl, 0, 0);
    const back = { e: p.e - Math.cos(p.heading) * 8, n: p.n - Math.sin(p.heading) * 8 };
    extPillars.push({ e: back.e, n: back.n, heading: p.heading, seed: ext });
    extScale.set(ext, Math.min(60, 3 + ext * 0.2));
    anchors[`ext_${l.id}`] = { ext, e: back.e, n: back.n };
  }
  if (extPillars.length) scene.add(instanced(externalQueueGeometry(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), extPillars, { scale: (p) => [3, extScale.get(p.seed) ?? 6, 6], tint: () => new Color(EXTERNAL) }));

  // ----- luz y cámara -----
  const sunDir = new Vector3(Math.sin((cfg.sun.az * Math.PI) / 180) * Math.cos((cfg.sun.el * Math.PI) / 180), Math.sin((cfg.sun.el * Math.PI) / 180), -Math.cos((cfg.sun.az * Math.PI) / 180) * Math.cos((cfg.sun.el * Math.PI) / 180));
  const sun = new DirectionalLight(cfg.sun.color, cfg.sun.intensity);
  const fpos = new Vector3(cfg.focus[0], 0, -cfg.focus[1]);
  sun.position.copy(fpos).addScaledVector(sunDir, 500); sun.target.position.copy(fpos);
  sun.castShadow = true; sun.shadow.mapSize.set(8192, 8192);
  const sh = sun.shadow.camera; sh.left = -260; sh.right = 260; sh.top = 260; sh.bottom = -260; sh.near = 50; sh.far = 1100;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; sun.shadow.radius = 2.2;
  scene.add(sun, sun.target);
  scene.add(new HemisphereLight(cfg.clock === "sunset" ? "#8fa6c9" : "#a9bfd6", "#232a31", cfg.sun.hemi));
  scene.add(new AmbientLight("#ffffff", cfg.sun.ambient ?? 0.18));

  const aspect = W / H, halfH = cfg.view / 2;
  const cam = new OrthographicCamera(-halfH * aspect, halfH * aspect, halfH, -halfH, 1, 3000);
  const az = (cfg.az * Math.PI) / 180, el = (cfg.el * Math.PI) / 180;
  const dir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const target = fpos.clone();
  cam.position.copy(target).addScaledVector(dir, 900); cam.lookAt(target);
  if (cfg.shift) { cam.translateX(-cfg.shift[0] * halfH * 2 * aspect); cam.translateY(-cfg.shift[1] * halfH * 2); }
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();

  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
    renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.domElement.style.cssText = `width:${W}px;height:${H}px`;
    document.body.appendChild(renderer.domElement);
  }
  renderer.toneMappingExposure = cfg.clock === "sunset" ? 1.15 : 0.92;
  renderer.setClearColor(0x000000, 0);
  renderer.render(scene, cam);

  // anclas de pantalla (0..1, origen arriba-izquierda) de cada callout
  const project = (v: Vector3) => { const p = v.clone().project(cam); return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 }; };
  for (const t of flagTargets) {
    const head = project(new Vector3(t.pos.x, 27, t.pos.z)), foot = project(t.pos);
    anchors[t.id] = { ...head, foot, kind: t.kind, link: t.link, q: t.q, cap: t.cap, ext: t.ext };
  }
  document.body.dataset.ready = id;
  return { anchors, meta: { id, scenario: cfg.scenario, caseId: cfg.caseId, instant_s: caseData.instant_s, buildings: blds.length, cars: placement.cars.length, moving: moving.length, hidden: placement.hidden, tallClamped: blds.filter((b) => b.tall).length } };
}

function nearestDist(pl: Poly, e: number, n: number): number {
  let best = Infinity;
  for (let i = 1; i < pl.pts.length; i++) {
    const [ae, an] = pl.pts[i - 1], [be, bn] = pl.pts[i];
    const de = be - ae, dn = bn - an, l2 = de * de + dn * dn || 1;
    const f = Math.min(1, Math.max(0, ((e - ae) * de + (n - an) * dn) / l2));
    best = Math.min(best, Math.hypot(ae + de * f - e, an + dn * f - n));
  }
  return best;
}

(window as unknown as { renderShot: typeof renderShot; SHOT_IDS: string[]; CAR_PITCH_M: number }).renderShot = renderShot;
(window as unknown as { SHOT_IDS: string[] }).SHOT_IDS = Object.keys(SHOTS);
void CAR_PITCH_M;
