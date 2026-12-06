import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";
import { planBar, type BarAction } from "./actionPlan";
import { IconChevron } from "./icons";

export type { BarAction } from "./actionPlan";

/**
 * Pie de sección: un único primario (ancho completo solo aquí) y, debajo, acciones secundarias.
 * Con más de una secundaria se agrupan en «Más acciones» (disclosure accesible: aria-expanded, Escape cierra y devuelve el foco).
 */
export function ActionBar({ primary, more = [], moreLabel = "Más acciones", note, sticky = false, className = "" }: {
  primary: { label: ReactNode; onClick: () => void; disabled?: boolean; busy?: boolean; icon?: ReactNode; title?: string };
  more?: BarAction[]; moreLabel?: string; note?: ReactNode; sticky?: boolean; className?: string;
}) {
  const { inline, menu } = planBar(more);
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) { e.stopPropagation(); e.preventDefault(); setOpen(false); toggle.current?.focus(); }
  };
  const onBlur = (e: React.FocusEvent) => { if (open && !wrap.current?.contains(e.relatedTarget as Node | null)) setOpen(false); };
  return (
    <div className={`${sticky ? "sticky bottom-0 z-10 -mx-3.5 border-t border-line bg-surface-elevated px-3.5 pb-2.5 pt-2.5" : ""} space-y-2 ${className}`.trim()}>
      {note}
      <Button variant="primary" className="w-full" onClick={primary.onClick} disabled={primary.disabled} busy={primary.busy} icon={primary.icon} title={primary.title}>{primary.label}</Button>
      {inline && <Button variant="secondary" size="sm" onClick={inline.onClick} disabled={inline.disabled} busy={inline.busy} title={inline.title}>{inline.label}</Button>}
      {menu.length > 0 && (
        <div ref={wrap} onKeyDown={onKey} onBlur={onBlur}>
          <Button ref={toggle} variant="ghost" size="sm" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen((o) => !o)}>
            {moreLabel}<IconChevron aria-hidden width={12} height={12} className={`transition-transform duration-[var(--motion-fast)] ease-[var(--ease-standard)] ${open ? "rotate-90" : ""}`} />
          </Button>
          {open && (
            <ul id={menuId} className="mt-1 space-y-0.5 rounded-control border border-line bg-surface p-1">
              {menu.map((a) => (
                <li key={a.key}>
                  <Button variant="ghost" size="sm" className="w-full !justify-start whitespace-normal text-left" disabled={a.disabled} busy={a.busy} title={a.title}
                    onClick={() => { setOpen(false); toggle.current?.focus(); a.onClick(); }}>{a.label}</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
