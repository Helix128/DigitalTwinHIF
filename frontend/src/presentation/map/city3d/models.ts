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
import { BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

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
  leaf: [0.3, 0.52, 0.32] as RGB,
  leafDark: [0.22, 0.42, 0.27] as RGB,
  roof: [0.78, 0.8, 0.82] as RGB,
} as const;

function paint(g: BufferGeometry, c: RGB): BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute("uv");
  const n = geo.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  geo.setAttribute("color", new BufferAttribute(col, 3));
  return geo;
}

/** Caja con centro (x,y,z) y tamaño (largo X, alto Y, ancho Z). */
function box(lx: number, ly: number, lz: number, x: number, y: number, z: number, c: RGB): BufferGeometry {
  const g = new BoxGeometry(lx, ly, lz);
  g.translate(x, y, z);
  return paint(g, c);
}

/** Prisma trapezoidal (cabina con parabrisas inclinados): base lx0, techo lx1, centrado en x. */
function cabin(lx0: number, lx1: number, ly: number, lz: number, x: number, y: number, c: RGB): BufferGeometry {
  const g = new BoxGeometry(1, ly, lz);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const top = p.getY(i) > 0;
    p.setX(i, Math.sign(p.getX(i)) * (top ? lx1 : lx0) * 0.5);
  }
  g.translate(x, y, 0);
  g.computeVertexNormals();
  return paint(g, c);
}

function wheel(x: number, z: number, r: number, w: number): BufferGeometry {
  const g = new CylinderGeometry(r, r, w, 8, 1);
  g.rotateX(Math.PI / 2);
  g.translate(x, r, z);
  return paint(g, MODEL_PALETTE.tyre);
}

function merge(parts: BufferGeometry[], name: string): BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error(`No se pudo fusionar el modelo ${name}`);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.name = name;
  return g;
}

/** Turismo compacto, 4,3 × 1,8 × 1,45 m. Carrocería tintable. */
export function carGeometry(): BufferGeometry {
  const P = MODEL_PALETTE, L = 4.3, W = 1.8, r = 0.32;
  return merge([
    box(L, 0.62, W, 0, r + 0.28, 0, P.tint), // carrocería baja
    cabin(2.5, 1.7, 0.5, W * 0.92, -0.2, r + 0.84, P.tint), // cabina
    cabin(2.52, 1.72, 0.36, W * 0.94, -0.2, r + 0.86, P.glass), // franja de vidrios (envuelve la cabina)
    box(0.05, 0.14, W * 0.7, L / 2 + 0.01, r + 0.42, 0, P.lampFront),
    box(0.05, 0.14, W * 0.7, -L / 2 - 0.01, r + 0.42, 0, P.lampRear),
    wheel(1.35, W / 2 - 0.12, r, 0.24), wheel(1.35, -W / 2 + 0.12, r, 0.24),
    wheel(-1.35, W / 2 - 0.12, r, 0.24), wheel(-1.35, -W / 2 + 0.12, r, 0.24),
  ], "car");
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

/** Árbol de alineación: tronco + copa icosaédrica facetada. Copa tintable vía color de hoja ya aplicado. */
export function treeGeometry(variant: 0 | 1 = 0): BufferGeometry {
  const P = MODEL_PALETTE;
  const trunk = paint(new CylinderGeometry(0.14, 0.2, 2.2, 5).translate(0, 1.1, 0), P.trunk);
  const crown = variant === 0
    ? paint(new IcosahedronGeometry(2.0, 0).scale(1, 1.15, 1).translate(0, 3.9, 0), P.leaf)
    : paint(new ConeGeometry(1.7, 4.4, 7).translate(0, 4.1, 0), P.leafDark);
  return merge([trunk, crown], `tree-${variant}`);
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

export const MODEL_DIMENSIONS = {
  car: { length: 4.3, width: 1.8, gap: 2.4 }, // gap = separación en cola (m)
  bus: { length: 12, width: 2.55, gap: 3 },
} as const;

/** Triángulos de una geometría no indexada (para presupuesto/pruebas). */
export const triangleCount = (g: BufferGeometry) => g.getAttribute("position").count / 3;
