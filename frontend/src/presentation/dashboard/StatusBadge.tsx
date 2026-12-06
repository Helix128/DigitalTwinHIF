import type { DataStatus } from "../../domain/types";
import { STATUS_STYLE } from "../../application/labels";
import { STATUS_HELP } from "../../application/glossary";
import { TipWrap } from "../ui/HelpTip";

/**
 * Etiqueta de procedencia del dato (observado / publicado / estimado / supuesto).
 * Al pasar el mouse explica qué significa; `focusable` la vuelve parada de teclado (se usa en las convenciones).
 */
export function StatusBadge({ status, focusable = false }: { status: DataStatus; focusable?: boolean }) {
  return (
    <TipWrap text={STATUS_HELP[status]} focusable={focusable}>
      <span className={`label inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 text-2xs font-semibold ${STATUS_STYLE[status]}`}>
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
        {status}
      </span>
    </TipWrap>
  );
}
