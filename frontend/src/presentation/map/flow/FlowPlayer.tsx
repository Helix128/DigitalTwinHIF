import { fmt } from "../../../application/labels";
import type { FlowPlayback, PlaybackSpeed } from "./useFlowPlayback";

/**
 * Reproductor de la línea de tiempo (autocontenido, sin layout propio: ocupa el ancho disponible).
 * Props:
 *  - playback: valor de `useFlowPlayback(duration, resetKey, observeRef)`.
 *  - status: "idle" (sin comparación) | "static" (la carga no grabó timeline) | "ready".
 * Teclado: Tab al ▶/⏸ (Enter/Espacio), grupo de velocidad (aria-pressed), deslizador (← → ↑ ↓ PgUp PgDn Home End).
 */
export function FlowPlayer({ playback: p, status }: { playback: FlowPlayback; status: "idle" | "static" | "ready" }) {
  if (status === "idle") {
    return <div className="text-sm text-ink-muted"><p className="rounded-control border border-dashed border-line-strong px-3 py-2">Ejecuta una simulación para activar la línea de tiempo</p></div>;
  }
  if (status === "static") {
    return <div className="text-sm"><p className="text-warning">Esta carga no graba línea de tiempo (solo la carga media): el mapa muestra la cola máxima de cada tramo.</p></div>;
  }
  const step = Math.max(0.1, p.duration / 400);
  return (
    <div role="group" aria-label="Reproductor de la simulación" className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-muted">
      <button type="button" onClick={p.toggle} aria-pressed={p.playing} aria-label={p.playing ? "Pausar" : "Reproducir"}
        className="flex min-h-8 min-w-8 items-center justify-center rounded-control border border-line-strong bg-surface-elevated text-ink hover:bg-surface-hover">
        <span aria-hidden>{p.playing ? "⏸" : "▶"}</span>
      </button>
      <div role="group" aria-label="Velocidad de reproducción" className="seg">
        {([1, 2, 4] as PlaybackSpeed[]).map((s) => (
          <button key={s} type="button" aria-pressed={p.speed === s} onClick={() => p.setSpeed(s)}>{s}×</button>
        ))}
      </div>
      <span className="label w-40 shrink-0 text-ink">t = {fmt(p.t, 0)} s <span className="text-ink-subtle">· supuesto</span></span>
      <input type="range" min={0} max={p.duration} step={step} value={p.t} onChange={(e) => p.seek(Number(e.target.value))}
        className="min-w-40 flex-1" aria-label="Instante de la simulación" aria-valuetext={`${fmt(p.t, 0)} segundos`} />
      {p.reducedMotion && <span className="text-ink-subtle">Movimiento reducido: sin partículas, solo color.</span>}
    </div>
  );
}
