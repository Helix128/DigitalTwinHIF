/** Teclado del deslizador temporal (patrón W3C Slider, hallazgo #9). Puro: devuelve el nuevo t o undefined si la tecla no aplica. */
export const PAGE_STEP_S = 60;

/** Paso de una muestra: dt declarado por la corrida o, si falta, la separación media de las muestras. */
export function sampleStep(dtS: number | undefined, times: number[]): number {
  if (dtS && dtS > 0) return dtS;
  return times.length > 1 ? (times[times.length - 1] - times[0]) / (times.length - 1) : 1;
}

export function sliderKeyTarget(key: string, t: number, duration: number, step: number): number | undefined {
  const clamp = (v: number) => Math.min(Math.max(0, v), duration);
  switch (key) {
    case "ArrowRight": case "ArrowUp": return clamp(t + step);
    case "ArrowLeft": case "ArrowDown": return clamp(t - step);
    case "PageUp": return clamp(t + PAGE_STEP_S);
    case "PageDown": return clamp(t - PAGE_STEP_S);
    case "Home": return 0;
    case "End": return duration;
    default: return undefined;
  }
}

/** Salto al hito siguiente/anterior respecto de t (undefined si no hay). */
export function jumpToEvent(times: number[], t: number, dir: 1 | -1): number | undefined {
  const eps = 1e-6;
  const sorted = [...new Set(times)].sort((a, b) => a - b);
  return dir > 0 ? sorted.find((x) => x > t + eps) : [...sorted].reverse().find((x) => x < t - eps);
}
