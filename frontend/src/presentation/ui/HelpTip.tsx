import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconHelp } from "./icons";

type Side = "top" | "bottom";
const GAP = 8, MARGIN = 8, MAX_W = 300;

/**
 * Burbuja flotante en portal con `position: fixed`: no la recorta ningún `overflow` ni queda debajo del mapa.
 * Por defecto se abre hacia arriba para no tapar los lienzos MapLibre que están bajo las barras de control.
 */
function useFloating(side: Side) {
  const anchor = useRef<HTMLElement | null>(null);
  const bubble = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pinned = useRef(false);
  const cancelHide = () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const show = () => {
    cancelHide();
    setOpen(true);
  };
  const hide = () => {
    cancelHide();
    closeTimer.current = setTimeout(() => {
      if (!pinned.current && !anchor.current?.matches(":focus-visible")) setOpen(false);
    }, 150);
  };
  const dismiss = () => {
    cancelHide();
    pinned.current = false;
    setOpen(false);
  };
  const toggle = () => {
    cancelHide();
    pinned.current = false;
    setOpen((value) => !value);
  };
  const click = () => {
    cancelHide();
    pinned.current = !pinned.current;
    setOpen(pinned.current);
  };
  useLayoutEffect(() => () => {
    if (closeTimer.current !== null) clearTimeout(closeTimer.current);
  }, []);
  const [tick, setTick] = useState(0);
  useLayoutEffect(() => {
    if (!open || !anchor.current || !bubble.current) { setPos(null); return; }
    const a = anchor.current.getBoundingClientRect();
    const b = bubble.current.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    let top = side === "top" ? a.top - b.height - GAP : a.bottom + GAP;
    if (top < MARGIN) top = a.bottom + GAP;
    if (top + b.height > vh - MARGIN) top = Math.max(MARGIN, a.top - b.height - GAP);
    const left = Math.min(Math.max(MARGIN, a.left + a.width / 2 - b.width / 2), vw - b.width - MARGIN);
    setPos({ left, top });
  }, [open, side, tick]);

  useLayoutEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") dismiss(); };
    // Reposiciona (no cierra) al hacer scroll: enfocar con Tab desplaza la página y no debe esconder la ayuda.
    const follow = () => setTick((t) => t + 1);
    window.addEventListener("keydown", close);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("keydown", close);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [open]);

  return { anchor, bubble, open, pos, show, hide, dismiss, toggle, click };
}

function Bubble({ id, text, f }: { id: string; text: ReactNode; f: ReturnType<typeof useFloating> }) {
  if (!f.open) return null;
  return createPortal(
    <div ref={f.bubble} id={id} role="tooltip" onMouseEnter={f.show} onMouseLeave={f.hide}
      style={{ position: "fixed", left: f.pos?.left ?? -9999, top: f.pos?.top ?? -9999, width: "max-content", maxWidth: `min(${MAX_W}px, calc(100vw - ${MARGIN * 2}px))`, maxHeight: `calc(100vh - ${MARGIN * 2}px)`, overflowY: "auto", zIndex: 60 }}
      className="rounded-control border border-line-strong bg-surface-elevated px-3 py-2 text-[0.8125rem] leading-relaxed text-ink shadow-[0_6px_18px_oklch(0.25_0.03_258/0.18)]">
      {text}
    </div>,
    document.body,
  );
}

/** Botón «?» accesible (hover + foco de teclado + Escape) con una definición breve. */
export function HelpTip({ text, label, side = "top", children, className, onActivate, pressed }: {
  text: ReactNode; label: string; side?: Side; children?: ReactNode; className?: string;
  onActivate?: () => void; pressed?: boolean;
}) {
  const id = useId();
  const f = useFloating(side);
  return (
    <>
      <button type="button" ref={(el) => { f.anchor.current = el; }} aria-label={onActivate ? label : `Qué significa: ${label}`} aria-pressed={pressed}
        aria-describedby={f.open ? id : undefined}
        onMouseEnter={f.show} onMouseLeave={f.hide}
        onFocus={f.show} onBlur={f.dismiss}
        onClick={(event) => {
          if (onActivate) {
            onActivate();
            f.show();
          } else if (event.detail) f.click();
          else f.toggle();
        }}
        className={className ?? "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full align-middle text-ink-subtle transition-colors hover:text-accent focus-visible:text-accent"}>
        {children ?? <IconHelp width={15} height={15} />}
      </button>
      <Bubble id={id} text={text} f={f} />
    </>
  );
}

/**
 * Envuelve contenido existente (p. ej. una etiqueta de estado) con la misma burbuja.
 * `focusable` añade parada de tabulación; si es false solo responde al hover y expone el texto vía aria-label.
 */
export function TipWrap({ text, children, focusable = false, side = "top", srLabel }: {
  text: string; children: ReactNode; focusable?: boolean; side?: Side; srLabel?: string;
}) {
  const id = useId();
  const f = useFloating(side);
  return (
    <span ref={(el) => { f.anchor.current = el; }} tabIndex={focusable ? 0 : undefined}
      aria-label={srLabel ? `${srLabel}. ${text}` : undefined} aria-describedby={focusable && f.open ? id : undefined}
      role={focusable ? "button" : undefined}
      onMouseEnter={f.show} onMouseLeave={f.hide}
      onFocus={f.show} onBlur={f.dismiss}
      onClick={f.click}
      onKeyDown={(event) => { if (focusable && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); f.toggle(); } }}
      className="inline-flex cursor-help rounded-control">
      {children}
      <Bubble id={id} text={text} f={f} />
    </span>
  );
}
