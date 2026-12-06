/** Copy de «Usar esta opción» y «Quitar». Una opción es una propuesta simulada, nunca una medida aprobada. */
export const optionsUseCopy = {
  use: "Usar esta opción",
  using: "Cargando opción…",
  note: "Se carga como propuesta en la mesa y se vuelve a simular con los mismos viajes. No es una medida aprobada; puedes quitarla. Si el estudio es de solo lectura, se crea una copia para ti.",
  useAria: (name: string) => `Usar la opción ${name}`,
  done: "Cargada. Mira el resultado en la mesa; puedes quitarla desde «Ya ajustados».",
  failed: "No se pudo cargar la opción. Revisa el aviso y vuelve a intentarlo.",
  busyOther: "Espera a que termine la simulación en curso.",
  remove: "Quitar",
  removing: "Quitando…",
  removeAria: (name: string) => `Quitar el ajuste: ${name}`,
  removeHelp: "Quita este ajuste y vuelve a simular con el valor del caso base.",
};
