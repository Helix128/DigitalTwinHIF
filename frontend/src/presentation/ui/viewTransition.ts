/**
 * View Transitions (Overdrive B): fundido entre estados de vista. Solo si el navegador las soporta y no hay
 * `prefers-reduced-motion`; en otro caso se aplica el cambio directo (sin animación). El CSS vive en index.css
 * (`::view-transition-*`, solo opacity, duración `--motion-slow`).
 */
export interface TransitionEnv { supported: boolean; reducedMotion: boolean }
export type TransitionDoc = { startViewTransition?: (cb: () => void | Promise<void>) => unknown };

/** Decisión pura: animar solo con soporte y sin movimiento reducido. */
export const shouldAnimateTransition = (env: TransitionEnv): boolean => env.supported && !env.reducedMotion;

const readEnv = (doc: TransitionDoc): TransitionEnv => ({
  supported: typeof doc.startViewTransition === "function",
  reducedMotion: typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
});

/**
 * Ejecuta `apply` (que debe actualizar el DOM de forma síncrona, p. ej. con flushSync) dentro de una view transition.
 * `name` rotula la transición (`data-vt` en <html>) para que el CSS la acote a esa región.
 */
export function withViewTransition(apply: () => void, flush: (fn: () => void) => void, name = "view", doc: TransitionDoc = document): void {
  if (!shouldAnimateTransition(readEnv(doc))) { apply(); return; }
  const root = document.documentElement;
  root.dataset.vt = name;
  try {
    const t = doc.startViewTransition!.call(doc, () => flush(apply)) as { finished?: Promise<unknown> } | undefined;
    const clear = () => { if (root.dataset.vt === name) delete root.dataset.vt; };
    if (t?.finished) void t.finished.then(clear, clear); else clear();
  } catch { delete root.dataset.vt; apply(); }
}
