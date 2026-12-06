import { useEffect, useMemo, useRef, useState } from "react";
import { droppedAxes, orderOptions, parseWeights, WEIGHT_KEYS } from "../../application/optionsModel";
import { adjustmentsFromOption } from "../../application/optionUse";
import type { OptionCandidate, OptionsEvaluation, WeightKey } from "../../domain/options";
import type { CaseDetail } from "../../domain/types";
import type { Accepted } from "../../application/ports";
import { optionsApi } from "../../infrastructure/api/options";
import { optionsCopy as t } from "../copy/options";
import { optionsUseCopy as u } from "../copy/optionsUse";
import { ActionBar } from "../ui/ActionBar";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { LoadingBanner } from "../ui/Loading";
import { Section } from "../ui/Section";
import { CriterionRow, OptionCard, type OptionUse } from "./OptionCard";
import { OptionsReferences } from "./OptionsReferences";
import { DecisionBriefCard } from "./DecisionBriefCard";
import { useDecisionBrief } from "./useDecisionBrief";

/**
 * «Opciones» (Ajustar): evalúa borradores de intervención con el optimizador multicriterio, frente Pareto primero.
 * «Usar esta opción» carga sus ajustes como propuesta con la API de calibración existente y re-simula; no es una medida aprobada.
 */
export function AdjustOptions({ caseId, detail, applying, simulating, onApply }: {
  caseId: string | null; detail: CaseDetail | null; applying: boolean; simulating: boolean; onApply: (a: Accepted[]) => Promise<boolean>;
}) {
  const [result, setResult] = useState<OptionsEvaluation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<WeightKey, string>>>({});
  const [usingId, setUsingId] = useState<string | null>(null);
  const [usedId, setUsedId] = useState<string | null>(null);
  const seq = useRef(0);
  const brief = useDecisionBrief(result);
  const nombresPorId = useMemo(() => {
    const m: Record<string, string> = {};
    if (result) for (const o of [result.baseline, ...result.candidates]) m[o.id] = o.label;
    return m;
  }, [result]);

  useEffect(() => { seq.current++; setResult(null); setError(null); setLoading(false); setDrafts({}); setUsingId(null); setUsedId(null); }, [caseId]);

  const { weights, errors } = useMemo(() => parseWeights(drafts), [drafts]);
  const hasDrafts = WEIGHT_KEYS.some((k) => drafts[k]?.trim());
  const ordered = useMemo(() => (result ? orderOptions(result) : null), [result]);

  const run = (w: Record<string, number> | null) => {
    if (!caseId) return;
    const id = ++seq.current;
    setLoading(true); setError(null);
    optionsApi.evaluate({ case_id: caseId, ...(w ? { weights: w } : {}) })
      .then((r) => { if (id === seq.current) setResult(r); })
      .catch((e: unknown) => { if (id === seq.current) setError(e instanceof Error ? e.message : t.errorTitle); })
      .finally(() => { if (id === seq.current) setLoading(false); });
  };

  const useOption = async (o: OptionCandidate) => {
    const adj = adjustmentsFromOption(o, detail);
    if (!adj.ok || usingId) return;
    setUsingId(o.id); setUsedId(null);
    try { if (await onApply(adj.accepted)) setUsedId(o.id); } finally { setUsingId(null); }
  };
  /** Disponibilidad de «Usar esta opción» por opción: acción, o la razón por la que no aplica. */
  const useOf = (o: OptionCandidate): OptionUse => {
    const adj = adjustmentsFromOption(o, detail);
    return { onUse: () => void useOption(o), busy: usingId === o.id, disabled: !!usingId || applying || simulating, unavailable: adj.ok ? (usedId === o.id ? u.done : null) : adj.reason };
  };

  const rankOf = (id: string) => { const i = result?.ranking?.indexOf(id) ?? -1; return i >= 0 ? i + 1 : null; };

  return (
    <Section title={t.title} help={t.help} id="adjust-options">
      <div className="space-y-3">
        <ActionBar primary={{ label: loading ? t.evaluating : t.evaluate, onClick: () => run(weights), busy: loading, disabled: !caseId || (hasDrafts && !weights) }}
          note={!caseId ? <p className="text-meta text-ink-subtle">{t.noCase}</p> : undefined} />

        <details className="rounded-control border border-line px-3 py-2">
          <summary className="cursor-pointer text-body font-semibold text-ink">{t.weights.title} <span className="label ml-1 rounded-control bg-surface-sunken px-1.5 text-micro font-semibold text-ink-muted">{t.weights.badge}</span></summary>
          <p className="mt-1 text-meta text-ink-muted">{t.weights.help}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {WEIGHT_KEYS.map((k) => (
              <Field key={k} label={t.weights.labels[k]} hint={t.weights.hint} error={errors[k]}>
                {(a) => <input {...a} inputMode="decimal" value={drafts[k] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [k]: e.target.value }))} className="field w-full px-2 py-1 text-body" />}
              </Field>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" size="sm" disabled={!caseId || !weights || loading} onClick={() => run(weights)}>{t.weights.apply}</Button>
            <Button variant="ghost" size="sm" disabled={!hasDrafts} onClick={() => { setDrafts({}); if (result?.weights) run(null); }}>{t.weights.clear}</Button>
          </div>
        </details>

        <div aria-live="polite">{loading && <LoadingBanner compact title={t.loadingTitle} detail={t.loadingDetail} />}</div>
        {error && !loading && (
          <div role="alert" className="rounded-control border border-line-strong px-3 py-2">
            <p className="text-body font-semibold text-negative">{t.errorTitle}</p>
            <p className="text-meta text-ink-muted">{error}</p>
            <Button variant="ghost" size="sm" className="mt-1" onClick={() => run(weights)}>{t.retry}</Button>
          </div>
        )}
        {!result && !loading && !error && caseId && <p className="text-meta text-ink-subtle">{t.idle}</p>}

        {result && ordered && (
          <div className={`space-y-3 ${loading ? "opacity-60" : ""}`}>
            <p className="text-meta text-ink-subtle">{t.meta(result.reference_date, result.buffer_m)}</p>
            {result.truncated && <p role="status" className="text-meta text-warning">{t.truncated}</p>}
            {result.ranking && <p className="text-meta text-ink-muted"><span className="label rounded-control bg-surface-sunken px-1.5 text-micro font-semibold">{result.weights_status || t.weights.badge}</span> {t.weights.ranking}</p>}

            <div>
              <h4 className="text-body font-semibold text-ink">{t.frontTitle(ordered.front.length)}</h4>
              <p className="text-meta text-ink-muted">{t.frontHelp}</p>
              {ordered.front.length === 0 ? <p className="mt-1 text-body text-ink-muted">{t.emptyFront}</p> : (
                <ul className="mt-2 space-y-2">{ordered.front.map((o) => <OptionCard key={o.id} option={o} rank={rankOf(o.id)} use={useOf(o)} />)}</ul>
              )}
            </div>

            <details className="rounded-control border border-line px-3 py-2">
              <summary className="cursor-pointer text-body font-semibold text-ink">{t.baselineTitle}</summary>
              <ul className="mt-2"><OptionCard option={result.baseline} use={useOf(result.baseline)} /></ul>
            </details>

            {ordered.dominated.length > 0 && (
              <details className="rounded-control border border-line px-3 py-2">
                <summary className="cursor-pointer text-body font-semibold text-ink">{t.dominatedTitle(ordered.dominated.length)}</summary>
                <p className="mt-1 text-meta text-ink-muted">{t.dominatedHelp}</p>
                <ul className="mt-2 space-y-2">
                  {ordered.dominated.map(({ option, by }) => (
                    <OptionCard key={option.id} option={option} use={useOf(option)} note={by.length > 0 ? t.dominatedBy(by.map((b) => b.label).join(", ")) : undefined} />
                  ))}
                </ul>
              </details>
            )}

            {droppedAxes(result).length > 0 && (
              <div>
                <h4 className="text-body font-semibold text-ink">{t.droppedTitle}</h4>
                <p className="text-meta text-ink-muted">{t.droppedHelp}</p>
                <ul className="mt-1 list-disc pl-5 text-meta text-ink-muted">
                  {droppedAxes(result).map((d) => <li key={d.key}><span className="text-ink">{t.criterionNames[d.key] ?? d.key}</span>: {d.reason}</li>)}
                </ul>
              </div>
            )}

            {result.complements.length > 0 && (
              <div className="rounded-control border border-dashed border-line-strong px-3 py-2">
                <h4 className="text-body font-semibold text-ink">{t.complementsTitle(result.complements.length)} <span className="label ml-1 rounded-control bg-surface-sunken px-1.5 text-micro font-semibold text-ink-muted">{t.complementsLabel}</span></h4>
                <p className="text-meta text-ink-muted">{t.complementsHelp}</p>
                <ul className="mt-1 space-y-2">
                  {result.complements.map((c) => (
                    <li key={c.type}>
                      <p className="text-body font-semibold text-ink">{c.label}</p>
                      <p className="text-meta text-ink-muted">{c.reason}</p>
                      <div className="divide-y divide-line"><CriterionRow c={{ ...c.capex_per_unit, label: t.capexPerUnit, key: "capex" }} /><CriterionRow c={c.social_regulatory_risk} /></div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.discarded.length > 0 && (
              <details className="rounded-control border border-line px-3 py-2">
                <summary className="cursor-pointer text-body font-semibold text-ink">{t.discardedTitle(result.discarded.length)}</summary>
                <ul className="mt-1 list-disc pl-5 text-meta text-ink-muted">{result.discarded.map((d) => <li key={d.id}><span className="text-ink">{d.label}</span>: {d.reason}</li>)}</ul>
              </details>
            )}
            {result.notes.length > 0 && <ul className="list-disc pl-5 text-meta text-ink-subtle">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            <p className="text-meta text-ink-subtle">{u.note}</p>

            <div className="space-y-2" aria-live="polite">
              <Button variant="secondary" size="sm" onClick={brief.ask} disabled={brief.loading || loading}>{brief.loading ? "Preparando resumen…" : "¿Qué conviene?"}</Button>
              {brief.error && !brief.loading && (
                <div role="alert" className="rounded-control border border-line-strong px-3 py-2">
                  <p className="text-body font-semibold text-negative">No se pudo preparar el resumen</p>
                  <p className="text-meta text-ink-muted">{brief.error}</p>
                  <Button variant="ghost" size="sm" className="mt-1" onClick={brief.ask}>{t.retry}</Button>
                </div>
              )}
              {brief.brief && !brief.loading && <DecisionBriefCard brief={{ ...brief.brief, nombresPorId }} />}
            </div>
          </div>
        )}

        <details className="rounded-control border border-line px-3 py-2">
          <summary className="cursor-pointer text-body font-semibold text-ink">{t.refs.title}</summary>
          <div className="mt-2"><OptionsReferences /></div>
        </details>
      </div>
    </Section>
  );
}
