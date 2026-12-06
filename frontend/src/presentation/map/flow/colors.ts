import { token } from "../../ui/token";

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

export interface FlowPalette { ok: string; warn: string; bad: string; ink: string; halo: string; neutral: string }
/** Paleta vial desde tokens de index.css (--positive / --warning / --negative / --ink), ya en hex. */
export function flowPalette(): FlowPalette {
  const hex = (name: string, fb: string) => cssColorToHex(token(name, fb), fb);
  return {
    ok: hex("--positive", "#10B981"),
    warn: hex("--warning", "#F59E0B"),
    bad: hex("--negative", "#EF4444"),
    ink: hex("--ink", "#F7F4EF"),
    halo: "#09090B",
    /** Sin estado de instante (sin timeline): nunca se pinta con el rojo de derrame. */
    neutral: "#8B93A1",
  };
}
