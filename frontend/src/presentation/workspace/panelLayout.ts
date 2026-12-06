/**
 * Disposición de paneles laterales (hallazgo #8). Puro: sin React ni DOM.
 * Divisor W3C Window Splitter: límites de panel 280–480 px y mapa >= 560 px.
 */
export type Side = "left" | "right";

export const PANEL_MIN = 280;
export const PANEL_MAX = 480;
export const MAP_MIN = 560;
export const RAIL = 44;
export const STEP = 16;
export const STEP_BIG = 64;
export const STORAGE_KEY = "remus.panels.v1";

export interface PanelLayout {
  left: boolean;
  right: boolean;
  leftW: number;
  rightW: number;
  /** Disposición previa a «Solo mapa»; null si no se está en ese modo. */
  prev: { left: boolean; right: boolean } | null;
}

export const DEFAULT_LAYOUT: PanelLayout = { left: true, right: true, leftW: 336, rightW: 368, prev: null };

export interface Range { min: number; max: number }

/** Rango permitido para el ancho de `side` dado el ancho de ventana y el estado del otro panel. */
export function limits(side: Side, l: PanelLayout, viewport: number): Range {
  const otherOpen = side === "left" ? l.right : l.left;
  const otherW = side === "left" ? l.rightW : l.leftW;
  const other = otherOpen ? clamp(otherW, PANEL_MIN, PANEL_MAX) : RAIL;
  const max = Math.max(PANEL_MIN, Math.min(PANEL_MAX, viewport - MAP_MIN - other));
  return { min: PANEL_MIN, max };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Ancho que queda para el mapa con los paneles abiertos a su mínimo (los cerrados ocupan el riel). */
const mapAtMin = (l: Pick<PanelLayout, "left" | "right">, viewport: number) =>
  viewport - (l.left ? PANEL_MIN : RAIL) - (l.right ? PANEL_MIN : RAIL);

/**
 * Anchos efectivos para el ancho de ventana actual (no muta lo guardado).
 * Garantiza mapa >= MAP_MIN: si no caben ambos paneles a PANEL_MIN, se pliega el derecho y, si aún no cabe, el izquierdo.
 */
export function effectiveLayout(stored: PanelLayout, viewport: number): PanelLayout {
  const l = { ...stored };
  if (l.left && l.right && mapAtMin(l, viewport) < MAP_MIN) l.right = false;
  if (l.left && mapAtMin(l, viewport) < MAP_MIN) l.left = false;
  if (l.right && mapAtMin(l, viewport) < MAP_MIN) l.right = false;
  const left = { ...l, leftW: clamp(l.leftW, PANEL_MIN, PANEL_MAX) };
  const lr = limits("left", { ...left, rightW: clamp(l.rightW, PANEL_MIN, PANEL_MAX) }, viewport);
  const leftW = clamp(left.leftW, lr.min, lr.max);
  const mid = { ...left, leftW, rightW: clamp(l.rightW, PANEL_MIN, PANEL_MAX) };
  const rr = limits("right", mid, viewport);
  return { ...mid, rightW: clamp(mid.rightW, rr.min, rr.max) };
}

export function setWidth(l: PanelLayout, side: Side, w: number, viewport: number): PanelLayout {
  const { min, max } = limits(side, l, viewport);
  const v = Math.round(clamp(w, min, max));
  return side === "left" ? { ...l, leftW: v } : { ...l, rightW: v };
}

export const widthOf = (l: PanelLayout, side: Side) => (side === "left" ? l.leftW : l.rightW);
export const isOpen = (l: PanelLayout, side: Side) => (side === "left" ? l.left : l.right);

export function togglePanel(l: PanelLayout, side: Side): PanelLayout {
  const next = side === "left" ? { ...l, left: !l.left } : { ...l, right: !l.right };
  return { ...next, prev: null };
}

export const mapOnly = (l: PanelLayout) => !l.left && !l.right;

/** «Solo mapa» guarda la disposición previa; al restaurar vuelve exactamente a ella. */
export function toggleFocus(l: PanelLayout): PanelLayout {
  if (mapOnly(l)) {
    const p = l.prev && (l.prev.left || l.prev.right) ? l.prev : { left: true, right: true };
    return { ...l, left: p.left, right: p.right, prev: null };
  }
  return { ...l, left: false, right: false, prev: { left: l.left, right: l.right } };
}

/**
 * Teclado del divisor. Para el panel izquierdo, ArrowRight ensancha; para el derecho, ArrowLeft.
 * Devuelve null si la tecla no aplica.
 */
export function keyResize(l: PanelLayout, side: Side, key: string, shift: boolean, viewport: number): PanelLayout | null {
  if (key === "Enter") return togglePanel(l, side);
  if (!isOpen(l, side)) return null;
  const { min, max } = limits(side, l, viewport);
  const step = shift ? STEP_BIG : STEP;
  const grow = side === "left" ? "ArrowRight" : "ArrowLeft";
  const shrink = side === "left" ? "ArrowLeft" : "ArrowRight";
  if (key === "Home") return setWidth(l, side, min, viewport);
  if (key === "End") return setWidth(l, side, max, viewport);
  if (key === grow) return setWidth(l, side, widthOf(l, side) + step, viewport);
  if (key === shrink) return setWidth(l, side, widthOf(l, side) - step, viewport);
  return null;
}

/** Ancho tras arrastrar `dx` px (positivo hacia la derecha). */
export function dragWidth(startW: number, dx: number, side: Side): number {
  return side === "left" ? startW + dx : startW - dx;
}

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function parseLayout(raw: string | null): PanelLayout {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const o = JSON.parse(raw) as Partial<PanelLayout>;
    const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, PANEL_MIN, PANEL_MAX) : d);
    const p = o.prev && typeof o.prev === "object" ? { left: !!o.prev.left, right: !!o.prev.right } : null;
    return {
      left: typeof o.left === "boolean" ? o.left : true, right: typeof o.right === "boolean" ? o.right : true,
      leftW: num(o.leftW, DEFAULT_LAYOUT.leftW), rightW: num(o.rightW, DEFAULT_LAYOUT.rightW), prev: p,
    };
  } catch { return DEFAULT_LAYOUT; }
}

export function loadLayout(store: KV | null): PanelLayout {
  try { return parseLayout(store?.getItem(STORAGE_KEY) ?? null); } catch { return DEFAULT_LAYOUT; }
}
export function saveLayout(store: KV | null, l: PanelLayout): void {
  try { store?.setItem(STORAGE_KEY, JSON.stringify(l)); } catch { /* almacenamiento no disponible */ }
}
