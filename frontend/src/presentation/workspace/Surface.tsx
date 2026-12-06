import type { ReactNode } from "react";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { cardClass, type BadgeTone } from "../ui/surfaceClasses";

/** Clase de tarjeta de la mesa: la de `ui/Card` (radio 12 px, relleno sm). Única fuente: surfaceClasses. */
export const PANEL = cardClass("default", "sm");

/** Tarjeta con título opcional; delega en `ui/Card`. */
export function Panel({ label, children, className = "" }: { label?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card as="section" padding="sm" className={className}>
      {label && <h3 className="label mb-2 text-[0.875rem] font-semibold text-ink">{label}</h3>}
      {children}
    </Card>
  );
}

/** Etiqueta compacta; delega en `ui/Badge` (no sustituye a StatusBadge de procedencia). */
export function Tag({ tone = "neutral", children, className = "" }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return <Badge tone={tone} className={className}>{children}</Badge>;
}
