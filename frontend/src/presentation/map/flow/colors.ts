import { MAP, cssHex } from "../palette";

export interface FlowPalette { ok: string; warn: string; bad: string; ink: string; halo: string; neutral: string }
/** Paleta vial desde tokens de index.css (--positive / --warning / --negative / --ink), ya en hex. */
export function flowPalette(): FlowPalette {
  return {
    ok: cssHex("--positive", MAP.fallbackFree),
    warn: cssHex("--warning", MAP.fallbackMid),
    bad: cssHex("--negative", MAP.fallbackSpill),
    ink: cssHex("--ink", MAP.travertine),
    halo: MAP.basalt,
    /** Sin estado de instante (sin timeline): nunca se pinta con el rojo de derrame. */
    neutral: MAP.neutral,
  };
}
