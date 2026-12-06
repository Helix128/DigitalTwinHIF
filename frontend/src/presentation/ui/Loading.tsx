import { useEffect, useState, type ReactNode } from "react";

/** Anillo técnico fino en tono Verdigris / currentColor. */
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
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.75" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

/** Barra de progreso integrada (determinada con % o indeterminada estilo línea de plóter Verdigris). */
export function LoadingBar({
  value,
  label = "Procesando",
  className = "",
}: {
  value?: number;
  label?: string;
  className?: string;
}) {
  const determinate = typeof value === "number" && Number.isFinite(value);
  const pct = determinate ? Math.min(100, Math.max(0, Math.round(value))) : undefined;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      aria-valuenow={pct}
      className={`loading-bar ${className}`}
    >
      {determinate ? (
        <div className="loading-bar-determinate" style={{ transform: `scaleX(${(pct ?? 0) / 100})` }} />
      ) : (
        <div className="loading-bar-fill" />
      )}
    </div>
  );
}

/** Riel de estado integrado a la lámina D5 (sin flotar) con % real o cronómetro discreto. */
export function LoadingBanner({
  title,
  detail,
  progress,
  stepLabel,
  showElapsed = true,
  compact = false,
  className = "",
  children,
}: {
  title: string;
  detail?: string;
  progress?: number;
  stepLabel?: string;
  showElapsed?: boolean;
  compact?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const [elapsed, setElapsed] = useState(0);
  const hasPct = typeof progress === "number" && Number.isFinite(progress);

  useEffect(() => {
    setElapsed(0);
    if (hasPct || !showElapsed) return;
    const id = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [hasPct, showElapsed, title]);

  const metric = hasPct
    ? `${stepLabel ? `${stepLabel} · ` : ""}${Math.min(100, Math.max(0, Math.round(progress)))} %`
    : stepLabel || (showElapsed && elapsed > 0 ? `${elapsed} s` : "");

  return (
    <div
      role="status"
      aria-live="polite"
      className={`loading-rail overflow-hidden border-l-2 border-l-accent ${compact ? "px-3 py-2" : "px-3.5 py-2.5"} ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <Spinner size={compact ? 13 : 15} className="mt-0.5 text-accent" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className={`label font-semibold text-ink ${compact ? "text-[0.8125rem]" : "text-[0.875rem]"}`}>{title}</p>
            {metric && <span className="num shrink-0 text-[0.75rem] font-semibold text-accent">{metric}</span>}
          </div>
          {detail && <p className="mt-0.5 text-[0.75rem] leading-relaxed text-ink-muted">{detail}</p>}
        </div>
      </div>
      <LoadingBar value={progress} label={title} className="mt-2" />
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
        <div key={idx} className={`skeleton-shimmer h-3.5 rounded-control ${widths[idx % widths.length]}`} />
      ))}
    </div>
  );
}
