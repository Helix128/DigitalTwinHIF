/** Navegación por teclado del patrón W3C Tabs (activación automática). Puro.
 *  En listas horizontales solo responden Izquierda/Derecha (+Home/End): Arriba/Abajo quedan para el desplazamiento de la página. */
export function nextTabIndex(key: string, current: number, count: number, orientation: "horizontal" | "vertical" = "horizontal"): number | null {
  if (count <= 0) return null;
  const next = orientation === "horizontal" ? "ArrowRight" : "ArrowDown";
  const prev = orientation === "horizontal" ? "ArrowLeft" : "ArrowUp";
  switch (key) {
    case next: return (current + 1) % count;
    case prev: return (current - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}
