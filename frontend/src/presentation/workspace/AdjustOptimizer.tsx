import { useState } from "react";
import { GLOSSARY } from "../../application/glossary";
import { planSentences } from "../../application/adjustModel";
import type { CaseDetail, OptimizeOptions, OptimizeResult } from "../../domain/types";
import { copy } from "../copy/workspace";
import { Button } from "../ui/Button";
import { HelpTip } from "../ui/HelpTip";
import { LoadingBanner } from "../ui/Loading";
import { Section } from "../ui/Section";

const OBJ = ["veh_delay", "person_delay"] as const;
const SAT = [0.7, 0.85, 0.95];
const t = copy.ajustar.optimizer;

/** Acción contextual de «Intersecciones»: busca un reparto de verdes. Opciones visibles; el plan es una propuesta, no una medida aprobada. */
export function AdjustOptimizer({ detail, running, simulating, result, onRun }: {
  detail: CaseDetail; running: boolean; simulating: boolean; result: OptimizeResult | null; onRun: (o: OptimizeOptions) => void;
}) {
  const [objective, setObjective] = useState<OptimizeOptions["objective"]>("veh_delay");
  const [sat, setSat] = useState(0.85);
  const lines = result ? planSentences(detail, result) : [];
  return (
    <Section title={t.title} help={t.help} className="mb-3">
      <div className="space-y-2.5">
        <fieldset>
          <legend className="label text-body font-semibold text-ink">{t.objective}</legend>
          <div className="seg mt-1">{OBJ.map((o) => <button key={o} type="button" aria-pressed={objective === o} className={objective === o ? "is-active" : ""} onClick={() => setObjective(o)}>{t.objectives[o]}</button>)}</div>
        </fieldset>
        <fieldset>
          <legend className="label text-body font-semibold text-ink">{t.saturation} <HelpTip label="saturación transversal" text={GLOSSARY.saturation} /></legend>
          <p className="text-meta text-ink-subtle">{t.saturationHelp}</p>
          <div className="seg mt-1">{SAT.map((o) => <button key={o} type="button" aria-pressed={sat === o} className={sat === o ? "is-active" : ""} onClick={() => setSat(o)}>{Math.round(o * 100)} %</button>)}</div>
        </fieldset>
        <Button variant="secondary" size="sm" busy={running} disabled={simulating} onClick={() => onRun({ objective, max_transversal_saturation: sat })}>{running ? t.running : t.run}</Button>
        <div aria-live="polite">{running && <LoadingBanner compact title={t.runningTitle} detail={t.runningDetail} />}</div>
        {result && !running && (
          <div className="space-y-1.5 border-l-2 border-accent bg-surface-sunken px-3 py-2 text-body">
            <p className="label inline-block rounded-control bg-warning-soft px-1.5 text-meta font-semibold text-warning">{t.resultBadge}</p>
            {result.feasible
              ? <p className="font-semibold text-ink">{t.found(result.iterations_evaluated)}</p>
              : <><p className="font-semibold text-negative">{t.infeasible}</p><p className="text-ink-muted">{t.infeasibleDetail(result.iterations_evaluated)}</p></>}
            {lines.length > 0 ? <ul className="list-disc pl-5 text-ink-muted">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
              : result.feasible && <p className="text-ink-muted">{t.alreadyBest}</p>}
            <p className="text-meta text-ink-subtle">{t.note}</p>
          </div>
        )}
      </div>
    </Section>
  );
}
