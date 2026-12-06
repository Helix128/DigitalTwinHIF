import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Botón con panel desplegable (patrón «disclosure», no `role="menu"`): `aria-expanded` + `aria-controls`.
 * Escape cierra y devuelve el foco al botón; un clic fuera o sacar el foco del conjunto también cierra.
 * Escape llama a `preventDefault` para que el atajo global (limpiar selección del mapa) no lo reciba.
 */
export function Disclosure({ label, ariaLabel, title, icon, buttonClassName = "btn btn-secondary btn-sm", panelClassName = "", align = "left", children }: {
  label?: ReactNode; ariaLabel?: string; title?: string; icon?: ReactNode;
  buttonClassName?: string; panelClassName?: string; align?: "left" | "right"; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <div ref={root} className="relative"
      onKeyDown={(e) => { if (open && e.key === "Escape") { e.preventDefault(); setOpen(false); trigger.current?.focus(); } }}
      onBlur={(e) => { const to = e.relatedTarget as Node | null; if (open && to && !root.current?.contains(to)) setOpen(false); }}>
      <button ref={trigger} type="button" className={buttonClassName} aria-expanded={open} aria-controls={panelId} aria-label={ariaLabel} title={title}
        onClick={() => setOpen((v) => !v)}>
        {icon}{label}
      </button>
      <div id={panelId} hidden={!open}
        className={`absolute top-full z-30 mt-1 border border-line-strong bg-surface-elevated p-2 shadow-lg ${align === "right" ? "right-0" : "left-0"} ${panelClassName}`}>
        {open && children}
      </div>
    </div>
  );
}
