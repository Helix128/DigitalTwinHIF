import { useRef, useState } from "react";
import type { CalibResult, CaseDetail, Hora, ProjectDetail } from "../../domain/types";
import { ApiError, api, type Accepted } from "../../infrastructure/api/client";
import { citeLabel, describeParam } from "../../application/paramLabels";
import { StatusBadge } from "../dashboard/StatusBadge";

const HORAS: { v: Hora; label: string }[] = [{ v: "punta_manana", label: "Punta mañana" }, { v: "punta_tarde", label: "Punta tarde" }, { v: "valle", label: "Valle" }];
const n = (v: number) => v.toLocaleString("es-CL", { maximumFractionDigits: 2 });

interface Props {
  caseId: string | null; projectId: string | null; detail: CaseDetail | null; project: ProjectDetail | null;
  applying: boolean; simulating: boolean; onApply: (a: Accepted[]) => Promise<boolean>;
}

/** "Ajustar supuestos con IA": la IA propone valores de entrada con rango y cita; una persona confirma y el simulador mide. */
export function CalibrationPanel(p: Props) {
  const [hora, setHora] = useState<Hora>("punta_manana");
  const [res, setRes] = useState<CalibResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ok, setOk] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const overrides = p.project?.assumption_overrides ?? [];

  const review = async () => {
    if (!p.caseId) return;
    ctl.current?.abort();
    const c = new AbortController(); ctl.current = c;
    setLoading(true); setErr(null); setRes(null); setOk(false);
    try {
      const r = await api.calibrate(p.projectId ? { project_id: p.projectId } : { case_id: p.caseId }, hora, c.signal);
      setRes(r); setSel(new Set(r.suggestions.filter((s) => s.confianza === "alta").map((s) => s.parametro)));
    } catch (e) {
      if (c.signal.aborted) return;
      setErr(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Esta función aún no está disponible en el servidor." : "No pude revisar los supuestos ahora. Reintenta en un momento.");
    } finally { setLoading(false); }
  };
  const toggle = (k: string) => setSel((s) => { const x = new Set(s); if (x.has(k)) x.delete(k); else x.add(k); return x; });
  const apply = async () => {
    if (!res) return;
    const a: Accepted[] = res.suggestions.filter((s) => sel.has(s.parametro)).map((s) => ({ parametro: s.parametro, valor_sugerido: s.valor_sugerido, razonamiento: s.razonamiento, citas: s.citas, confianza: s.confianza }));
    if (await p.onApply(a)) { setRes(null); setSel(new Set()); setOk(false); }
  };
  const chosen = sel.size;

  return (
    <details id="calib" className="border-t border-line pt-4" aria-label="Ajustar supuestos con IA">
      <summary className="label cursor-pointer text-[0.9375rem] font-semibold text-ink">
        Ajustar supuestos con IA
        {overrides.length > 0 && <span className="ml-2 rounded-[3px] bg-accent-soft px-1.5 text-[0.75rem] font-semibold text-ink">{overrides.length} supuestos ajustados</span>}
      </summary>
      <div className="mt-2 space-y-3">
        <p className="text-[0.8125rem] text-ink-muted">La IA propone valores de entrada (verdes, flujos, ocupación) con su rango y fuente. Tú decides cuáles aplicar; las cifras de resultado las calcula el simulador.</p>

        {overrides.length > 0 && (
          <div>
            <p className="label text-[0.8125rem] font-semibold text-ink">Supuestos ajustados en este proyecto</p>
            <ul className="border-t border-line">{overrides.map((o) => (
              <li key={o.parametro} className="border-b border-line py-1.5 text-[0.8125rem]">
                <span className="text-ink">{describeParam(o.parametro, p.detail)}</span>: <b className="font-semibold">{n(o.valor)} {o.unidad}</b> <StatusBadge status={o.status} />
                {o.razonamiento && <span className="block text-ink-subtle">{o.razonamiento}</span>}
              </li>))}</ul>
          </div>
        )}

        <fieldset>
          <legend className="label text-[0.8125rem] font-semibold">Momento del día</legend>
          <div className="seg mt-1">
            {HORAS.map((h) => <button key={h.v} type="button" aria-pressed={hora === h.v} className={hora === h.v ? "is-active" : ""} onClick={() => setHora(h.v)}>{h.label}</button>)}
          </div>
        </fieldset>
        <button type="button" className="btn btn-secondary w-full" onClick={review} disabled={!p.caseId || loading} aria-busy={loading}>{loading ? "Revisando…" : "Revisar supuestos con Inkling"}</button>
        <div aria-live="polite">
          {loading && <p className="flex items-center gap-2 text-[0.8125rem] text-ink-muted"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-accent" />Inkling 2 Mini está leyendo la red y la demanda…</p>}
          {err && <p role="alert" className="border-l-2 border-negative bg-negative-soft px-2 py-1.5 text-[0.8125rem] text-ink">{err}</p>}
        </div>

        {res && res.suggestions.length === 0 && <p className="text-[0.8125rem] text-ink-muted">{res.pipeline.text_model ? "La IA no encontró ajustes que valga la pena proponer." : "No hay modelo de IA disponible ahora, así que no hay sugerencias."} Los supuestos actuales se mantienen.</p>}

        {res && res.suggestions.length > 0 && (
          <div>
            <p className="text-[0.75rem] text-ink-subtle">{res.pipeline.text_model ? `Sugerido por ${/inkling/i.test(res.pipeline.text_model) ? "Inkling 2 Mini" : res.pipeline.text_model}` : "Sugerencias"}. Marcadas: las de confianza alta.</p>
            <ul className="mt-1 border-t border-line">
              {res.suggestions.map((s) => (
                <li key={s.parametro} className="border-b border-line py-2 text-[0.8125rem]">
                  <label className="flex cursor-pointer items-start gap-2">
                    <input type="checkbox" className="mt-0.5" checked={sel.has(s.parametro)} onChange={() => toggle(s.parametro)} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-ink">{describeParam(s.parametro, p.detail)}</span>
                      <span className="block text-ink-muted"><span className="num">{n(s.valor_actual)}</span> → <b className="num font-semibold text-ink">{n(s.valor_sugerido)}</b> {s.unidad} <span className="text-ink-subtle">(rango {n(s.rango[0])} a {n(s.rango[1])})</span></span>
                    </span>
                  </label>
                  <p className="ml-6 mt-0.5 flex flex-wrap items-center gap-1.5"><StatusBadge status={s.status} />{s.informado_por_ia && <span className="text-[0.75rem] text-ink-subtle">informado por IA</span>}<span className="text-[0.75rem] text-ink-subtle">confianza {s.confianza}</span></p>
                  {s.razonamiento && <p className="ml-6 mt-0.5 text-ink-muted">{s.razonamiento}</p>}
                  {s.citas.length > 0 && <p className="ml-6 mt-0.5 text-[0.75rem]">{s.citas.map((c, i) => { const l = citeLabel(c); return <span key={i}>{i > 0 && " · "}{l.href ? <a className="underline" href={l.href} target="_blank" rel="noreferrer noopener">{l.text}</a> : l.text}</span>; })}</p>}
                </li>
              ))}
            </ul>
            <label className="mt-2 flex items-start gap-2 text-[0.8125rem] font-medium">
              <input type="checkbox" className="mt-0.5" checked={ok} onChange={(e) => setOk(e.target.checked)} />
              Revisé estos supuestos y los confirmo: quedan guardados como supuestos del proyecto, no como datos medidos
            </label>
            <button type="button" className="btn btn-primary mt-2 w-full" disabled={!ok || chosen === 0 || p.applying || p.simulating} aria-busy={p.applying} onClick={() => void apply()}>{p.applying ? "Aplicando…" : `Aplicar ${chosen} y volver a simular`}</button>
            {!p.projectId || !p.project?.editable ? <p className="mt-1 text-[0.75rem] text-ink-subtle">Si partes de un caso demo, se crea un proyecto tuyo con los cambios; el caso original no se toca.</p> : null}
          </div>
        )}

        {res && (res.descartadas.length > 0 || res.warnings.length > 0) && (
          <details className="text-[0.8125rem] text-ink-muted">
            <summary className="cursor-pointer font-semibold">Descartadas y avisos ({res.descartadas.length + res.warnings.length})</summary>
            {res.warnings.length > 0 && <ul className="mt-1 list-disc pl-5">{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            {res.descartadas.length > 0 && <ul className="mt-1 list-disc pl-5">{res.descartadas.map((d, i) => <li key={i}>{typeof d === "string" ? d : JSON.stringify(d)}</li>)}</ul>}
          </details>
        )}
      </div>
    </details>
  );
}
