import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from "three";
import { ASTRA_PALETTE, MAP } from "../palette";

export interface UvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

const ATLAS_SIZE = 128;
const FACADE_SIZE = 128;
const SHADOW_SIZE = 128;

const cellRect = (px0: number, py0: number, px1: number, py1: number, pad = 2): UvRect => ({
  u0: (px0 + pad) / ATLAS_SIZE,
  v0: (py0 + pad) / ATLAS_SIZE,
  u1: (px1 - pad) / ATLAS_SIZE,
  v1: (py1 - pad) / ATLAS_SIZE,
});

/** Regiones UV del atlas vehicular (128x128 con margen de seguridad para mipmaps). */
export const CAR_ATLAS_REGIONS = {
  paint: cellRect(0, 0, 64, 64),
  glass: cellRect(64, 0, 128, 64),
  tire: cellRect(0, 64, 32, 96),
  hubcap: cellRect(32, 64, 64, 96),
  headlight: cellRect(0, 96, 32, 128),
  taillight: cellRect(32, 96, 64, 128),
} as const;

const clampByte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Hash determinista entero [0, 1] sin estado compartido (seguro en SSR/Node/Vitest). */
function hash2d(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const clean = hex.replace("#", "");
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
}

function setPx(buf: Uint8Array | Uint8ClampedArray, w: number, x: number, y: number, r: number, g: number, b: number, a = 255): void {
  const i = (y * w + x) * 4;
  buf[i] = clampByte(r);
  buf[i + 1] = clampByte(g);
  buf[i + 2] = clampByte(b);
  buf[i + 3] = clampByte(a);
}

/**
 * Atlas vehicular determinista 128x128: pintura metálica con grano clearcoat,
 * vidrio oscuro reflectante con gradiente, banda de rodadura, llanta aleación, foco delantero y trasero.
 */
export function createCarAtlasTexture(): DataTexture {
  const data = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);

  for (let y = 0; y < ATLAS_SIZE; y++) {
    for (let x = 0; x < ATLAS_SIZE; x++) {
      if (x < 64 && y < 64) {
        // Pintura metálica neutra clara (preserva CAR_TINTS * bakeShade) + micro-grano clearcoat.
        const v = y / 63;
        const grain = (hash2d(x, y, 11) - 0.5) * 14;
        const clearcoat = lerp(236, 255, smoothstep(0.08, 0.92, v));
        const sheen = Math.exp(-Math.pow((v - 0.72) / 0.18, 2)) * 8;
        const val = clearcoat + grain + sheen;
        setPx(data, ATLAS_SIZE, x, y, val, val + 1, val + 3);
      } else if (x >= 64 && y < 64) {
        // Vidrio automotriz oscuro con gradiente de cielo y reflejo diagonal.
        const u = (x - 64) / 63;
        const v = y / 63;
        const edge = u < 0.06 || u > 0.94 || v < 0.08 || v > 0.92;
        const sky = smoothstep(0.12, 0.9, v);
        const streak = Math.exp(-Math.pow((u * 0.7 + v * 0.7 - 0.78) / 0.08, 2)) * 0.32;
        const r = lerp(32, 98, sky) + streak * 110;
        const g = lerp(46, 128, sky) + streak * 125;
        const b = lerp(54, 144, sky) + streak * 130;
        if (edge) setPx(data, ATLAS_SIZE, x, y, r * 0.68, g * 0.68, b * 0.7);
        else setPx(data, ATLAS_SIZE, x, y, r, g, b);
      } else if (x < 32 && y >= 64 && y < 96) {
        // Neumático con canales longitudinales y calugas transversales.
        const lx = x;
        const ly = y - 64;
        const groove = lx === 8 || lx === 9 || lx === 22 || lx === 23;
        const sipe = ((ly + (lx < 16 ? lx : 31 - lx)) % 6) < 2;
        const shoulder = lx < 4 || lx > 27;
        const base = groove ? 18 : sipe ? 24 : shoulder ? 46 : 36;
        const noise = (hash2d(x, y, 29) - 0.5) * 5;
        setPx(data, ATLAS_SIZE, x, y, base + noise, base + 2 + noise, base + 4 + noise);
      } else if (x >= 32 && x < 64 && y >= 64 && y < 96) {
        // Llanta de aleación de 6 rayos.
        const nx = ((x - 32 + 0.5) / 32) * 2 - 1;
        const ny = ((y - 64 + 0.5) / 32) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const theta = Math.atan2(ny, nx);
        const spoke = Math.abs(Math.cos(theta * 3));
        if (r > 0.9) {
          setPx(data, ATLAS_SIZE, x, y, 52, 58, 62);
        } else if (r > 0.74) {
          setPx(data, ATLAS_SIZE, x, y, 206, 214, 216);
        } else if (r < 0.22) {
          setPx(data, ATLAS_SIZE, x, y, 232, 238, 240);
        } else {
          const alloy = spoke > 0.52 ? lerp(188, 226, (spoke - 0.52) / 0.48) : 74;
          setPx(data, ATLAS_SIZE, x, y, alloy, alloy + 3, alloy + 5);
        }
      } else if (x < 32 && y >= 96) {
        // Foco delantero marfil cálido con proyector brillante.
        const nx = ((x + 0.5) / 32) * 2 - 1;
        const ny = ((y - 96 + 0.5) / 32) * 2 - 1;
        const edge = Math.max(Math.abs(nx), Math.abs(ny)) > 0.82;
        const core = Math.exp(-(nx * nx * 2.2 + ny * ny * 2.2));
        if (edge) setPx(data, ATLAS_SIZE, x, y, 162, 160, 148);
        else setPx(data, ATLAS_SIZE, x, y, lerp(236, 255, core), lerp(228, 250, core), lerp(196, 232, core));
      } else if (x >= 32 && x < 64 && y >= 96) {
        // Foco trasero rubí con núcleo LED.
        const nx = ((x - 32 + 0.5) / 32) * 2 - 1;
        const ny = ((y - 96 + 0.5) / 32) * 2 - 1;
        const edge = Math.max(Math.abs(nx), Math.abs(ny)) > 0.82;
        const core = Math.exp(-(nx * nx * 1.8 + ny * ny * 3.0));
        if (edge) setPx(data, ATLAS_SIZE, x, y, 118, 26, 28);
        else setPx(data, ATLAS_SIZE, x, y, lerp(205, 255, core), lerp(36, 92, core), lerp(38, 76, core));
      } else {
        setPx(data, ATLAS_SIZE, x, y, 36, 40, 44);
      }
    }
  }

  const tex = new DataTexture(data, ATLAS_SIZE, ATLAS_SIZE, RGBAFormat, UnsignedByteType);
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export type FacadeImageData = ImageData | { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray };
export type BuildingFacadeVariant = "tagged" | "assumed" | "stone-a" | "stone-b" | "stone-c";

const FACADE_BASE_HEX: Record<BuildingFacadeVariant, string> = {
  tagged: MAP.buildingTagged,
  assumed: MAP.buildingAssumed,
  "stone-a": ASTRA_PALETTE.stoneA,
  "stone-b": ASTRA_PALETTE.stoneB,
  "stone-c": ASTRA_PALETTE.stoneC,
};

const FACADE_GRAIN_SEED: Record<BuildingFacadeVariant, number> = {
  tagged: 43,
  assumed: 43,
  "stone-a": 59,
  "stone-b": 73,
  "stone-c": 97,
};

/**
 * Textura arquitectónica tileable 128x128 (4x4 módulos de 32px) para MapLibre `fill-extrusion-pattern`.
 * Pilastras de albañilería/piedra mineral Astra o `MAP.buildingTagged` / `MAP.buildingAssumed`,
 * vanos acristalados oscuros hundidos (`#50666A` en variantes Astra), antepechos y grano de mampostería.
 */
export function createBuildingFacadeImage(kind: BuildingFacadeVariant): FacadeImageData {
  const [br, bg, bb] = hexToRgb(FACADE_BASE_HEX[kind]);
  const [wr, wg, wb] = hexToRgb(ASTRA_PALETTE.window);
  const data = new Uint8ClampedArray(FACADE_SIZE * FACADE_SIZE * 4);
  const isAssumed = kind === "assumed";
  const isStone = kind === "stone-a" || kind === "stone-b" || kind === "stone-c";
  const seed = FACADE_GRAIN_SEED[kind];

  for (let y = 0; y < FACADE_SIZE; y++) {
    const by = y & 31;
    const floorBand = Math.floor(y / 32);
    for (let x = 0; x < FACADE_SIZE; x++) {
      const bx = x & 31;
      const bay = Math.floor(x / 32);
      const grain = (hash2d(x & 127, y & 127, seed) - 0.5) * (isStone ? 10 : 8);
      // Desgaste vertical suave periódico (tileable en 128px).
      const streak = Math.sin((x / FACADE_SIZE) * Math.PI * 8 + bay * 1.3) * 2.5 - (by < 9 ? (9 - by) * 0.9 : 0);

      const inWindowX = bx >= 6 && bx <= 25;
      const inWindowY = by >= 7 && by <= 24;

      if (inWindowX && inWindowY) {
        if (by <= 8) {
          // Sombra del dintel sobre el vano hundido.
          const k = isAssumed ? 0.58 : 0.44;
          setPx(data, FACADE_SIZE, x, y, br * k, bg * k, bb * k);
        } else if (by === 16) {
          // Travesaño horizontal intermedio.
          const k = isAssumed ? 0.84 : 0.76;
          setPx(data, FACADE_SIZE, x, y, br * k + grain * 0.4, bg * k + grain * 0.4, bb * k + grain * 0.4);
        } else {
          // Cristal oscuro hundido con reflejo diagonal tenue por módulo.
          const u = (bx - 6) / 19;
          const v = (by - 9) / 15;
          const diag = Math.exp(-Math.pow((u * 0.8 - v * 0.6 - 0.15 + ((bay + floorBand) % 2) * 0.12) / 0.18, 2));
          if (isStone) {
            const gr = wr * 0.72 + diag * 22 + grain * 0.3;
            const gg = wg * 0.72 + diag * 26 + grain * 0.3;
            const gb = wb * 0.72 + diag * 28 + grain * 0.3;
            setPx(data, FACADE_SIZE, x, y, gr, gg, gb);
          } else {
            const glassMix = isAssumed ? 0.46 : 0.3;
            const gr = lerp(42, br, glassMix) + diag * 24 + grain * 0.35;
            const gg = lerp(58, bg, glassMix) + diag * 28 + grain * 0.35;
            const gb = lerp(68, bb, glassMix) + diag * 30 + grain * 0.35;
            setPx(data, FACADE_SIZE, x, y, gr, gg, gb);
          }
        }
      } else {
        // Pilastras y bandas de antepecho en hormigón/mampostería.
        const isJoint = by === 0 || bx === 0 || (isStone && by === 16 && !inWindowX);
        const isSill = by === 25 && inWindowX;
        const isBevel = bx === 5 && inWindowY;
        const spandrel = by < 7 || by > 24 ? 0.95 : 1.0;
        const mod = (isJoint ? 0.89 : isSill ? 1.07 : isBevel ? 1.04 : 1.0) * spandrel;
        setPx(data, FACADE_SIZE, x, y, br * mod + grain + streak, bg * mod + grain + streak, bb * mod + grain + streak);
      }
    }
  }

  return typeof ImageData !== "undefined"
    ? new ImageData(data, FACADE_SIZE, FACADE_SIZE)
    : { width: FACADE_SIZE, height: FACADE_SIZE, data };
}

/**
 * Sombra de contacto cuadrada redondeada difuminada 128x128 (SDF suave sin borde duro).
 */
export function createBlobShadowTexture(): DataTexture {
  const data = new Uint8Array(SHADOW_SIZE * SHADOW_SIZE * 4);
  for (let y = 0; y < SHADOW_SIZE; y++) {
    const ny = ((y + 0.5) / SHADOW_SIZE) * 2 - 1;
    for (let x = 0; x < SHADOW_SIZE; x++) {
      const nx = ((x + 0.5) / SHADOW_SIZE) * 2 - 1;
      const qx = Math.max(0, Math.abs(nx) - 0.56);
      const qy = Math.max(0, Math.abs(ny) - 0.56);
      const d = Math.hypot(qx, qy);
      const blur = 1 - smoothstep(0.02, 0.4, d);
      const alpha = Math.pow(blur, 1.35) * 240;
      setPx(data, SHADOW_SIZE, x, y, 6, 9, 13, alpha);
    }
  }

  const tex = new DataTexture(data, SHADOW_SIZE, SHADOW_SIZE, RGBAFormat, UnsignedByteType);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
