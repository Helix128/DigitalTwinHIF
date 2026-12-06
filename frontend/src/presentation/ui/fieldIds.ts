export interface FieldIds { inputId: string; hintId: string | undefined; errorId: string | undefined; describedBy: string | undefined }

/** Ids y aria-describedby de un campo: la ayuda y el error se anuncian solo si existen. */
export function fieldIds(id: string, hint: boolean, error: boolean): FieldIds {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return { inputId: id, hintId, errorId, describedBy };
}
