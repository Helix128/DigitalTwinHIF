import { useRef } from "react";
import { DEFAULT_LAYOUT, RAIL, dragWidth, isOpen, keyResize, limits, setWidth, widthOf, type PanelLayout, type Side } from "./panelLayout";

const HANDLED = new Set(["Enter", "Home", "End", "ArrowLeft", "ArrowRight"]);

/**
 * Divisor W3C Window Splitter entre el mapa y un panel lateral.
 * Arrastre con pointer capture. Un clic simple NO pliega (evita plegados accidentales al soltar el arrastre);
 * alternativa sin arrastre (WCAG 2.5.7): flechas ±16 px, Shift ±64 px, Home/End, Enter pliega/despliega
 * y los botones «Intervención»/«Resultados» del encabezado. Doble clic restaura el ancho por defecto.
 */
export function PanelSplitter({ side, layout, viewport, update, controls, label }: {
  side: Side; layout: PanelLayout; viewport: number; update: (fn: (l: PanelLayout) => PanelLayout) => void; controls: string; label: string;
}) {
  const open = isOpen(layout, side);
  const w = widthOf(layout, side);
  const { min, max } = limits(side, layout, viewport);
  const drag = useRef<{ x: number; w: number; moved: boolean } | null>(null);
  const pos = open ? w : RAIL;

  return (
    <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={`Ancho del panel ${label}`} aria-controls={controls}
      aria-valuenow={open ? w : 0} aria-valuemin={open ? min : 0} aria-valuemax={max} aria-valuetext={open ? `${w} píxeles` : "Plegado"}
      title={`Arrastra o usa flechas para cambiar el ancho; Enter ${open ? "pliega" : "despliega"} el panel ${label}; doble clic restaura el ancho`}
      style={side === "left" ? { left: pos } : { right: pos }}
      className={`group absolute inset-y-0 z-20 hidden w-4 cursor-col-resize touch-none lg:block ${side === "left" ? "-translate-x-1/2" : "translate-x-1/2"}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        if (Math.abs(dx) > 3) d.moved = true;
        if (d.moved && open) update((l) => setWidth(l, side, dragWidth(d.w, dx, side), viewport));
      }}
      onPointerUp={(e) => {
        drag.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={() => update((l) => setWidth({ ...l, [side]: true }, side, side === "left" ? DEFAULT_LAYOUT.leftW : DEFAULT_LAYOUT.rightW, viewport))}
      onKeyDown={(e) => {
        if (!HANDLED.has(e.key)) return;
        e.preventDefault();
        update((l) => keyResize(l, side, e.key, e.shiftKey, viewport) ?? l);
      }}>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent opacity-0 group-hover:bg-accent group-hover:opacity-100 group-focus-visible:bg-accent group-focus-visible:opacity-100 group-active:bg-accent group-active:opacity-100"
        style={{ transition: "opacity var(--motion-fast, 120ms) var(--ease-standard, cubic-bezier(0.2,0,0,1))" }} />
    </div>
  );
}
