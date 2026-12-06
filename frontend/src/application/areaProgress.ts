/** Texto honesto de espera: el backend no informa etapas, solo medimos el tiempo transcurrido real. */
export const AREA_STEPS = [
  "Descargar calles, semáforos y paraderos de OpenStreetMap",
  "Armar la red simulable y las capas del mapa",
];

export function elapsedLabel(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r === 0 ? `${m} min` : `${m} min ${r} s`;
}

export function areaWaitText(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  if (s < 5) return "Recién empezamos. No sabemos cuánto tardará: depende del tamaño de la zona.";
  return `Lleva ${elapsedLabel(s)}. El tiempo varía según el tamaño de la zona; puedes esperar o cancelar.`;
}
