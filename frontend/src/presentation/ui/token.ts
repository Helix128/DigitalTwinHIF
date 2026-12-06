/** Lee un token CSS de index.css (gráficos SVG): cambiar la marca no exige tocar los componentes. */
export const token = (name: string, fallback = "currentColor") => {
  if (typeof window === "undefined") return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
};
