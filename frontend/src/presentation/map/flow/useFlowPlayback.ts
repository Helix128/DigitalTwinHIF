import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { PLAYBACK_SECONDS } from "./model";

export type PlaybackSpeed = 1 | 2 | 4;
export interface FlowPlayback {
  /** Tiempo simulado continuo (s), 0…duration. */
  t: number; duration: number; playing: boolean; speed: PlaybackSpeed; reducedMotion: boolean;
  seek: (t: number) => void; toggle: () => void; setSpeed: (s: PlaybackSpeed) => void;
}

export function usePrefersReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const on = () => setR(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return r;
}

const FRAME_MS = 1000 / 30;

/**
 * Reloj de reproducción: tiempo float en segundos simulados, ▶/⏸, 1×/2×/4× (1× = línea completa en ~24 s reales).
 * El estado React se confirma a ≤30 fps; se pausa solo si el documento está oculto o `observeRef` sale del viewport.
 * Reinicia en 0 y reproduce (salvo reduced-motion) cuando cambia `resetKey` (nueva simulación).
 */
export function useFlowPlayback(duration: number, resetKey: unknown, observeRef?: RefObject<Element | null>): FlowPlayback {
  const reduced = usePrefersReducedMotion();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const tRef = useRef(0);
  const inView = useRef(true);

  useEffect(() => { tRef.current = 0; setT(0); setPlaying(duration > 0 && !reduced); }, [resetKey, duration, reduced]);

  useEffect(() => {
    const el = observeRef?.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { inView.current = e.isIntersecting; });
    io.observe(el);
    return () => io.disconnect();
  }, [observeRef]);

  useEffect(() => {
    if (!playing || duration <= 0) return;
    let raf = 0, last = performance.now(), committed = last;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (document.hidden || !inView.current) { last = committed = now; return; }
      const dt = (now - last) / 1000;
      last = now;
      tRef.current = (tRef.current + dt * speed * (duration / PLAYBACK_SECONDS)) % duration;
      if (now - committed >= FRAME_MS) { committed = now; setT(tRef.current); }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  const seek = useCallback((v: number) => { const c = Math.min(Math.max(0, v), duration); tRef.current = c; setT(c); }, [duration]);
  const toggle = useCallback(() => setPlaying((p) => !p), []);
  return { t: Math.min(t, duration), duration, playing, speed, reducedMotion: reduced, seek, toggle, setSpeed };
}
