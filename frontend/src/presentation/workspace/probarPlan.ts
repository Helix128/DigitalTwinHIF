export type ProbarAction = "simDefault" | "demo" | "draft" | "simDraft" | "refineOpen" | "refine";
export interface ProbarState { caseReady: boolean; hasText: boolean; hasDraft: boolean; confirmed: boolean; hasResult: boolean; refining: boolean; refineText: string }
export interface ProbarPlan { primary: ProbarAction; primaryDisabled: boolean; more: ProbarAction[] }

/** Una sola acción primaria por estado de «Probar»; las demás van a «Más acciones». Función pura. */
export function planProbar(s: ProbarState): ProbarPlan {
  const canRefine = s.caseReady && (s.hasResult || s.hasDraft);
  if (s.refining) return { primary: "refine", primaryDisabled: !s.refineText.trim(), more: ["simDefault"] };
  if (s.hasDraft) return { primary: "simDraft", primaryDisabled: !s.confirmed, more: ["simDefault", "demo", ...(canRefine ? ["refineOpen" as const] : [])] };
  if (s.hasText) return { primary: "draft", primaryDisabled: !s.caseReady, more: ["simDefault", "demo"] };
  return { primary: "simDefault", primaryDisabled: !s.caseReady, more: ["demo", ...(canRefine ? ["refineOpen" as const] : [])] };
}
