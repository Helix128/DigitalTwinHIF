import { token } from "../ui/token";

/**
 * Paleta única del mapa. MapLibre y canvas exigen literales (no entienden var() ni oklch),
 * así que este es el ÚNICO módulo de `map/` con colores literales: ningún otro archivo del mapa
 * lleva hex. Los semánticos de tránsito se leen de las variables CSS de index.css (manual de marca);
 * el literal solo es respaldo (SSR/tests) y espejo del valor del manual. Los tonos fijos de
 * superposición (Basalto, Travertino, Grafito, paraderos, edificios) no cambian con el tema
 * porque se dibujan sobre teselas OSM claras u oscuras, no sobre la superficie de la UI.
 */
export const MAP = {
  // Fijos de superposición (manual: Negro Basalto, Blanco Travertino, Grafito).
  basalt: "#09090B",
  travertine: "#F7F4EF",
  graphite: "#141418",
  /** Casing/halo sobre las teselas. */
  casing: "#09090B",
  // Contexto Red Movilidad.
  pc207: "#F97316",
  /** Paraderos cercanos: contexto, no protagonista. Grafito del manual; contorno Travertino (ScenarioMap). */
  stop: "#141418",
  busDefault: "#CA8A04",
  external: "#A855F7",
  externalStroke: "#7E22CE",
  coverage: "#0D9488",
  neutral: "#8B93A1",
  // Edificios 2.5D: altura con tag (publicado) vs supuesta; parques.
  buildingTagged: "#A8B0BD",
  buildingAssumed: "#D9DDE4",
  park: "#9CC2A0",
  signalRing: "#1F2937",
  // Respaldo de los semánticos de tránsito (espejo de --traffic-* y --positive/--warning/--negative).
  fallbackFree: "#10B981",
  fallbackMid: "#F59E0B",
  fallbackSpill: "#EF4444",
} as const;

/** Paleta mineral Astra para fachadas, parques, asfalto y atmósfera 3D. */
export const ASTRA_PALETTE = {
  stoneA: "#ACB8B3",
  stoneB: "#C2BCAA",
  stoneC: "#899D9E",
  tower: "#7A9199",
  window: "#50666A",
  park: "#769081",
  asphalt: "#394349",
  curb: "#AFB5AA",
  sun: "#FFE2BD",
  sky: "#C9DCE8",
  horizon: "#E5E3D8",
  fog: "#DDE1DC",
} as const;

/** Tema de capas contextuales: `positron` (teselas claras) y `paper` (respaldo offline Grafito). */
export const CONTEXT_THEME = {
  positron: { censo: "#0369A1", censoFill: 0.1, redCov: "#0F766E", redCovPc207: "#0D9488", redCovFill: 0.08, ways: "#334155", bld: "#64748B", bldOutline: "#334155", bldFill: 0.28, casing: MAP.casing },
  paper: { censo: "#38BDF8", censoFill: 0.14, redCov: "#0D9488", redCovPc207: "#14B8A6", redCovFill: 0.1, ways: "#3F3F46", bld: "#27272A", bldOutline: "#3F3F46", bldFill: 0.55, casing: MAP.casing },
} as const;

/** Convierte cualquier color CSS (incl. oklch de los tokens) a #rrggbb: MapLibre no entiende oklch. */
export function cssColorToHex(css: string, fallback: string): string {
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.fillStyle = "#000"; ctx.fillStyle = fallback; ctx.fillStyle = css; // un valor inválido conserva el anterior
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  } catch { return fallback; }
}

/** Token CSS resuelto a #rrggbb (respaldo si no existe o no hay DOM). */
export const cssHex = (name: string, fallback: string) => cssColorToHex(token(name, fallback), fallback);

/** Semánticos de tránsito vivos (leídos de index.css en el momento de dibujar). */
export function trafficPalette() {
  return {
    free: cssHex("--traffic-free", MAP.fallbackFree),
    mid: cssHex("--traffic-mid", MAP.fallbackMid),
    spill: cssHex("--traffic-spill", MAP.fallbackSpill),
    external: cssHex("--traffic-external", MAP.external),
  };
}
