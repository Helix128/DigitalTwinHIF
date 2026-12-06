import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../infrastructure/api/client";
import type { DecisionBrief } from "../../domain/decisionBrief";
import type { OptionsEvaluation } from "../../domain/options";

type Slot = { ev: OptionsEvaluation; brief: DecisionBrief | null; error: string | null; loading: boolean };

/** Resumen de decisión sobre la MISMA evaluación en pantalla (no re-simula). Un resultado viejo nunca se muestra sobre otra evaluación. */
export function useDecisionBrief(evaluation: OptionsEvaluation | null) {
  const [slot, setSlot] = useState<Slot | null>(null);
  const ctl = useRef<AbortController | null>(null);

  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => { ctl.current?.abort(); ctl.current = null; setSlot(null); }, [evaluation]);

  const ask = useCallback(() => {
    if (!evaluation) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setSlot({ ev: evaluation, brief: null, error: null, loading: true });
    api.decisionBrief(evaluation, c.signal)
      .then((brief) => { if (!c.signal.aborted) setSlot({ ev: evaluation, brief, error: null, loading: false }); })
      .catch((e: unknown) => {
        if (c.signal.aborted) return;
        setSlot({ ev: evaluation, brief: null, error: e instanceof Error && e.message ? e.message : "No se pudo preparar el resumen. Inténtalo de nuevo.", loading: false });
      });
  }, [evaluation]);

  const cur = slot && slot.ev === evaluation ? slot : null;
  return { ask, loading: !!cur?.loading, error: cur?.error ?? null, brief: cur?.brief ?? null };
}
