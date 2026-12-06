import type { ReactNode } from "react";

/** Clase única de tarjeta/panel de marca (radio 12 px). */
export const PANEL = "rounded-panel border border-line bg-surface p-3";

export function Panel({ label, children, className = "" }: { label?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`${PANEL} ${className}`}>
      {label && <h3 className="label mb-2 text-[0.875rem] font-semibold text-ink">{label}</h3>}
      {children}
    </section>
  );
}

const TONES = { warning: "bg-warning-soft text-warning", accent: "bg-accent-soft text-ink", neutral: "bg-surface-sunken text-ink-muted", positive: "bg-positive-soft text-positive" } as const;
export type TagTone = keyof typeof TONES;

/** Etiqueta compacta reutilizable (no sustituye a StatusBadge de procedencia). */
export function Tag({ tone = "neutral", children, className = "" }: { tone?: TagTone; children: ReactNode; className?: string }) {
  return <span className={`label inline-block rounded-control px-1.5 text-[0.75rem] font-semibold ${TONES[tone]} ${className}`}>{children}</span>;
}
