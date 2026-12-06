import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { DEFAULT_LAYOUT, RAIL, dragWidth, isOpen, keyResize, limits, setWidth, widthOf, type PanelLayout, type Side } from "./panelLayout";

const HANDLED = new Set(["Enter", "Home", "End", "ArrowLeft", "ArrowRight"]);

/**
 * Divisor W3C Window Splitter entre el mapa y un panel lateral.
 * Arrastre con pointer capture. Un clic simple NO pliega (evita plegados accidentales al soltar el arrastre);
 * alternativa sin arrastre (WCAG 2.5.7): flechas ±16 px, Shift ±64 px, Home/End, Enter pliega/despliega
 * y los botones «Intervención»/«Resultados» del encabezado. Doble clic restaura el ancho por defecto.
 */
export function PanelSplitter({ side, layout, viewport, update, controls, label, onDragChange }: {
  side: Side; layout: PanelLayout; viewport: number; update: (fn: (l: PanelLayout) => PanelLayout) => void;
  controls: string; label: string; onDragChange?: (dragging: boolean) => void;
}) {
  const open = isOpen(layout, side);
  const w = widthOf(layout, side);
  const { min, max } = limits(side, layout, viewport);
  const drag = useRef<{ x: number; w: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const pos = open ? w : RAIL;

  useEffect(() => () => {
    if (drag.current) {
      drag.current = null;
      onDragChange?.(false);
    }
  }, [onDragChange]);

  const endDrag = (e?: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    onDragChange?.(false);
    if (e && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={`Ancho del panel ${label}`} aria-controls={controls}
      aria-valuenow={open ? w : 0} aria-valuemin={open ? min : 0} aria-valuemax={max} aria-valuetext={open ? `${w} píxeles` : "Plegado"}
      title={`Arrastra o usa flechas para cambiar el ancho; Enter ${open ? "pliega" : "despliega"} el panel ${label}; doble clic restaura el ancho`}
      data-dragging={dragging ? "true" : undefined}
      data-open={open ? "true" : "false"}
      style={side === "left" ? { left: pos } : { right: pos }}
      className={`panel-splitter group absolute inset-y-0 z-20 hidden w-4 cursor-col-resize touch-none select-none lg:block ${side === "left" ? "-translate-x-1/2" : "translate-x-1/2"}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, w, moved: false };
        setDragging(true);
        onDragChange?.(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        if (Math.abs(dx) > 3) d.moved = true;
        if (d.moved && open) update((l) => setWidth(l, side, dragWidth(d.w, dx, side), viewport));
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={() => endDrag()}
      onDoubleClick={() => update((l) => setWidth({ ...l, [side]: true }, side, side === "left" ? DEFAULT_LAYOUT.leftW : DEFAULT_LAYOUT.rightW, viewport))}
      onKeyDown={(e) => {
        if (!HANDLED.has(e.key)) return;
        e.preventDefault();
        update((l) => keyResize(l, side, e.key, e.shiftKey, viewport) ?? l);
      }}>
      <span aria-hidden className="panel-splitter-track pointer-events-none absolute inset-y-0 left-1/2 w-2 -translate-x-1/2 bg-transparent" />
      <span aria-hidden className={`panel-splitter-hairline pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 ${dragging ? "bg-accent opacity-100" : "bg-accent opacity-0 group-hover:opacity-90 group-focus-visible:opacity-100"}`} />
      <span aria-hidden className="panel-splitter-grip pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 rounded-full px-1 py-2">
        <span className={`h-0.5 w-1 rounded-full ${dragging ? "bg-accent" : "bg-ink-subtle group-hover:bg-accent group-focus-visible:bg-accent"}`} />
        <span className={`h-0.5 w-1 rounded-full ${dragging ? "bg-accent" : "bg-ink-subtle group-hover:bg-accent group-focus-visible:bg-accent"}`} />
        <span className={`h-0.5 w-1 rounded-full ${dragging ? "bg-accent" : "bg-ink-subtle group-hover:bg-accent group-focus-visible:bg-accent"}`} />
      </span>
      {dragging && open && (
        <span aria-hidden className={`num pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-control border border-accent/60 bg-surface-elevated px-1.5 py-0.5 text-micro text-ink ${side === "left" ? "left-5" : "right-5"}`}>
          {w} px
        </span>
      )}
    </div>
  );
}
