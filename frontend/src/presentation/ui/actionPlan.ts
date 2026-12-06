export interface BarAction { key: string; label: string; onClick: () => void; disabled?: boolean; busy?: boolean; title?: string }

/**
 * Pie de acciones: un único primario; un secundario único se muestra en línea; dos o más van al menú «Más acciones».
 * Devuelve qué se pinta en línea y qué queda en el menú (función pura, probable sin DOM).
 */
export function planBar(more: BarAction[]): { inline: BarAction | null; menu: BarAction[] } {
  if (more.length === 0) return { inline: null, menu: [] };
  if (more.length === 1) return { inline: more[0], menu: [] };
  return { inline: null, menu: more };
}
