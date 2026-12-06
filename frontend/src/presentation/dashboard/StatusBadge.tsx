import type { DataStatus } from "../../domain/types";
import { STATUS_STYLE } from "../../application/labels";
import { STATUS_HELP } from "../../application/glossary";
import { TipWrap } from "../ui/HelpTip";
import { PROVENANCE_LABEL } from "../ui/provenance";

/**
 * Etiqueta de procedencia del dato (observado / publicado / estimado / supuesto).
 * Siempre muestra el texto de la procedencia además del color. Al pasar el mouse explica su significado;
 * `focusable` la vuelve parada de teclado (se usa en las convenciones).
 */
export function StatusBadge({ status, focusable = true }: { status: DataStatus; focusable?: boolean }) {
  const label = PROVENANCE_LABEL[status];
  return (
    <TipWrap text={STATUS_HELP[status]} focusable={focusable} srLabel={`Procedencia: ${label}`}>
      <span className={`label inline-flex items-center gap-1 whitespace-nowrap rounded-control border px-1.5 text-micro font-semibold ${STATUS_STYLE[status]}`}>
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" />
        {label}
      </span>
    </TipWrap>
  );
}
