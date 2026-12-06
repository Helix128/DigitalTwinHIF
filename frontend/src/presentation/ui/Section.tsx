import { useId, type ReactNode } from "react";
import { cardClass } from "./surfaceClasses";

/** Sección de panel: título (text-title), ayuda opcional, acciones de cabecera y contenido. Una sola forma de tarjeta (radio 12 px). */
export function Section({ title, help, actions, children, id, bare = false, className = "" }: {
  title: ReactNode; help?: ReactNode; actions?: ReactNode; children?: ReactNode; id?: string;
  /** Sin tarjeta (para anidar dentro de otra sección sin duplicar filetes). */
  bare?: boolean; className?: string;
}) {
  const auto = useId();
  const hid = `${id ?? auto}-title`;
  return (
    <section id={id} aria-labelledby={hid} className={`${bare ? "" : cardClass("default", "sm")} ${className}`.trim()}>
      <div className="flex items-start justify-between gap-2">
        <h3 id={hid} className="label min-w-0 text-title text-ink">{title}</h3>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      {help && <p className="mt-1 text-meta text-ink-muted">{help}</p>}
      {children !== undefined && <div className="mt-2">{children}</div>}
    </section>
  );
}
