import { useState } from "react";
import { GLOSSARY } from "../../application/glossary";
import { HelpTip } from "../ui/HelpTip";
import { LoadingBanner, Spinner } from "../ui/Loading";
import type { CaseDetail, OptimizeOptions, OptimizeResult } from "../../domain/types";

const OBJ: { v: OptimizeOptions["objective"]; label: string }[] = [{ v: "veh_delay", label: "Priorizar autos" }, { v: "person_delay", label: "Priorizar personas" }];
const SAT: { v: number; label: string }[] = [{ v: 0.7, label: "70 %" }, { v: 0.85, label: "85 %" }, { v: 0.95, label: "95 %" }];

interface PlanPhase { id: string; name: string; green_s: number }
interface BasePlan { intersection_id: string; offset_s: number; phases: PlanPhase[] }

/** Cambios del plan en frases: «Verde de Av. X: 42 → 48 s». Solo cambios reales respecto del plan base. */
export function planSentences(detail: CaseDetail, r: OptimizeResult): string[] {
  const plans = detail.base_plans as BasePlan[];
  const out: string[] = [];
  for (const o of r.best_proposal.signal_overrides) {
    const ph = plans.find((p) => p.intersection_id === o.intersection_id)?.phases.find((x) => x.id === o.phase_id);
    if (!ph || ph.green_s === o.green_s) continue;
    out.push(`${ph.name}: ${ph.green_s} → ${o.green_s} s`);
  }
  for (const [iid, off] of Object.entries(r.best_proposal.offset_overrides)) {
    const base = plans.find((p) => p.intersection_id === iid)?.offset_s;
    const name = detail.network.intersections.find((i) => i.id === iid)?.name ?? iid;
    if (base !== off) out.push(`Desfase en ${name}: ${base ?? "?"} → ${off} s`);
  }
  return out;
}

interface Props {
  detail: CaseDetail | null; running: boolean; simulating: boolean; result: OptimizeResult | null;
  onRun: (o: OptimizeOptions) => void;
}

/** Acción secundaria: busca un reparto de verdes sin trasladar la fila. El plan es una propuesta, no una medida aprobada. */
export function OptimizerPanel(p: Props) {
  const [objective, setObjective] = useState<OptimizeOptions["objective"]>("veh_delay");
  const [sat, setSat] = useState(0.85);
  const r = p.result;
  return (
    <section aria-label="Optimizador de semáforos" className="border-t border-line pt-4">
      <p className="label text-[0.9375rem] font-semibold text-ink">o deja que el modelo busque</p>
      <p className="mt-1 text-[0.8125rem] text-ink-muted">Prueba muchos repartos de verde y se queda con el que más baja la demora sin que la fila se devuelva al cruce anterior.</p>
      <button type="button" className="btn btn-secondary mt-2.5 w-full" disabled={!p.detail || p.running || p.simulating} aria-busy={p.running}
        onClick={() => p.onRun({ objective, max_transversal_saturation: sat })}>
        {p.running && <Spinner />}
        {p.running ? "Buscando…" : "Buscar el mejor plan de semáforos"}
      </button>
      <div aria-live="polite">
        {p.running && <LoadingBanner compact className="mt-2" title="Optimizando reparto de verdes…" detail="Probando escenarios con exactamente los mismos viajes." />}
      </div>
      <details className="mt-2 text-[0.8125rem]">
        <summary className="cursor-pointer text-ink-muted">Opciones de búsqueda</summary>
        <fieldset className="mt-2">
          <legend className="label text-[0.8125rem] font-semibold text-ink">¿Qué priorizar?</legend>
          <div className="seg mt-1">{OBJ.map((o) => <button key={o.v} type="button" aria-pressed={objective === o.v} className={objective === o.v ? "is-active" : ""} onClick={() => setObjective(o.v)}>{o.label}</button>)}</div>
        </fieldset>
        <fieldset className="mt-2">
          <legend className="label text-[0.8125rem] font-semibold text-ink">Saturación transversal <HelpTip label="saturación transversal" text={GLOSSARY.saturation} /></legend>
          <p className="mt-1 text-ink-muted">Límite de ocupación: porcentaje de la capacidad de almacenamiento del tramo que ocupa la cola máxima.</p>
          <div className="seg mt-1">{SAT.map((o) => <button key={o.v} type="button" aria-pressed={sat === o.v} className={sat === o.v ? "is-active" : ""} onClick={() => setSat(o.v)}>{o.label}</button>)}</div>
        </fieldset>
      </details>
      <p className="mt-2 text-[0.8125rem] text-ink-muted">Términos del plan: verde efectivo <HelpTip label="verde efectivo" text={GLOSSARY.effectiveGreen} /> · desfase (offset) <HelpTip label="desfase" text={GLOSSARY.offset} /> · flujo de saturación <HelpTip label="flujo de saturación" text={GLOSSARY.saturationFlow} /></p>
      {r && p.detail && (
        <div className="mt-3 space-y-2 border-l-2 border-accent bg-surface-sunken px-3 py-2.5 text-[0.8125rem]">
          <p className="label inline-block rounded-control bg-warning-soft px-1.5 text-[0.75rem] font-semibold text-warning">Propuesta del optimizador, no aprobada</p>
          {r.feasible ? (
            <>
              <p className="font-semibold text-ink">Plan encontrado tras {r.iterations_evaluated} pruebas</p>
              <ul className="list-disc pl-5 text-ink-muted">
                {planSentences(p.detail, r).map((t) => <li key={t}>{t}</li>)}
              </ul>
              {planSentences(p.detail, r).length === 0 && <p className="text-ink-muted">El plan actual ya era el mejor que encontré.</p>}
            </>
          ) : (
            <>
              <p className="font-semibold text-negative">Ningún reparto de verdes evita que la fila llegue a la esquina anterior con esta carga: es un límite físico de la calle.</p>
              <p className="text-ink-muted">Abajo se muestra el mejor compromiso que encontré tras {r.iterations_evaluated} pruebas, tal cual: la fila sigue devolviéndose.</p>
              <ul className="list-disc pl-5 text-ink-muted">{planSentences(p.detail, r).map((t) => <li key={t}>{t}</li>)}</ul>
            </>
          )}
          <p className="text-ink-subtle">Cifras estimadas por el simulador sobre demanda supuesta, para la carga que estabas mirando.</p>
        </div>
      )}
    </section>
  );
}
