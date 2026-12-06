import { useCallback, useEffect, useState } from "react";
import { effectiveLayout, loadLayout, saveLayout, type KV, type PanelLayout } from "./panelLayout";

const store = (): KV | null => { try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; } };
const width = () => (typeof window !== "undefined" ? window.innerWidth : 1440);

/** Estado persistente de paneles. `layout` es el efectivo para la ventana actual; lo guardado no se reduce al achicar. */
export function usePanelLayout() {
  const [stored, setStored] = useState<PanelLayout>(() => loadLayout(store()));
  const [viewport, setViewport] = useState(width);
  useEffect(() => {
    const on = () => setViewport(width());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  useEffect(() => { saveLayout(store(), stored); }, [stored]);
  const update = useCallback((fn: (l: PanelLayout) => PanelLayout) => setStored(fn), []);
  return { layout: effectiveLayout(stored, viewport), stored, viewport, update };
}
