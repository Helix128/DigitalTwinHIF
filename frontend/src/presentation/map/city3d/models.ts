/**
 * Modelos low-poly procedurales de la ciudad 2.5D (autoría: Opus 5.5, coordinador del encargo REMUS).
 *
 * Convenciones (todas las geometrías):
 * - Unidades en metros. Eje Y hacia arriba, suelo en y = 0. Eje +X = sentido de avance (vehículos).
 *   La capa MapLibre convierte Y-arriba → Z-arriba y metros → unidades Mercator.
 * - Geometría no indexada con atributo `color` por vértice (sRGB lineal aproximado en [0,1]).
 *   Un único material con `vertexColors: true` sirve para todos los modelos; `InstancedMesh.setColorAt`
 *   multiplica el color de vértice, así que las piezas "tintables" (carrocería) van en blanco y las
 *   fijas (vidrios, ruedas, luces) llevan su propio tono, que la instancia también multiplica: por eso
 *   se usan tonos oscuros/neutros para lo fijo y el tinte por instancia debe ser claro.
 * - Presupuesto: ≤ 200 triángulos por modelo para instanciar miles sin coste perceptible.
 * - Sin semántica de estado: las luces del semáforo son neutras porque la timeline del modelo no
 *   informa fases. Nunca colorear la cabeza del semáforo como si se conociera la fase.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  OctahedronGeometry,
  PlaneGeometry,
  Shape,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CAR_ATLAS_REGIONS, type UvRect } from "./textures";

type RGB = readonly [number, number, number];

/** Paleta interna de modelos (no es UI; no sustituye tokens de marca ni de tráfico). */
export const MODEL_PALETTE = {
  tint: [1, 1, 1] as RGB, // pieza tintable por instancia
  glass: [0.16, 0.2, 0.26] as RGB,
  tyre: [0.07, 0.07, 0.08] as RGB,
  lampFront: [0.95, 0.92, 0.8] as RGB,
  lampRear: [0.55, 0.12, 0.12] as RGB,
  metal: [0.42, 0.45, 0.5] as RGB,
  darkMetal: [0.16, 0.17, 0.19] as RGB,
  lensOff: [0.24, 0.26, 0.28] as RGB,
  trunk: [0.36, 0.26, 0.18] as RGB,
  leaf: [0.451, 0.58, 0.518] as RGB,
  leafDark: [0.384, 0.533, 0.482] as RGB,
  roof: [0.78, 0.8, 0.82] as RGB,
} as const;

function paint(g: BufferGeometry, c: RGB, preserveUv = false): BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.getAttribute("position").count;
  if (!preserveUv) geo.deleteAttribute("uv");
  else if (!geo.getAttribute("uv")) geo.setAttribute("uv", new Float32BufferAttribute(new Float32Array(n * 2), 2));
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  geo.setAttribute("color", new BufferAttribute(col, 3));
  return geo;
}

function remapUv(g: BufferGeometry, rect: UvRect): BufferGeometry {
  const uv = g.getAttribute("uv");
  if (!uv) return g;
  const du = rect.u1 - rect.u0, dv = rect.v1 - rect.v0;
  for (let i = 0; i < uv.count; i++) {
    const u = Math.max(0, Math.min(1, uv.getX(i)));
    const v = Math.max(0, Math.min(1, uv.getY(i)));
    uv.setXY(i, rect.u0 + u * du, rect.v0 + v * dv);
  }
  uv.needsUpdate = true;
  return g;
}

/** Caja con centro (x,y,z) y tamaño (largo X, alto Y, ancho Z). */
function box(lx: number, ly: number, lz: number, x: number, y: number, z: number, c: RGB, uvRect?: UvRect): BufferGeometry {
  const g = new BoxGeometry(lx, ly, lz);
  g.translate(x, y, z);
  const painted = paint(g, c, Boolean(uvRect));
  return uvRect ? remapUv(painted, uvRect) : painted;
}

/** Tira de foco sin caras ocultas (trasera contra parachoques e inferior): 4 caras = 8 tris. */
function lampStrip(lx: number, ly: number, lz: number, x: number, y: number, z: number, front: boolean, c: RGB, uvRect: UvRect): BufferGeometry {
  const boxSrc = new BoxGeometry(lx, ly, lz);
  const src = boxSrc.index ? boxSrc.toNonIndexed() : boxSrc;
  const pos = src.getAttribute("position");
  const norm = src.getAttribute("normal");
  const uv = src.getAttribute("uv");
  const pOut: number[] = [], nOut: number[] = [], uOut: number[] = [];
  const inward = front ? -1 : 1;
  for (let i = 0; i < pos.count; i += 3) {
    const nx = norm.getX(i), ny = norm.getY(i);
    if (nx * inward > 0.5 || ny < -0.5) continue;
    for (let k = 0; k < 3; k++) {
      const idx = i + k;
      pOut.push(pos.getX(idx) + x, pos.getY(idx) + y, pos.getZ(idx) + z);
      nOut.push(norm.getX(idx), norm.getY(idx), norm.getZ(idx));
      uOut.push(uv.getX(idx), uv.getY(idx));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pOut, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nOut, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uOut, 2));
  return remapUv(paint(g, c, true), uvRect);
}

function carCabin(depth: number, x: number, y: number, c: RGB, uvRect: UvRect): BufferGeometry {
  const cabinShape = new Shape();
  cabinShape.moveTo(-1.35, 0);
  cabinShape.lineTo(-0.86, 0.56);
  cabinShape.lineTo(0.58, 0.56);
  cabinShape.lineTo(1.37, 0);
  cabinShape.closePath();
  const raw = new ExtrudeGeometry(cabinShape, { depth, bevelEnabled: false, curveSegments: 1 });
  const g = raw.index ? raw.toNonIndexed() : raw;
  const pos = g.getAttribute("position");
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    // Gradiente vertical [0..1] desde zócalo hasta techo y U a lo largo del perfil X.
    uvs[i * 2] = (pos.getX(i) + 1.35) / 2.72;
    uvs[i * 2 + 1] = pos.getY(i) / 0.56;
  }
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  g.translate(x, y, -depth / 2);
  return remapUv(paint(g, c, true), uvRect);
}

function wheel(x: number, z: number, r: number, w: number, radialSegments = 8, uvRect?: UvRect, c: RGB = MODEL_PALETTE.tyre): BufferGeometry {
  const g = new CylinderGeometry(r, r, w, radialSegments, 1);
  g.rotateX(Math.PI / 2);
  g.translate(x, r, z);
  const painted = paint(g, c, Boolean(uvRect));
  return uvRect ? remapUv(painted, uvRect) : painted;
}

function hubcap(x: number, y: number, z: number, r: number, facePositiveZ: boolean): BufferGeometry {
  const g = new CircleGeometry(r, 6);
  if (!facePositiveZ) g.rotateY(Math.PI);
  g.translate(x, y, z);
  return remapUv(paint(g, [0.92, 0.94, 0.96], true), CAR_ATLAS_REGIONS.hubcap);
}

function merge(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error(`No se pudo fusionar el modelo ${name}`);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.name = name;
  return g;
}

/** Turismo Astra low-poly texturizado, ~4,32 × 1,80 × 1,39 m, suelo en y=0, ≤200 tris. */
export function carGeometry(): BufferGeometry {
  const P = MODEL_PALETTE;
  const R = CAR_ATLAS_REGIONS;
  const r = 0.31;
  const parts: BufferGeometry[] = [
    box(4.26, 0.56, 1.76, 0, 0.48, 0, P.tint, R.paint), // carrocería baja
    carCabin(1.48, -0.1, 0.75, [0.82, 0.88, 0.92], R.glass), // invernadero trapezoidal
    box(1.48, 0.085, 1.52, -0.24, 1.345, 0, P.tint, R.paint), // tapa de techo independiente
  ];
  for (const dx of [-1.32, 1.32]) {
    for (const dz of [-0.78, 0.78]) {
      parts.push(wheel(dx, dz, r, 0.22, 6, R.tire, [0.78, 0.78, 0.8]));
      parts.push(hubcap(dx, r, dz + Math.sign(dz) * 0.115, 0.18, dz > 0));
    }
  }
  for (const dz of [-0.58, 0.58]) {
    parts.push(lampStrip(0.03, 0.13, 0.36, 2.145, 0.52, dz, true, P.lampFront, R.headlight));
    parts.push(lampStrip(0.03, 0.13, 0.36, -2.145, 0.52, dz, false, [0.95, 0.35, 0.35], R.taillight));
  }
  return merge(parts, "car");
}

/** Proxy LoD de turismo (24 tris): chasis tintable + cabina oscura, suelo en y=0. */
export function carLodGeometry(): BufferGeometry {
  const P = MODEL_PALETTE;
  return merge([
    box(4.26, 0.56, 1.76, 0, 0.28, 0, P.tint),
    box(2.1, 0.58, 1.48, -0.15, 0.85, 0, P.glass),
  ], "car-lod");
}

/** Quad de sombra de contacto bajo cada vehículo (2 tris, UV [0,1]x[0,1], y=0.04, 5,0 × 2,35 m). */
export function blobShadowGeometry(): BufferGeometry {
  const g = new PlaneGeometry(5.0, 2.35);
  g.rotateX(-Math.PI / 2);
  const geo = g.index ? g.toNonIndexed() : g;
  geo.translate(0, 0.04, 0);
  geo.computeBoundingBox();
  geo.name = "car-blob-shadow";
  return geo;
}

/** Dos quads traseros para brillo de freno en cola (4 tris, no indexada, color [1,1,1]). */
export function brakeGlowGeometry(): BufferGeometry {
  const parts = [-0.58, 0.58].map((z) => {
    const g = new PlaneGeometry(0.38, 0.15);
    g.rotateY(-Math.PI / 2);
    g.translate(-2.175, 0.52, z);
    return paint(g, MODEL_PALETTE.tint);
  });
  return merge(parts, "brake-glow");
}

/** Lente emisiva de semáforo centrada en (0.195, 0, 3.0) para instanciar a altura de fase. */
export function signalLampGeometry(): BufferGeometry {
  return merge([box(0.03, 0.21, 0.21, 0.195, 0, 3.0, MODEL_PALETTE.tint)], "signal-lamp");
}

/** Bus urbano rígido, 12 × 2,55 × 3,1 m. Carrocería tintable, banda de ventanas continua. */
export function busGeometry(): BufferGeometry {
  const P = MODEL_PALETTE, L = 12, W = 2.55, r = 0.5;
  return merge([
    box(L, 2.3, W, 0, r + 1.3, 0, P.tint),
    box(L * 0.94, 0.95, W + 0.02, -0.2, r + 1.75, 0, P.glass),
    box(0.04, 1.3, W * 0.86, L / 2 + 0.01, r + 1.6, 0, P.glass), // parabrisas
    box(L * 0.5, 0.25, W * 0.7, -0.5, r + 2.6, 0, P.roof), // equipo de techo
    wheel(4.2, W / 2 - 0.2, r, 0.35), wheel(4.2, -W / 2 + 0.2, r, 0.35),
    wheel(-3.6, W / 2 - 0.2, r, 0.35), wheel(-3.6, -W / 2 + 0.2, r, 0.35),
  ], "bus");
}

/** Proxy LoD de bus (12 tris, tintable, suelo en y=0). */
export function busLodGeometry(): BufferGeometry {
  return merge([box(12.0, 2.6, 2.55, 0, 1.3, 0, MODEL_PALETTE.tint)], "bus-lod");
}

/**
 * Semáforo vehicular de báculo: poste 4,8 m + brazo hacia la calzada (+Z) y cabeza de 3 lentes NEUTRAS.
 * Instanciar con rotación para que el brazo apunte a la vía. Sin color de fase (no modelada).
 */
export function signalGeometry(): BufferGeometry {
  const P = MODEL_PALETTE;
  const pole = paint(new CylinderGeometry(0.09, 0.11, 4.8, 6).translate(0, 2.4, 0), P.darkMetal);
  const arm = box(0.1, 0.1, 3.2, 0, 4.6, 1.6, P.darkMetal);
  const head = box(0.32, 1.0, 0.36, 0, 4.0, 3.0, P.darkMetal);
  const lenses = [0.3, 0, -0.3].map((dy) => box(0.03, 0.2, 0.2, 0.175, 4.0 + dy, 3.0, P.lensOff));
  const base = box(0.4, 0.12, 0.4, 0, 0.06, 0, P.metal);
  return merge([pole, arm, head, ...lenses, base], "signal");
}

/** Proxy LoD de semáforo (12 tris, poste esbelto oscuro, suelo en y=0). */
export function signalLodGeometry(): BufferGeometry {
  return merge([box(0.22, 4.8, 0.22, 0, 2.4, 0, MODEL_PALETTE.darkMetal)], "signal-lod");
}

/** Árbol de alineación: tronco + copa icosaédrica facetada. Copa tintable vía color de hoja ya aplicado. */
export function treeGeometry(variant: 0 | 1 = 0): BufferGeometry {
  const P = MODEL_PALETTE;
  const trunk = paint(new CylinderGeometry(0.14, 0.2, 2.2, 5).translate(0, 1.1, 0), P.trunk);
  const crown = variant === 0
    ? paint(new IcosahedronGeometry(2.0, 0).scale(1, 1.15, 1).translate(0, 3.9, 0), P.leaf)
    : paint(new ConeGeometry(1.7, 4.4, 7).translate(0, 4.1, 0), P.leafDark);
  return merge([trunk, crown], `tree-${variant}`);
}

/** Proxy LoD de árbol (≤20 tris): copa octaédrica salvia + tronco bajo polígono, y=0. */
export function treeLodGeometry(): BufferGeometry {
  const P = MODEL_PALETTE;
  const trunk = paint(new CylinderGeometry(0.14, 0.2, 2.2, 4, 1, true).translate(0, 1.1, 0), P.trunk);
  const crown = paint(new OctahedronGeometry(2.0, 0).scale(1, 1.15, 1).translate(0, 3.9, 0), P.leaf);
  return merge([trunk, crown], "tree-lod");
}

/** Refugio de paradero (p.ej. PC207): techo, panel trasero y dos postes. +Z = cara a la calzada. */
export function shelterGeometry(): BufferGeometry {
  const P = MODEL_PALETTE;
  return merge([
    box(3.6, 0.1, 1.6, 0, 2.5, 0, P.roof),
    box(3.4, 1.9, 0.06, 0, 1.4, -0.7, P.glass),
    box(0.1, 2.5, 0.1, 1.7, 1.25, -0.7, P.darkMetal),
    box(0.1, 2.5, 0.1, -1.7, 1.25, -0.7, P.darkMetal),
    box(2.6, 0.08, 0.4, 0, 0.5, -0.45, P.metal), // banca
  ], "shelter");
}

/** Proxy LoD de paradero (12 tris, bloque de techo, suelo en y=0). */
export function shelterLodGeometry(): BufferGeometry {
  return merge([box(3.6, 2.5, 1.6, 0, 1.25, 0, MODEL_PALETTE.roof)], "shelter-lod");
}

/**
 * Marcador de cola exterior (vehículos esperando fuera de la red modelada): pilar con chevrones,
 * altura proporcional fijada por la capa vía escala Y. Tintable.
 */
export function externalQueueGeometry(): BufferGeometry {
  const P = MODEL_PALETTE;
  return merge([
    box(1.2, 1, 1.2, 0, 0.5, 0, P.tint),
    box(1.3, 0.08, 1.3, 0, 1.0, 0, P.darkMetal),
  ], "external-queue");
}

/** Proxy LoD de cola exterior (12 tris, pilar tintable, suelo en y=0). */
export function externalQueueLodGeometry(): BufferGeometry {
  return merge([box(1.2, 1.0, 1.2, 0, 0.5, 0, MODEL_PALETTE.tint)], "external-queue-lod");
}

// Dimensiones en un módulo sin three: la colocación pura (y el bundle inicial) no deben arrastrar la librería 3D.
export { MODEL_DIMENSIONS } from "./dimensions";

/** Triángulos de una geometría no indexada (para presupuesto/pruebas). */
export const triangleCount = (g: BufferGeometry) => g.getAttribute("position").count / 3;
