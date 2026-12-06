/** Formato legible de registros de evidencia (pestaña Fuentes). Puro. */

const VIA: Record<string, string> = {
  direct: "descarga directa", croma: "Croma", firecrawl: "lectura web", cache: "copia guardada", cached: "copia guardada",
};

/** «Obtenido 2026-05-12 (descarga directa)»: traduce el método y deja solo la fecha. */
export function obtainedLabel(fetchedAt: string, via: string): string {
  const date = fetchedAt.slice(0, 10);
  const how = VIA[via.trim().toLowerCase()];
  return `Obtenido ${date}${how ? ` (${how})` : ""}`;
}

const MONEY = /US\$|USD|MUSD|millones?/i;

/**
 * Cifra y unidad sin duplicar: si el valor ya trae el monto («hasta US$35 millones estimados») no se repite «MUSD»;
 * si no lo trae, «MUSD» se escribe «millones de US$».
 */
export function evidenceFigure(value: string, unit: string): { value: string; unit: string } {
  const u = unit.trim();
  if (!/MUSD/i.test(u)) return { value, unit: u };
  if (MONEY.test(value)) {
    const rest = u.replace(/\s*\/?\s*MUSD\b/i, "").replace(/^\s*\/\s*/, "").trim();
    return { value, unit: rest };
  }
  return { value, unit: u.replace(/MUSD\b/i, "millones de US$") };
}
