import { useMemo } from "react";
import { GLOSSARY } from "../../../application/glossary";
import { HelpTip } from "../../ui/HelpTip";
import { IconAlert, IconArrowDown, IconCheck, IconCorredor } from "../../ui/icons";
import type { ComparisonResult, Network } from "../../../domain/types";
import { pointAt, queueTotal, timelineEvents } from "./timelineEvents";
import { fmt } from "../../../application/labels";
import type { FlowPlayback, PlaybackSpeed } from "./useFlowPlayback";

/**
 * Reproductor de la línea de tiempo (autocontenido, sin layout propio: ocupa el ancho disponible).
 * Props:
 *  - playback: valor de `useFlowPlayback(duration, resetKey, observeRef)`.
 *  - status: "idle" (sin comparación) | "static" (la carga no grabó timeline) | "ready".
 * Teclado: Tab al ▶/⏸ (Enter/Espacio), grupo de velocidad (aria-pressed), deslizador (← → ↑ ↓ PgUp PgDn Home End).
 */
export function FlowPlayer({ playback: p, status, comparison, network }: { playback: FlowPlayback; status: "idle" | "static" | "ready"; comparison: ComparisonResult | null; network: Network }) {
  const events = useMemo(() => comparison ? timelineEvents(comparison, network) : [], [comparison, network]);
  if (status === "idle") {
    return <div className="text-sm text-ink-muted"><p className="rounded-control border border-dashed border-line-strong px-3 py-2">Ejecuta una simulación para activar la línea de tiempo</p></div>;
  }
  if (status === "static") {
    return <div className="text-sm"><p className="text-warning">Esta carga no graba línea de tiempo (solo la carga media): el mapa muestra la cola máxima de cada tramo.</p></div>;
  }
  const activeTime = events.reduce<number | undefined>((time, event) => event.t <= p.t ? event.t : time, undefined);
  const frames = comparison && ([["Base", comparison.base], ["Propuesta", comparison.proposal]] as const);
  const laneEnds: number[] = [];
  const markers = events.map(event => {
    const fraction = p.duration > 0 ? event.t / p.duration : 0;
    // Hitos cercanos ocupan niveles distintos para que cada icono se pueda pulsar.
    const availableLane = laneEnds.findIndex(end => fraction - end >= 0.13);
    const lane = availableLane < 0 ? laneEnds.length : availableLane;
    laneEnds[lane] = fraction;
    return { event, fraction, lane };
  });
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
      <span className="label w-40 shrink-0 text-ink">Tiempo: {fmt(p.t, 0)} s <span className="text-ink-subtle">· supuesto</span></span>
      <div className="w-full px-4" role="group" aria-label="Hitos de la simulación">
        <div className="relative" style={{ height: 28 * Math.max(1, laneEnds.length) + 4 }}>
          <input type="range" min={0} max={p.duration} step="any" value={p.t} onChange={(e) => p.seek(Number(e.target.value))}
            className="absolute -inset-x-2 bottom-0 h-8 w-[calc(100%+1rem)] cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-line-strong [&::-webkit-slider-thumb]:-mt-1.5 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line-strong [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-accent"
            aria-label="Instante de la simulación" aria-valuetext={`${fmt(p.t, 0)} segundos`} />
          {markers.map(({ event, fraction, lane }) => {
            const Icon = event.id === "cierre" ? IconCheck : event.id === "pico" ? IconArrowDown
              : event.id.startsWith("derrame-") ? IconAlert : IconCorredor;
            const active = event.t === activeTime;
            const label = `${event.title} · ${fmt(event.t)} s`;
            return (
              <div key={event.id} className="absolute z-10 -translate-x-1/2"
                style={{ left: `${fraction * 100}%`, bottom: 4 + lane * 28 }}>
                <HelpTip label={label} text={<><strong>{label}</strong><br />{event.detail}</>}
                  onActivate={() => {
                    if (p.playing) p.toggle();
                    p.seek(event.t);
                  }} pressed={active}
                  className={`flex size-6 items-center justify-center rounded-full border shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${active ? "border-accent bg-accent text-white" : "border-line-strong bg-surface-elevated text-ink hover:border-accent hover:text-accent"}`}>
                  <Icon width={15} height={15} />
                </HelpTip>
              </div>
            );
          })}
        </div>
      </div>
      <div className="w-full space-y-1.5 border-t border-line pt-2">
        <p>Hitos y colas <HelpTip label="derrame o spillback" text={GLOSSARY.spillback} /></p>
        <p className="text-ink">
          {frames?.map(([label, run]) => {
            const point = pointAt(run.timeline, p.t);
            return <span key={label} className="mr-3 inline-block">{label} · {point ? `${queueTotal(point)} vehículos en cola en la red, ${point.completed_so_far} completados` : "sin muestra aún"}</span>;
          })}
        </p>
        {events.filter(event => event.t === activeTime).map(event => (
          <p key={event.id}><strong>{event.title}</strong> · {event.detail}</p>
        ))}
      </div>
      {p.reducedMotion && <span className="text-ink-subtle">Movimiento reducido: sin partículas, solo color.</span>}
    </div>
  );
}
