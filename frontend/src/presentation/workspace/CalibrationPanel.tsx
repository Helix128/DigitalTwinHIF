import { useEffect, useMemo, useRef, useState } from "react";
import type { AssumptionSpec, CalibResult, CaseDetail, Hora, ProjectDetail } from "../../domain/types";
import { ApiError, api, type Accepted } from "../../infrastructure/api/client";
import { citeLabel, describeParam } from "../../application/paramLabels";
import { StatusBadge } from "../dashboard/StatusBadge";

const HORAS: { v: Hora; label: string }[] = [
  { v: "punta_manana", label: "Punta mañana" },
  { v: "punta_tarde", label: "Punta tarde" },
  { v: "valle", label: "Valle" },
];
type Tab = "manual" | "ia";
type Group = "signals" | "links" | "demand";
const GROUP_LABEL: Record<Group, string> = {
  signals: "Semáforos",
  links: "Calles y pistas",
  demand: "Demanda",
};
const n = (v: number) => v.toLocaleString("es-CL", { maximumFractionDigits: 2 });

interface RawPlan {
  id: string;
  intersection_id?: string;
  cycle_s?: number;
  offset_s?: number;
  phases?: { id: string; name?: string; green_s?: number; yellow_s?: number; all_red_s?: number }[];
}

function describeManualParam(parametro: string, d: CaseDetail | null): string {
  const m = /^links\.([^.]+)\.lanes$/.exec(parametro);
  if (m) {
    const lk = d?.network.links.find((l) => l.id === m[1]);
    return `Pistas en ${lk?.name ?? m[1]}`;
  }
  return describeParam(parametro, d);
}

function groupOf(parametro: string): Group {
  if (parametro.startsWith("signal_plans.")) return "signals";
  if (parametro.startsWith("links.")) return "links";
  return "demand";
}

/** Fallback local cuando el backend aún no expone GET /api/projects/{id}/assumptions o es un demo. */
function deriveAssumptionsFromDetail(detail: CaseDetail | null): AssumptionSpec[] {
  if (!detail) return [];
  const out: AssumptionSpec[] = [];
  const plans = (detail.base_plans ?? []) as RawPlan[];
  for (const plan of plans) {
    if (!plan || typeof plan.id !== "string") continue;
    for (const ph of plan.phases ?? []) {
      if (typeof ph.green_s === "number") {
        out.push({
          parametro: `signal_plans.${plan.id}.phases.${ph.id}.green_s`,
          valor_actual: ph.green_s,
          unidad: "s",
          limites: [5, 180],
          descripcion: `Verde de '${ph.name ?? ph.id}'`,
          entero: true,
        });
      }
    }
    if (typeof plan.offset_s === "number") {
      const cyc = typeof plan.cycle_s === "number" && plan.cycle_s > 0 ? plan.cycle_s : 120;
      out.push({
        parametro: `signal_plans.${plan.id}.offset_s`,
        valor_actual: plan.offset_s,
        unidad: "s",
        limites: [0, Math.max(cyc - 1, 0)],
        descripcion: `Desfase del plan en ${plan.intersection_id ?? plan.id}`,
        entero: true,
      });
    }
  }
  for (const lk of detail.network.links) {
    out.push({
      parametro: `links.${lk.id}.lanes`,
      valor_actual: lk.lanes,
      unidad: "pistas",
      limites: [1, 6],
      descripcion: `Pistas en '${lk.name}'`,
      entero: true,
    });
    if (lk.lanes >= 1) {
      out.push({
        parametro: `links.${lk.id}.saturation_flow_vph`,
        valor_actual: lk.saturation_flow_vph,
        unidad: "veh/h",
        limites: [900 * lk.lanes, 2200 * lk.lanes],
        descripcion: `Flujo de saturación de '${lk.name}'`,
      });
    }
    out.push({
      parametro: `links.${lk.id}.free_flow_speed_kmh`,
      valor_actual: lk.free_flow_speed_kmh,
      unidad: "km/h",
      limites: [10, 80],
      descripcion: `Velocidad libre de '${lk.name}'`,
    });
  }
  return out;
}

interface Props {
  caseId: string | null;
  projectId: string | null;
  detail: CaseDetail | null;
  project: ProjectDetail | null;
  applying: boolean;
  simulating: boolean;
  onApply: (a: Accepted[]) => Promise<boolean>;
}

/** Ajuste de datos y supuestos: edición manual directa (sin IA) o sugerencias con Inkling 2 Mini. */
export function CalibrationPanel(p: Props) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("manual");
  // --- Manual ---
  const [group, setGroup] = useState<Group>("signals");
  const [catalog, setCatalog] = useState<AssumptionSpec[] | null>(null);
  const [catalogSource, setCatalogSource] = useState<"api" | "fallback">("fallback");
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [manualNote, setManualNote] = useState("");
  const [manualOk, setManualOk] = useState(false);
  const [manualErr, setManualErr] = useState<string | null>(null);
  // --- IA ---
  const [hora, setHora] = useState<Hora>("punta_manana");
  const [res, setRes] = useState<CalibResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ok, setOk] = useState(false);
  const ctl = useRef<AbortController | null>(null);

  const overrides = p.project?.assumption_overrides ?? [];
  const fallbackSpecs = useMemo(() => deriveAssumptionsFromDetail(p.detail), [p.detail]);
  const specs = catalog ?? fallbackSpecs;

  // Solo consulta GET /api/projects/{id}/assumptions cuando el usuario abre el panel manual.
  useEffect(() => {
    setDrafts({});
    setManualOk(false);
    setManualErr(null);
    if (!open || tab !== "manual") return;
    if (!p.projectId) {
      setCatalog(null);
      setCatalogSource("fallback");
      return;
    }
    let live = true;
    setLoadingCatalog(true);
    api.getProjectAssumptions(p.projectId)
      .then((items) => {
        if (!live) return;
        if (items.length > 0) {
          setCatalog(items);
          setCatalogSource("api");
        } else {
          setCatalog(null);
          setCatalogSource("fallback");
        }
      })
      .catch(() => {
        if (!live) return;
        setCatalog(null);
        setCatalogSource("fallback");
      })
      .finally(() => {
        if (live) setLoadingCatalog(false);
      });
    return () => { live = false; };
  }, [open, tab, p.projectId, p.caseId, overrides.length]);

  const grouped = useMemo(() => {
    const g: Record<Group, AssumptionSpec[]> = { signals: [], links: [], demand: [] };
    for (const s of specs) g[groupOf(s.parametro)].push(s);
    return g;
  }, [specs]);

  const availableGroups = useMemo(
    () => (["signals", "links", "demand"] as Group[]).filter((k) => grouped[k].length > 0),
    [grouped],
  );
  const activeGroup: Group = grouped[group].length > 0 ? group : (availableGroups[0] ?? "links");

  const parsedChanges = useMemo(() => {
    const valid: { spec: AssumptionSpec; value: number }[] = [];
    const invalid: string[] = [];
    for (const spec of specs) {
      const raw = drafts[spec.parametro];
      if (raw === undefined || raw.trim() === "") continue;
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        invalid.push(`${describeManualParam(spec.parametro, p.detail)}: ingresa un número válido`);
        continue;
      }
      const val = spec.entero ? Math.round(num) : num;
      if (val < spec.limites[0] || val > spec.limites[1]) {
        invalid.push(`${describeManualParam(spec.parametro, p.detail)}: debe estar entre ${n(spec.limites[0])} y ${n(spec.limites[1])} ${spec.unidad}`);
        continue;
      }
      if (Math.abs(val - spec.valor_actual) > 1e-6) valid.push({ spec, value: val });
    }
    return { valid, invalid };
  }, [specs, drafts, p.detail]);

  const applyManual = async () => {
    setManualErr(null);
    if (parsedChanges.invalid.length > 0) {
      setManualErr(parsedChanges.invalid[0]);
      return;
    }
    if (parsedChanges.valid.length === 0) return;
    const reason = manualNote.trim() || "Ajuste manual del usuario";
    const accepted: Accepted[] = parsedChanges.valid.map(({ spec, value }) => ({
      parametro: spec.parametro,
      valor_sugerido: value,
      razonamiento: reason,
      citas: [],
      confianza: "alta",
      source: "manual",
    }));
    const applied = await p.onApply(accepted);
    if (applied) {
      setDrafts({});
      setManualNote("");
      setManualOk(false);
    }
  };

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
  const applyIa = async () => {
    if (!res) return;
    const a: Accepted[] = res.suggestions
      .filter((s) => sel.has(s.parametro))
      .map((s) => ({ parametro: s.parametro, valor_sugerido: s.valor_sugerido, razonamiento: s.razonamiento, citas: s.citas, confianza: s.confianza, source: "ia" }));
    if (await p.onApply(a)) { setRes(null); setSel(new Set()); setOk(false); }
  };
  const chosen = sel.size;

  return (
    <details
      id="calib"
      className="border-t border-line pt-4"
      aria-label="Ajustar datos y supuestos"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="label cursor-pointer text-[0.9375rem] font-semibold text-ink">
        Ajustar datos y supuestos
        {overrides.length > 0 && <span className="ml-2 rounded-[3px] bg-accent-soft px-1.5 text-[0.75rem] font-semibold text-ink">{overrides.length} supuestos ajustados</span>}
      </summary>
      <div className="mt-2 space-y-3">
        {overrides.length > 0 && (
          <div>
            <p className="label text-[0.8125rem] font-semibold text-ink">Supuestos ajustados en este proyecto</p>
            <ul className="border-t border-line">
              {overrides.map((o) => (
                <li key={o.parametro} className="border-b border-line py-1.5 text-[0.8125rem]">
                  <span className="text-ink">{describeManualParam(o.parametro, p.detail)}</span>:{" "}
                  <b className="font-semibold">{n(o.valor)} {o.unidad}</b>{" "}
                  <StatusBadge status={o.status} />
                  {o.source === "manual" && <span className="ml-1 text-[0.75rem] text-ink-subtle">· manual</span>}
                  {o.razonamiento && <span className="block text-ink-subtle">{o.razonamiento}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div role="tablist" aria-label="Modo de ajuste de datos" className="seg">
          <button type="button" role="tab" aria-selected={tab === "manual"} className={tab === "manual" ? "is-active" : ""} onClick={() => setTab("manual")}>
            Editar datos manualmente
          </button>
          <button type="button" role="tab" aria-selected={tab === "ia"} className={tab === "ia" ? "is-active" : ""} onClick={() => setTab("ia")}>
            Sugerir con IA
          </button>
        </div>

        {tab === "manual" && (
          <div className="space-y-2.5">
            <p className="text-[0.8125rem] text-ink-muted">
              Ajusta directamente pistas, verdes de semáforo o demanda propia sin usar IA. El simulador recalcula todas las métricas.
            </p>
            {loadingCatalog && <p className="text-[0.75rem] text-ink-subtle">Cargando catálogo de parámetros…</p>}
            {specs.length === 0 ? (
              <p className="text-[0.8125rem] text-ink-muted">Carga un caso o proyecto para editar sus parámetros.</p>
            ) : (
              <>
                {availableGroups.length > 1 && (
                  <div className="seg">
                    {availableGroups.map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={activeGroup === k}
                        className={activeGroup === k ? "is-active" : ""}
                        onClick={() => setGroup(k)}
                      >
                        {GROUP_LABEL[k]} ({grouped[k].length})
                      </button>
                    ))}
                  </div>
                )}

                <ul className="max-h-64 overflow-y-auto border-t border-line">
                  {grouped[activeGroup].map((spec) => {
                    const raw = drafts[spec.parametro];
                    const val = raw ?? String(spec.valor_actual);
                    const dirty = raw !== undefined && raw.trim() !== "" && Number(raw) !== spec.valor_actual;
                    return (
                      <li key={spec.parametro} className="border-b border-line py-2 text-[0.8125rem]">
                        <label className="block">
                          <span className="font-semibold text-ink">{describeManualParam(spec.parametro, p.detail)}</span>
                          <span className="ml-1.5 text-[0.75rem] text-ink-subtle">
                            (actual {n(spec.valor_actual)} · rango {n(spec.limites[0])}–{n(spec.limites[1])} {spec.unidad})
                          </span>
                          <div className="mt-1 flex items-center gap-2">
                            <input
                              type="number"
                              inputMode="decimal"
                              min={spec.limites[0]}
                              max={spec.limites[1]}
                              step={spec.entero ? 1 : "any"}
                              value={val}
                              onChange={(e) => setDrafts((d) => ({ ...d, [spec.parametro]: e.target.value }))}
                              className="field w-28 px-2 py-1 text-[0.8125rem]"
                            />
                            <span className="text-[0.75rem] text-ink-muted">{spec.unidad}</span>
                            {dirty && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm ml-auto"
                                onClick={() => setDrafts((d) => { const next = { ...d }; delete next[spec.parametro]; return next; })}
                              >
                                Restablecer
                              </button>
                            )}
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>

                {catalogSource === "fallback" && grouped.demand.length === 0 && (
                  <p className="text-[0.75rem] text-ink-subtle">
                    Mostrando parámetros base de la red y semáforos. Los flujos de demanda aparecen automáticamente cuando el servidor expone el catálogo completo del proyecto.
                  </p>
                )}

                <div>
                  <label htmlFor="calib-manual-note" className="label block text-[0.75rem] font-semibold text-ink">
                    Fuente o motivo del ajuste (opcional)
                  </label>
                  <input
                    id="calib-manual-note"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="p. ej.: aforo propio en terreno o plano vial del proyecto"
                    className="field mt-1 w-full px-2 py-1 text-[0.8125rem]"
                  />
                </div>

                {parsedChanges.invalid.length > 0 && (
                  <p role="alert" className="border-l-2 border-negative bg-negative-soft px-2 py-1.5 text-[0.8125rem] text-ink">
                    {parsedChanges.invalid[0]}
                  </p>
                )}
                {manualErr && (
                  <p role="alert" className="border-l-2 border-negative bg-negative-soft px-2 py-1.5 text-[0.8125rem] text-ink">
                    {manualErr}
                  </p>
                )}

                <label className="flex items-start gap-2 text-[0.8125rem] font-medium">
                  <input type="checkbox" className="mt-0.5" checked={manualOk} onChange={(e) => setManualOk(e.target.checked)} />
                  Confirmo estos ajustes manuales: quedan guardados como supuestos del proyecto y se aplican al simular
                </label>

                <button
                  type="button"
                  className="btn btn-primary w-full"
                  disabled={!manualOk || parsedChanges.valid.length === 0 || parsedChanges.invalid.length > 0 || p.applying || p.simulating}
                  aria-busy={p.applying}
                  onClick={() => void applyManual()}
                >
                  {p.applying ? "Aplicando…" : `Aplicar ${parsedChanges.valid.length} ajuste(s) manuales y simular`}
                </button>
                {!p.projectId || !p.project?.editable ? (
                  <p className="text-[0.75rem] text-ink-subtle">Si partes de un caso demo, se crea un proyecto tuyo con los cambios; el caso original no se toca.</p>
                ) : null}
              </>
            )}
          </div>
        )}

        {tab === "ia" && (
          <div className="space-y-3">
            <p className="text-[0.8125rem] text-ink-muted">La IA propone valores de entrada (verdes, flujos, ocupación) con su rango y fuente. Tú decides cuáles aplicar; las cifras de resultado las calcula el simulador.</p>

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
                          <span className="block font-semibold text-ink">{describeManualParam(s.parametro, p.detail)}</span>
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
                <button type="button" className="btn btn-primary mt-2 w-full" disabled={!ok || chosen === 0 || p.applying || p.simulating} aria-busy={p.applying} onClick={() => void applyIa()}>{p.applying ? "Aplicando…" : `Aplicar ${chosen} y volver a simular`}</button>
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
        )}
      </div>
    </details>
  );
}
