import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { GLOSSARY } from "../../../application/glossary";
import { HelpTip } from "../../ui/HelpTip";
import { IconAlert, IconArrowDown, IconCheck, IconCorredor } from "../../ui/icons";
import type { ComparisonResult, Link, Network } from "../../../domain/types";
import { assignLanes, deriveEvents, pointAt, shiftDating, type TimelineEvent } from "../../../application/timeline/events";
import { instantSummary, LEVEL_LABEL, linkSheet, horizonAlertText } from "../../../application/timeline/instant";
import { jumpToEvent, PAGE_STEP_S, sampleStep, sliderKeyTarget } from "../../../application/timeline/keyboard";
import { fmt } from "../../../application/labels";
import type { FlowPlayback, PlaybackSpeed } from "./useFlowPlayback";

const iconOf = (e: TimelineEvent) => e.kind === "cierre" ? IconCheck : e.kind === "brecha" ? IconArrowDown : e.kind === "derrame" || e.kind === "traslado" ? IconAlert : IconCorredor;
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring,var(--accent))]";

/**
 * Reproductor de la línea de tiempo. Teclado (patrón W3C Slider) con el foco en el deslizador:
 *  ← → ↑ ↓ = 1 muestra (dt de la corrida) · Re Pág / Av Pág = 60 s · Inicio / Fin.
 * Con el foco en el reproductor: K (o Espacio sobre el deslizador) = ▶/⏸; [ y ] = hito anterior/siguiente.
 * El resumen es del instante del reloj; tablas y veredicto de la página son del horizonte completo.
 */
export function FlowPlayer({ playback: p, status, comparison, network, selectedEventId, onSelectEvent, comparisonValid = true, events: eventsProp, relatedEventIds }: {
  playback: FlowPlayback; status: "idle" | "static" | "ready"; comparison: ComparisonResult | null; network: Network;
  /** Hito seleccionado (estado preparado para resaltado coordinado). */
  selectedEventId?: string | null; onSelectEvent?: (id: string | null) => void;
  /** Integridad de la comparación: con false no hay hitos comparativos (traslado, brecha). */
  comparisonValid?: boolean;
  /** Hitos ya derivados por el contenedor (misma derivación) y los que aluden al tramo seleccionado (se marcan con contorno punteado y punto). */
  events?: TimelineEvent[]; relatedEventIds?: ReadonlySet<string>;
}) {
  const derived = useMemo(() => eventsProp ?? (comparison ? deriveEvents(comparison, network, comparisonValid) : []), [eventsProp, comparison, network, comparisonValid]);
  const events = derived;
  const lanes = useMemo(() => assignLanes(events, p.duration, 0.18), [events, p.duration]);
  const shift = useMemo(() => comparison && comparisonValid ? shiftDating(comparison) : null, [comparison, comparisonValid]);
  const [hover, setHover] = useState<number | null>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<HTMLUListElement>(null);
  const [fade, setFade] = useState({ start: false, end: false });
  const activeTime = events.reduce<number | undefined>((time, event) => event.t <= p.t ? event.t : time, undefined);
  // Indicio de desborde: máscara de desvanecido solo en el borde donde hay más chips.
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const measure = () => {
      const start = el.scrollLeft > 1, end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setFade((f) => (f.start === start && f.end === end ? f : { start, end }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => { el.removeEventListener("scroll", measure); ro?.disconnect(); };
  }, [events.length, status]);
  // El chip activo se mantiene a la vista (desplazamiento horizontal propio: no mueve la página).
  useEffect(() => {
    const el = chipsRef.current;
    const chip = el?.querySelector<HTMLElement>('[data-active="true"]');
    if (!el || !chip) return;
    const pad = 24, left = chip.offsetLeft - el.offsetLeft, right = left + chip.offsetWidth;
    const target = left - pad < el.scrollLeft ? left - pad : right + pad > el.scrollLeft + el.clientWidth ? right + pad - el.clientWidth : null;
    if (target !== null) el.scrollTo({ left: Math.max(0, target), behavior: p.reducedMotion ? "auto" : "smooth" });
  }, [activeTime, p.reducedMotion]);
  if (status === "idle") {
    return <div className="text-body text-ink-muted"><p className="rounded-control border border-dashed border-line-strong px-3 py-2">Ejecuta una simulación para activar la línea de tiempo</p></div>;
  }
  if (status === "static") {
    return <div className="text-body"><p className="text-warning">Esta carga no graba línea de tiempo (solo la carga media): el mapa muestra la cola máxima de cada tramo, no un instante.</p></div>;
  }
  const times = comparison?.base.timeline.map((x) => x.time_s) ?? [];
  const step = sampleStep(comparison?.base.dt_s, times);
  const eventTimes = events.map((e) => e.t);
  const active = events.filter((e) => e.t === activeTime);
  const summary = comparison ? instantSummary(comparison, p.t) : null;
  const horizonS = comparison?.base.horizon_s ?? p.duration;
  const pause = () => { if (p.playing) p.toggle(); };
  const jump = (dir: 1 | -1) => { const target = jumpToEvent(eventTimes, p.t, dir); if (target !== undefined) { pause(); p.seek(target); } };

  const onSliderKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const target = sliderKeyTarget(e.key, p.t, p.duration, step);
    if (target === undefined) return;
    e.preventDefault();
    pause();
    p.seek(target);
  };
  const onGroupKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const onSlider = e.target === sliderRef.current;
    if (e.key === "k" || e.key === "K" || (e.key === " " && onSlider)) { e.preventDefault(); p.toggle(); }
    else if (e.key === "[") { e.preventDefault(); jump(-1); }
    else if (e.key === "]") { e.preventDefault(); jump(1); }
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width > 0) setHover(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * p.duration);
  };
  // Texto asistivo derivado de la muestra vigente (no del reloj continuo) y fijo mientras reproduce: un cambio por cuadro saturaría al lector de pantalla.
  const sampleT = comparison ? pointAt(comparison.base.timeline, p.t)?.time_s ?? 0 : p.t;
  const valueText = p.playing ? "Reproduciendo" : `muestra t=${fmt(sampleT, 0)} s de ${fmt(p.duration, 0)} s${active.length ? ` · ${active[0].title}` : ""}`;
  const btn = `flex min-h-8 items-center justify-center rounded-control border border-line-strong bg-surface-elevated px-2 text-ink hover:bg-surface-hover disabled:opacity-50 ${FOCUS}`;

  return (
    <div role="group" aria-label="Reproductor de la simulación" aria-describedby="flow-player-keys" onKeyDown={onGroupKey}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 text-body text-ink-muted">
      <button type="button" onClick={p.toggle} aria-pressed={p.playing} aria-label={p.playing ? "Pausar" : "Reproducir"}
        className={`flex min-h-8 min-w-8 items-center justify-center rounded-control bg-accent text-accent-ink hover:opacity-90 ${FOCUS}`}>
        <span aria-hidden>{p.playing ? "⏸" : "▶"}</span>
      </button>
      <button type="button" className={btn} onClick={() => jump(-1)} disabled={jumpToEvent(eventTimes, p.t, -1) === undefined} aria-label="Hito anterior">◀ Hito</button>
      <button type="button" className={btn} onClick={() => jump(1)} disabled={jumpToEvent(eventTimes, p.t, 1) === undefined} aria-label="Hito siguiente">Hito ▶</button>
      <div role="group" aria-label="Velocidad de reproducción" className="seg">
        {([1, 2, 4] as PlaybackSpeed[]).map((s) => (
          <button key={s} type="button" aria-pressed={p.speed === s} onClick={() => p.setSpeed(s)}>{s}×</button>
        ))}
      </div>
      <span className="label w-56 shrink-0 text-ink tabular-nums">t={fmt(p.t, 0)} s de {fmt(horizonS, 0)} s <span className="text-ink-subtle">· modelo</span></span>

      <div className="w-full px-4" role="group" aria-label="Hitos de la simulación">
        <div className="relative" style={{ height: 44 }}
          onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)}>
          <input ref={sliderRef} type="range" min={0} max={p.duration} step="any" value={p.t} onChange={(e) => p.seek(Number(e.target.value))} onKeyDown={onSliderKey}
            className={`absolute -inset-x-2 bottom-5 h-8 w-[calc(100%+1rem)] cursor-pointer appearance-none bg-transparent ${FOCUS} [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[var(--control-track,var(--border-strong))] [&::-webkit-slider-thumb]:-mt-1.5 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[var(--control-track,var(--border-strong))] [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-accent`}
            aria-label="Instante de la simulación" aria-valuetext={valueText} />
          {events.map((event, i) => (
            <span key={event.id} aria-hidden className={`absolute bottom-[1.875rem] z-0 h-3 w-0.5 -translate-x-1/2 rounded-full ${event.t === activeTime ? "bg-accent" : "bg-line-strong"}`} style={{ left: `${lanes[i].fraction * 100}%` }} />
          ))}
          <div className="absolute inset-x-0 bottom-0 h-5 text-micro text-ink-subtle tabular-nums" aria-hidden>
            {hover !== null && <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(hover / Math.max(1, p.duration)) * 100}%` }}>Vista previa: t={fmt(hover, 0)} s</span>}
          </div>
        </div>
        <ul ref={chipsRef} aria-label="Hitos (en orden de tiempo)" className="-mx-1 mt-1 flex gap-1.5 overflow-x-auto px-1 pb-1.5"
          style={fade.start || fade.end ? { maskImage: `linear-gradient(to right, ${fade.start ? "transparent, #000 1.5rem" : "#000, #000"}, ${fade.end ? "#000 calc(100% - 1.5rem), transparent" : "#000, #000"})`, WebkitMaskImage: `linear-gradient(to right, ${fade.start ? "transparent, #000 1.5rem" : "#000, #000"}, ${fade.end ? "#000 calc(100% - 1.5rem), transparent" : "#000, #000"})` } : undefined}>
          {events.map((event) => {
            const Icon = iconOf(event);
            const isActive = event.t === activeTime;
            const selected = selectedEventId === event.id;
            const related = !!relatedEventIds?.has(event.id);
            const label = `${event.title} · t=${fmt(event.t, 0)} s${related ? " · afecta al tramo seleccionado" : ""}`;
            return (
              <li key={event.id} data-active={isActive} className="shrink-0">
                <HelpTip label={label} text={<><strong>{label}</strong><br />{event.detail}</>}
                  onActivate={() => { pause(); p.seek(event.t); onSelectEvent?.(selected ? null : event.id); }} pressed={isActive}
                  className={`flex h-6 items-center gap-1 whitespace-nowrap rounded-control border px-1.5 text-micro shadow-sm ${FOCUS} ${isActive ? "border-accent bg-accent text-accent-ink" : "border-line-strong bg-surface-elevated text-ink hover:border-accent"} ${selected ? "ring-2 ring-[var(--focus-ring,var(--accent))]" : ""} ${related ? "!border-2 !border-dashed !border-ink" : ""}`}>
                  {related && <span aria-hidden className="inline-block size-1.5 rounded-full bg-current" />}
                  <Icon width={13} height={13} aria-hidden /><span>{event.label}</span>
                </HelpTip>
              </li>
            );
          })}
        </ul>
      </div>
      <details className="w-full text-meta text-ink-subtle">
        <summary className="label w-fit cursor-pointer text-ink-muted hover:text-ink">Atajos del deslizador</summary>
        <p id="flow-player-keys" className="mt-1">
          ← → = {fmt(step, 0)} s (1 muestra) · Re Pág / Av Pág = {PAGE_STEP_S} s · Inicio / Fin · K o Espacio = ▶/⏸ · [ ] = hito anterior/siguiente.
        </p>
      </details>
      {(!comparisonValid || shift?.kind === "no-fechable") && (
        <div className="w-full space-y-1">
          {!comparisonValid && <p className="text-warning">Comparación no válida: sin hitos comparativos (traslado y brecha). Se muestran solo hitos de cada corrida.</p>}
          {shift?.kind === "no-fechable" && (
            <details className="text-warning">
              <summary className="cursor-pointer">El modelo no fecha el traslado. <span className="underline underline-offset-2">Detalle</span></summary>
              <p className="mt-0.5 text-meta">{shift.note}</p>
            </details>
          )}
        </div>
      )}

      <details className="w-full border-t border-line pt-2">
        <summary className="label w-fit cursor-pointer text-ink-muted hover:text-ink">Resumen del instante, ligado al reloj</summary>
        <div className="mt-1.5 space-y-1.5">
          <p className="text-meta text-ink-subtle">Qué es una cola desbordada <HelpTip label="derrame o spillback" text={GLOSSARY.spillback} /></p>
          <div className="space-y-0.5 text-ink">
            {summary?.map((r) => (
              <p key={r.label}>
                <strong className="font-semibold">{r.label}</strong>
                <span className="sr-only">: </span>
                <span aria-hidden> · </span>
                {r.sampleTimeS === undefined ? "sin muestra aún" : `en t=${fmt(r.sampleTimeS, 0)} s, ${r.networkQueueVeh} veh en cola en la red, ${r.completedSoFar} de ${r.requested} viajes completados hasta ahora y ${r.spillbackLinks === 1 ? "1 tramo con la cola desbordada" : `${r.spillbackLinks} tramos con la cola desbordada`}.`}
              </p>
            ))}
          </div>
          <div className="space-y-1">
            {active.map((event) => <p key={event.id}><strong>{event.title}</strong> · {event.detail}</p>)}
          </div>
          <p className="text-meta text-ink-subtle">Tablas, deltas y veredicto de esta página son del horizonte completo ({fmt(horizonS, 0)} s) y no cambian con el reloj.</p>
        </div>
      </details>
      {p.reducedMotion && <span className="text-ink-subtle">Movimiento reducido: sin partículas ni pulso, solo color y contorno.</span>}
    </div>
  );
}

/** Selector accesible de tramo (select nativo) para elegir sin mapa. */
export function LinkPicker({ network, value, onChange }: { network: Network; value: string | null; onChange: (id: string | null) => void }) {
  return (
    <label className="flex items-center gap-2 text-body text-ink-muted">
      <span className="label text-ink">Tramo</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}
        className={`min-h-8 rounded-control border border-line-strong bg-surface-elevated px-2 text-ink ${FOCUS}`}>
        <option value="">Ninguno</option>
        {network.links.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
    </label>
  );
}

/** Ficha del instante del tramo seleccionado: estado del reloj, alerta de horizonte y máximos, cada uno rotulado. */
export function LinkSheetView({ comparison, link, t }: { comparison: ComparisonResult; link: Link; t: number }) {
  const s = linkSheet(comparison, link, t);
  return (
    <div aria-label={`Ficha del tramo ${link.name}`} className="min-h-[7rem] rounded-panel border border-line bg-surface-sunken px-3 py-2 text-body text-ink">
      <p className="font-semibold">{link.name}</p>
      {s.runs.map((r) => (
        <p key={r.label}>
          {r.label} · {r.state
            ? <>Estado en t={fmt(t, 0)} s: <strong>{LEVEL_LABEL[r.state.level]}</strong> (muestra t={fmt(r.state.sampleTimeS, 0)} s: {fmt(r.state.queueVeh, 0)}/{fmt(r.state.storageVeh, 0)} veh)</>
            : "sin muestra aún"}
          {r.maxQueueVeh !== undefined && <span className="text-ink-muted"> · Máximo de la corrida (horizonte completo): {fmt(r.maxQueueVeh, 0)} veh</span>}
        </p>
      ))}
      <p className="text-ink-muted">{s.alert ? <><strong className="text-ink">Alerta en el horizonte (máximos de la corrida)</strong>: {horizonAlertText(s.alert)}</> : "Sin alerta en el horizonte para este tramo."}</p>
    </div>
  );
}
