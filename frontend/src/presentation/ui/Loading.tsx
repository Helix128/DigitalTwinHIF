import type { ReactNode } from "react";

/** Anillo fino de carga en tono Verdigris / currentColor. */
export function Spinner({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      className={`shrink-0 animate-spin ${className}`}
    >
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Barra de progreso indeterminada con acento Verdigris (#2DD4BF). */
export function LoadingBar({ label = "Procesando", className = "" }: { label?: string; className?: string }) {
  return (
    <div role="progressbar" aria-label={label} className={`loading-bar ${className}`}>
      <div className="loading-bar-fill" />
    </div>
  );
}

/** Tarjeta de estado de carga D5: Basalto/Grafito + borde lateral Verdigris + Spinner + barra. */
export function LoadingBanner({
  title,
  detail,
  compact = false,
  className = "",
  children,
}: {
  title: string;
  detail?: string;
  compact?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`overflow-hidden rounded-[6px] border border-line border-l-2 border-l-accent bg-surface ${compact ? "px-2.5 py-2" : "p-3"} ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <Spinner size={compact ? 14 : 16} className="mt-0.5 text-accent" />
        <div className="min-w-0 flex-1">
          <p className={`label font-semibold text-ink ${compact ? "text-[0.8125rem]" : "text-[0.875rem]"}`}>{title}</p>
          {detail && <p className="mt-0.5 text-[0.75rem] leading-relaxed text-ink-muted">{detail}</p>}
        </div>
      </div>
      <LoadingBar label={title} className="mt-2" />
      {children}
    </div>
  );
}

/** Líneas skeleton con shimmer mineral D5. */
export function SkeletonLines({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  const widths = ["w-11/12", "w-9/12", "w-10/12", "w-8/12"];
  return (
    <div aria-hidden className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }, (_, idx) => (
        <div key={idx} className={`skeleton-shimmer h-3.5 rounded ${widths[idx % widths.length]}`} />
      ))}
    </div>
  );
}
