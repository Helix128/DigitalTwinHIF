/**
 * Política de atajos globales de un carácter (WCAG 2.1.4, hallazgo #9). Puro.
 * Se pueden desactivar (`enabled`) y se ignoran con foco en campos, diálogos o asistente abierto.
 */
export interface KeyContext {
  key: string; ctrl: boolean; meta: boolean; alt: boolean; repeat: boolean; defaultPrevented: boolean;
  tag: string; editable: boolean; inDialog: boolean;
  enabled: boolean; dialogOpen: boolean;
}
export type Shortcut = "toggle-left" | "toggle-right" | "toggle-focus";

const FIELD = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export function shortcutFor(c: KeyContext): Shortcut | null {
  if (!c.enabled || c.dialogOpen || c.inDialog || c.defaultPrevented || c.repeat) return null;
  if (c.ctrl || c.meta || c.alt) return null;
  if (FIELD.has(c.tag.toUpperCase()) || c.editable) return null;
  if (c.key === "[") return "toggle-left";
  if (c.key === "]") return "toggle-right";
  if (c.key === "f" || c.key === "F") return "toggle-focus";
  return null;
}

export const SHORTCUTS_KEY = "remus.shortcuts.v1";
