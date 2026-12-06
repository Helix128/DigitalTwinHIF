import { useRef, useState } from "react";
import { describeManualParam } from "../../application/adjustModel";
import { citeLabel } from "../../application/paramLabels";
import type { CalibResult, CaseDetail, Hora } from "../../domain/types";
import { ApiError, api, type Accepted } from "../../infrastructure/api/client";
import { StatusBadge } from "../dashboard/StatusBadge";
import { copy } from "../copy/workspace";
import { ActionBar } from "../ui/ActionBar";
import { Button } from "../ui/Button";
import { LoadingBanner } from "../ui/Loading";

const t = copy.ajustar.ai;
const HORAS: Hora[] = ["punta_manana", "punta_tarde", "valle"];
const n = (v: number) => v.toLocaleString("es-CL", { maximumFractionDigits: 2 });
const modelName = (m: string | null) => (m ? (/inkling/i.test(m) ? "Inkling 2 Mini" : m) : null);

/** «Sugerir con IA»: borrador de valores de entrada con confirmación humana; la IA nunca calcula métricas. */
export function AdjustAi({ caseId, projectId, detail, applying, simulating, editable, onApply, onBack }: {
  caseId: string | null; projectId: string | null; detail: CaseDetail | null; applying: boolean; simulating: boolean; editable: boolean;
  onApply: (a: Accepted[]) => Promise<boolean>; onBack: () => void;
}) {
  const [hora, setHora] = useState<Hora>("punta_manana");
  const [res, setRes] = useState<CalibResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ok, setOk] = useState(false);
  const ctl = useRef<AbortController | null>(null);

  const review = async () => {
    if (!caseId) return;
    ctl.current?.abort();
    const c = new AbortController(); ctl.current = c;
    setLoading(true); setErr(null); setRes(null); setOk(false);
    try {
      const r = await api.calibrate(projectId ? { project_id: projectId } : { case_id: caseId }, hora, c.signal);
      setRes(r); setSel(new Set(r.suggestions.filter((s) => s.confianza === "alta").map((s) => s.parametro)));
    } catch (e) {
      if (c.signal.aborted) return;
      setErr(e instanceof ApiError && (e.status === 404 || e.status === 405) ? t.unavailable : t.failed);
    } finally { setLoading(false); }
  };
  const toggle = (k: string) => setSel((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  const apply = async () => {
    if (!res) return;
    const a: Accepted[] = res.suggestions.filter((s) => sel.has(s.parametro))
      .map((s) => ({ parametro: s.parametro, valor_sugerido: s.valor_sugerido, razonamiento: s.razonamiento, citas: s.citas, confianza: s.confianza, source: "ia" }));
    if (await onApply(a)) { setRes(null); setSel(new Set()); setOk(false); }
  };
  const has = !!res && res.suggestions.length > 0;
  const chosen = sel.size;

  const primary = has
    ? { label: applying ? copy.ajustar.applying : t.apply(chosen), onClick: () => void apply(), disabled: !ok || chosen === 0 || simulating, busy: applying }
    : { label: loading ? t.reviewing : t.review, onClick: () => void review(), disabled: !caseId || simulating, busy: loading };

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-meta text-ink-muted">{t.help}</p>
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onBack}>{t.back}</Button>
      </div>
      <fieldset>
        <legend className="label text-body font-semibold text-ink">{t.hour}</legend>
        <div className="seg mt-1">{HORAS.map((h) => <button key={h} type="button" aria-pressed={hora === h} className={hora === h ? "is-active" : ""} onClick={() => setHora(h)}>{t.hours[h]}</button>)}</div>
      </fieldset>
      <div aria-live="polite">
        {loading && <LoadingBanner compact title={t.reviewingTitle} />}
        {err && <p role="alert" className="border-l-2 border-negative bg-negative-soft px-2 py-1.5 text-body text-ink">{err}</p>}
      </div>
      {res && res.suggestions.length === 0 && <p className="text-body text-ink-muted">{res.pipeline.text_model ? t.none : t.noModel} {t.keep}</p>}
      {has && res && (
        <div>
          <p className="text-meta text-ink-subtle">{t.by(modelName(res.pipeline.text_model))}. {t.preselected}</p>
          <ul className="mt-1 divide-y divide-line border-y border-line">
            {res.suggestions.map((s) => (
              <li key={s.parametro} className="py-2 text-body">
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={sel.has(s.parametro)} onChange={() => toggle(s.parametro)} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink">{describeManualParam(s.parametro, detail)}</span>
                    <span className="block text-ink-muted"><span className="num">{n(s.valor_actual)}</span> → <b className="num font-semibold text-ink">{n(s.valor_sugerido)}</b> {s.unidad} <span className="text-meta text-ink-subtle">{t.range(n(s.rango[0]), n(s.rango[1]))}</span></span>
                  </span>
                </label>
                <p className="ml-6 mt-0.5 flex flex-wrap items-center gap-1.5"><StatusBadge status={s.status} />{s.informado_por_ia && <span className="text-meta text-ink-subtle">{t.informed}</span>}<span className="text-meta text-ink-subtle">{t.confidence(s.confianza)}</span></p>
                {s.razonamiento && <p className="ml-6 mt-0.5 text-ink-muted">{s.razonamiento}</p>}
                {s.citas.length > 0 && <p className="ml-6 mt-0.5 text-meta">{s.citas.map((c, i) => { const l = citeLabel(c); return <span key={i}>{i > 0 && " · "}{l.href ? <a className="underline" href={l.href} target="_blank" rel="noreferrer noopener">{l.text}</a> : l.text}</span>; })}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {res && (res.descartadas.length > 0 || res.warnings.length > 0) && (
        <details className="text-body text-ink-muted">
          <summary className="cursor-pointer font-semibold">{t.discarded(res.descartadas.length + res.warnings.length)}</summary>
          {res.warnings.length > 0 && <ul className="mt-1 list-disc pl-5">{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
          {res.descartadas.length > 0 && <ul className="mt-1 list-disc pl-5">{res.descartadas.map((d, i) => <li key={i}>{typeof d === "string" ? d : JSON.stringify(d)}</li>)}</ul>}
        </details>
      )}
      <ActionBar sticky primary={primary}
        more={has ? [{ key: "again", label: t.reviewAgain, onClick: () => void review(), disabled: loading }] : []}
        note={<>
          {has && <label className="flex items-start gap-2 text-body font-medium"><input type="checkbox" className="mt-0.5" checked={ok} onChange={(e) => setOk(e.target.checked)} />{t.confirm}</label>}
          {has && !editable && <p className="text-meta text-ink-subtle">{copy.ajustar.demoCopy}</p>}
        </>} />
    </div>
  );
}
