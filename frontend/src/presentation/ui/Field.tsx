import { useId, type ReactNode } from "react";
import { fieldIds, type FieldIds } from "./fieldIds";

/** Campo de formulario: etiqueta, ayuda y error enlazados por id. El control recibe `id`, `aria-describedby` y `aria-invalid`. */
export function Field({ label, hint, error, children, className = "" }: {
  label: ReactNode; hint?: ReactNode; error?: string | null;
  children: (a: { id: string; "aria-describedby": string | undefined; "aria-invalid": true | undefined }, ids: FieldIds) => ReactNode;
  className?: string;
}) {
  const id = useId();
  const ids = fieldIds(id, !!hint, !!error);
  return (
    <div className={className}>
      <label htmlFor={id} className="label block text-body font-semibold text-ink">{label}</label>
      {hint && <p id={ids.hintId} className="text-meta text-ink-subtle">{hint}</p>}
      <div className="mt-1">{children({ id, "aria-describedby": ids.describedBy, "aria-invalid": error ? true : undefined }, ids)}</div>
      {error && <p id={ids.errorId} role="alert" className="mt-1 text-meta text-negative">{error}</p>}
    </div>
  );
}
