import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CitedValue, DraftPipeline, NearestBase, PlanDraft, ProjectDraft, ProjectSummary, SourceDocument, Tipo } from "../../domain/types";
import { api } from "../../infrastructure/api/client";
import { SUGGESTED_SOURCES } from "../../application/suggestedSources";
import { StatusBadge } from "../dashboard/StatusBadge";
import { LocationPicker } from "../map/LocationPicker";
import { IconClose } from "../ui/icons";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const is404 = (e: unknown) => /HTTP 404|HTTP 405|No hay conexión/.test(msg(e));
const modelLabel = (m?: string | null) => (!m ? null : /inkling/i.test(m) ? "Inkling 2 Mini" : /mistral/i.test(m) ? "Mistral" : m);
const provenance = (p?: DraftPipeline | null) => {
  const o = modelLabel(p?.ocr_model), t = modelLabel(p?.text_model);
  return o && t ? `Leído por ${o} → redactado por ${t}` : `Redactado por ${t ?? o ?? "el asistente IA"}`;
};
const asList = (v: unknown): CitedValue[] => (Array.isArray(v) ? (v as CitedValue[]) : v ? [v as CitedValue] : []);
const EDIT_GROUPS: [keyof ProjectDraft, string][] = [["accesos", "Accesos"], ["pistas", "Pistas"], ["fases_semaforo", "Fases de semáforo"], ["demanda", "Demanda"], ["mitigaciones", "Mitigaciones exigidas"]];
const TIPOS: { v: Tipo; label: string }[] = [{ v: "acceso_comercial", label: "Acceso comercial" }, { v: "interseccion", label: "Intersección" }, { v: "corredor", label: "Corredor" }];
const NEAR_LIMIT_M = 1500;

type Mode = "existente" | "planificar";
type Edit = Record<string, CitedValue[]>;

interface Props {
  projects: ProjectSummary[]; busy: boolean; onClose: () => void;
  onCreate: (body: Parameters<typeof api.createProject>[0], notes: string) => Promise<boolean>;
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="mt-3"><label htmlFor={id} className="label block text-[0.8125rem] font-semibold text-ink">{label}</label><div className="mt-1">{children}</div></div>
);

/** Onboarding de "Nuevo proyecto": 2 caminos (ya tengo un proyecto / quiero planificar), una pantalla por paso. */
export function NewProjectDialog({ projects, busy, onClose, onCreate }: Props) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [i, setI] = useState(0); // índice dentro de los pasos del camino
  const [err, setErr] = useState<string | null>(null);
  // documentos + borrador (existente)
  const [docs, setDocs] = useState<SourceDocument[]>([]);
  const [url, setUrl] = useState("");
  const [instr, setInstr] = useState("");
  const [loadingDoc, setLoadingDoc] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [pipeline, setPipeline] = useState<DraftPipeline | null>(null);
  const [draftDocs, setDraftDocs] = useState<SourceDocument[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  // ubicación
  const [pt, setPt] = useState<{ lat: number; lon: number } | null>(null);
  const [address, setAddress] = useState("");
  const [comuna, setComuna] = useState("");
  const [near, setNear] = useState<{ base: NearestBase | null; failed: boolean } | null>(null);
  // plan (planificar)
  const [tipo, setTipo] = useState<Tipo>("acceso_comercial");
  const [objetivo, setObjetivo] = useState("");
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  // crear
  const [name, setName] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const steps = mode === "existente" ? ["docs", "revisar", "ubicacion", "crear"] : mode === "planificar" ? ["ubicacion", "plan", "revisar", "crear"] : [];
  const step = mode ? steps[i] : "inicio";
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  useEffect(() => { box.current?.querySelector<HTMLElement>("input:not([type=file]),button,textarea")?.focus(); }, [step]);

  // base simulable más cercana cuando cambia el punto
  useEffect(() => {
    if (!pt) { setNear(null); return; }
    let live = true;
    api.nearestBase(pt.lat, pt.lon).then((b) => { if (live) setNear({ base: b, failed: false }); }).catch(() => { if (live) setNear({ base: null, failed: true }); });
    return () => { live = false; };
  }, [pt?.lat, pt?.lon]);

  const fallbackBase = projects.find((p) => p.kind === "demo") ?? projects[0];
  const baseId = (): string => {
    const b = near?.base;
    if (b?.project_id) return b.project_id;
    if (b?.id) return b.id;
    if (b?.base_case_id) return `demo:${b.base_case_id}`;
    return fallbackBase?.id ?? "";
  };
  const baseName = () => near?.base?.name ?? projects.find((p) => p.id === baseId())?.name ?? "una red de plantilla";
  const far = !near?.base || (near.base.distancia_m ?? 0) > NEAR_LIMIT_M || !!near.base.aviso;

  const addDoc = async (key: string, fn: () => Promise<SourceDocument>) => {
    setLoadingDoc(key); setErr(null);
    try { const d = await fn(); setDocs((x) => (x.some((y) => y.id === d.id) ? x : [...x, d])); }
    catch (e) { setErr(is404(e) ? "Esta función aún no está disponible en el servidor. Puedes seguir sin documentos." : `No se pudo traer el documento: ${msg(e)}`); }
    finally { setLoadingDoc(null); }
  };
  const readDocs = async () => {
    setWorking(true); setErr(null);
    try {
      const r = await api.projectDraft(docs.map((d) => d.id), instr);
      const e: Edit = {};
      for (const [k] of EDIT_GROUPS) e[k] = asList(r.draft[k]);
      e.nombre = asList(r.draft.nombre); e.ubicacion = asList(r.draft.ubicacion);
      setEdit(e); setPipeline(r.pipeline); setDraftDocs(r.documents.length ? r.documents : docs);
      setName(e.nombre[0]?.value ?? ""); setAddress((a) => a || r.draft.location?.address?.value || e.ubicacion[0]?.value || ""); setComuna((c) => c || r.draft.location?.comuna?.value || "");
      setI(1);
    } catch (e) { setErr(is404(e) ? "La lectura con IA aún no está disponible. Puedes crear el proyecto sin borrador." : `No se pudo leer con IA: ${msg(e)}`); }
    finally { setWorking(false); }
  };
  const draftPlan = async () => {
    if (!pt) return;
    setWorking(true); setErr(null);
    try {
      const r = await api.planDraft({ ...pt, address, comuna }, tipo, objetivo);
      setPlan(r.draft); setPipeline(r.pipeline ?? null); setName((n) => n || r.draft.nombre || ""); setI(2);
    } catch (e) { setErr(is404(e) ? "El plan con IA aún no está disponible en el servidor. Puedes crear el proyecto y escribir tu plan después." : `No se pudo redactar el plan: ${msg(e)}`); }
    finally { setWorking(false); }
  };

  const docTitle = (id: string) => draftDocs.find((d) => d.id === id)?.title ?? "documento";
  const setItem = (k: string, idx: number, v: string) => setEdit((e) => e && { ...e, [k]: e[k].map((c, j) => (j === idx ? { ...c, value: v } : c)) });
  const dropItem = (k: string, idx: number) => setEdit((e) => e && { ...e, [k]: e[k].filter((_, j) => j !== idx) });
  const setPlanList = (k: "preguntas_clave" | "medidas_iniciales" | "datos_faltantes", v: string[]) => setPlan((p) => ({ ...(p ?? {}), [k]: v }));

  const notes = (() => {
    if (mode === "existente" && edit) {
      const lines = EDIT_GROUPS.flatMap(([k, label]) => (edit[k] ?? []).map((c) => `${label}: ${c.value} [${c.status}${c.citation ? `; ${docTitle(c.citation.doc_id)}, p. ${c.citation.page}` : "; sin cita"}]`));
      return lines.length ? `Borrador leído con IA, no verificado:\n${lines.join("\n")}` : "";
    }
    if (mode === "planificar" && plan) {
      const l = (t: string, xs?: string[]) => (xs?.length ? `${t}:\n- ${xs.join("\n- ")}` : "");
      return [pipeline?.text_model ? "Plan inicial redactado con IA, no verificado." : "Plan genérico, sin IA, no verificado.", plan.resumen ?? "", l("Preguntas clave", plan.preguntas_clave), l("Medidas iniciales", plan.medidas_iniciales), l("Datos faltantes", plan.datos_faltantes)].filter(Boolean).join("\n");
    }
    return "";
  })();
  const create = async () => {
    if (!pt) return;
    const ok = await onCreate({ from_id: baseId(), name: name.trim(), location: { ...pt, address: address.trim(), comuna: comuna.trim() }, mode: mode ?? "existente" }, notes);
    if (ok) onClose();
  };

  // validación por paso
  const locOk = !!pt && address.trim().length > 0;
  const hasAi = (mode === "existente" && !!edit) || (mode === "planificar" && !!plan && !!pipeline?.text_model);
  const nextDisabled = step === "docs" ? docs.length === 0 : step === "ubicacion" ? !locOk : step === "plan" ? !objetivo.trim() : false;
  const total = steps.length || 4;
  const pick = (m: Mode) => { setMode(m); setI(0); setErr(null); };

  const renderList = (k: string, label: string) => (
    <div key={k} className="mt-2.5">
      <p className="label text-[0.8125rem] font-semibold text-ink">{label}</p>
      {(edit?.[k] ?? []).length === 0 ? <p className="text-[0.8125rem] text-ink-subtle">No aparece en los documentos.</p> : (
        <ul className="border-t border-line">{edit![k].map((c, j) => (
          <li key={j} className="flex items-start gap-2 border-b border-line py-1.5 text-[0.8125rem]">
            <span className="min-w-0 flex-1">
              <input value={c.value} onChange={(e) => setItem(k, j, e.target.value)} aria-label={`${label} ${j + 1}`} className="field w-full px-1.5 py-1" />
              <span className="mt-0.5 block text-ink-subtle">{c.citation ? `${docTitle(c.citation.doc_id)}, p. ${c.citation.page}` : "sin cita"}</span>
            </span>
            <StatusBadge status={c.status} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => dropItem(k, j)} aria-label={`Quitar ${c.value}`}>Quitar</button>
          </li>))}</ul>
      )}
    </div>
  );
  const renderPlanList = (k: "preguntas_clave" | "medidas_iniciales" | "datos_faltantes", label: string) => (
    <Field key={k} id={`pl-${k}`} label={`${label} (una por línea)`}>
      <textarea id={`pl-${k}`} rows={3} className="field w-full p-2 text-[0.8125rem]" value={(plan?.[k] ?? []).join("\n")} onChange={(e) => setPlanList(k, e.target.value.split("\n"))} onBlur={(e) => setPlanList(k, e.target.value.split("\n").map((x) => x.trim()).filter(Boolean))} />
    </Field>
  );

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-ink/40 sm:place-items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="np-title"
        className="flex max-h-[94dvh] w-full flex-col border border-line-strong bg-surface-elevated sm:max-w-[40rem] sm:rounded-panel">
        <div className="border-b border-line px-4 py-2.5">
          <div className="flex items-center gap-3">
            <h2 id="np-title" className="label text-[1rem] font-semibold">Nuevo proyecto{mode && <span className="font-normal text-ink-subtle"> · paso {i + 1} de {total}</span>}</h2>
            <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={onClose} aria-label="Cerrar asistente"><IconClose /></button>
          </div>
          {mode && <div aria-hidden className="mt-2 h-0.5 bg-line"><div className="h-full bg-accent transition-[width]" style={{ width: `${((i + 1) / total) * 100}%` }} /></div>}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm">
          {step === "inicio" && (
            <div>
              <p className="label font-semibold text-ink">¿Cómo partimos?</p>
              {([["existente", "Ya tengo un proyecto", "Subo documentos o una URL oficial. La IA prellena nombre, ubicación, accesos y mitigaciones, con la página de donde sale cada dato. Yo reviso y corrijo."],
                ["planificar", "Quiero planificar", "Elijo dónde en el mapa, el tipo de lugar y qué quiero lograr. La IA propone un plan inicial que puedo editar."]] as const).map(([m, t, d]) => (
                <button key={m} type="button" onClick={() => pick(m)} className="mt-2.5 block w-full border border-line-strong p-3 text-left hover:bg-surface-hover">
                  <span className="label block text-[0.9375rem] font-semibold text-ink">{t}</span><span className="mt-0.5 block text-[0.8125rem] text-ink-muted">{d}</span>
                </button>
              ))}
            </div>
          )}

          {step === "docs" && (
            <div>
              <p className="label font-semibold text-ink">Documentos del proyecto</p>
              <p className="mt-0.5 text-[0.8125rem] text-ink-muted">Trae al menos uno: un PDF o una URL oficial (MOP, SEA, Diario Oficial).</p>
              <div className="mt-2 flex gap-2">
                <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Pegar URL oficial" aria-label="URL oficial" className="field min-w-0 flex-1 px-2 py-1.5 text-[0.8125rem]" />
                <button type="button" className="btn btn-secondary btn-sm" disabled={!url.trim() || loadingDoc !== null} onClick={() => addDoc("url", () => api.fetchDocument(url.trim())).then(() => setUrl(""))}>Traer</button>
              </div>
              <label className="btn btn-ghost btn-sm mt-1 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
                <input type="file" accept="application/pdf,image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addDoc("file", () => api.uploadDocument(f)); e.target.value = ""; }} />
                Subir PDF o imagen <span className="sr-only">desde tu equipo</span>
              </label>
              <details className="mt-2">
                <summary className="label cursor-pointer text-[0.8125rem] font-semibold">Fuentes oficiales sugeridas ({SUGGESTED_SOURCES.length})</summary>
                <ul className="mt-1 border-t border-line">
                  {SUGGESTED_SOURCES.map((s) => {
                    const added = docs.some((d) => d.url === s.url);
                    return (
                      <li key={s.url} className="flex items-center gap-2 border-b border-line py-1.5">
                        <span className="min-w-0 flex-1 text-[0.8125rem]"><span className="text-ink">{s.title}</span> <span className="text-ink-subtle">· {s.organismo} · {s.note}</span></span>
                        <button type="button" className="btn btn-secondary btn-sm" disabled={added || loadingDoc !== null} aria-busy={loadingDoc === s.url} onClick={() => addDoc(s.url, () => api.fetchDocument(s.url))}>{added ? "Agregado" : loadingDoc === s.url ? "Trayendo…" : "Traer"}</button>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-1 text-[0.75rem] text-ink-subtle">La URL responde y es PDF (verificado 2026-12-05); no garantiza que el contenido sirva para tu caso.</p>
              </details>
              {docs.length > 0 && (
                <div className="mt-3">
                  <p className="label text-[0.8125rem] font-semibold">En este proyecto ({docs.length})</p>
                  <ul>{docs.map((d) => (
                    <li key={d.id} className="flex items-center gap-2 border-t border-line py-1.5 text-[0.8125rem]">
                      <span className="min-w-0 flex-1 truncate" title={d.title}>{d.title}</span><StatusBadge status={d.status} />
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))} aria-label={`Quitar ${d.title}`}>Quitar</button>
                    </li>))}</ul>
                  <Field id="np-instr" label="Indicaciones para la IA (opcional)">
                    <textarea id="np-instr" value={instr} onChange={(e) => setInstr(e.target.value)} rows={2} className="field w-full p-2 text-[0.8125rem]" placeholder="p. ej.: céntrate en las mitigaciones de Holanda" />
                  </Field>
                </div>
              )}
              {working && <p aria-live="polite" className="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-muted"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-accent" />Leyendo documentos con Mistral y redactando con Inkling 2 Mini…</p>}
            </div>
          )}

          {step === "revisar" && mode === "existente" && edit && (
            <div>
              <p className="label font-semibold text-ink">Revisa y corrige lo que leyó la IA</p>
              <p className="mt-0.5 text-[0.8125rem] text-ink-muted">{provenance(pipeline)}. La IA no calcula cifras. Todo es un supuesto hasta que lo verifiques.</p>
              <Field id="np-name-e" label="Nombre del proyecto"><input id="np-name-e" value={name} onChange={(e) => setName(e.target.value)} className="field w-full px-2 py-1.5" /></Field>
              <Field id="np-addr-e" label="Ubicación (se confirma en el mapa)"><input id="np-addr-e" value={address} onChange={(e) => setAddress(e.target.value)} className="field w-full px-2 py-1.5" />
                {edit.ubicacion?.[0] && <p className="mt-0.5 text-[0.75rem] text-ink-subtle">{edit.ubicacion[0].citation ? `${docTitle(edit.ubicacion[0].citation.doc_id)}, p. ${edit.ubicacion[0].citation.page}` : "sin cita"} · {edit.ubicacion[0].status}</p>}</Field>
              {EDIT_GROUPS.map(([k, label]) => renderList(k, label))}
            </div>
          )}
          {step === "revisar" && mode === "planificar" && (
            <div>
              <p className="label font-semibold text-ink">Plan inicial</p>
              <p className="mt-0.5 text-[0.8125rem] text-ink-muted">{plan ? (pipeline?.text_model ? `${provenance(pipeline)}. Es una propuesta de trabajo, no una medida aprobada.` : "Plan genérico, sin IA: edítalo con tu información. No es una medida aprobada.") : "Sin plan de la IA: puedes escribir el tuyo."}</p>
              <Field id="np-name-p" label="Nombre del proyecto"><input id="np-name-p" value={name} onChange={(e) => setName(e.target.value)} className="field w-full px-2 py-1.5" /></Field>
              <Field id="np-res" label="Resumen"><textarea id="np-res" rows={3} className="field w-full p-2 text-[0.8125rem]" value={plan?.resumen ?? ""} onChange={(e) => setPlan((p) => ({ ...(p ?? {}), resumen: e.target.value }))} /></Field>
              {renderPlanList("preguntas_clave", "Preguntas clave")}
              {renderPlanList("medidas_iniciales", "Medidas iniciales a probar")}
              {renderPlanList("datos_faltantes", "Datos que faltan")}
            </div>
          )}

          {step === "ubicacion" && (
            <div>
              <p className="label font-semibold text-ink">¿Dónde está?</p>
              <p className="mt-0.5 text-[0.8125rem] text-ink-muted">Busca la dirección o haz clic en el mapa (puedes arrastrar el marcador). Es obligatorio.</p>
              <div className="mt-2"><LocationPicker value={pt} onChange={setPt} onPlace={(i) => { setAddress(i.address); if (i.comuna) setComuna(i.comuna); }} /></div>
              <p className="mt-1 text-[0.75rem] text-ink-subtle">{pt ? `Punto elegido: ${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)}` : "Aún no eliges un punto."}</p>
              <div className="grid gap-x-3 sm:grid-cols-[1fr_10rem]">
                <Field id="np-addr" label="Dirección"><input id="np-addr" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="p. ej.: Av. Andrés Bello 2425" className="field w-full px-2 py-1.5" /></Field>
                <Field id="np-com" label="Comuna"><input id="np-com" value={comuna} onChange={(e) => setComuna(e.target.value)} placeholder="Providencia" className="field w-full px-2 py-1.5" /></Field>
              </div>
              {pt && near && (
                <p className={`mt-2 border-l-2 px-2 py-1.5 text-[0.8125rem] ${far ? "border-warning bg-warning-soft text-ink" : "border-line-strong text-ink-muted"}`}>
                  {near.failed ? "No pude buscar la red más cercana; se usará una red de plantilla (supuesto)."
                    : <>Red simulable más cercana: <b className="font-semibold">{baseName()}</b>{near.base?.distancia_m != null && <> a {Math.round(near.base.distancia_m).toLocaleString("es-CL")} m</>}.{" "}
                      {far ? (near.base?.aviso ?? "Queda lejos: se usa la red de plantilla (supuesto), no la red real del lugar.") : ""}</>}
                </p>
              )}
            </div>
          )}

          {step === "plan" && (
            <div>
              <p className="label font-semibold text-ink">¿Qué quieres lograr?</p>
              <fieldset className="mt-2"><legend className="label text-[0.8125rem] font-semibold">Tipo de lugar</legend>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {TIPOS.map(({ v: t, label }) => (
                    <label key={t} className={`cursor-pointer rounded-control border px-2.5 py-1 text-[0.8125rem] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)] ${tipo === t ? "border-accent bg-accent-soft font-semibold text-ink" : "border-line-strong text-ink-muted"}`}>
                      <input type="radio" name="np-tipo" className="sr-only" checked={tipo === t} onChange={() => setTipo(t)} />{label}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field id="np-obj" label="Objetivo"><textarea id="np-obj" rows={3} value={objetivo} onChange={(e) => setObjetivo(e.target.value)} className="field w-full p-2 text-[0.8125rem]" placeholder="p. ej.: que la fila de entrada al estacionamiento no bloquee la calle en hora punta" /></Field>
              {working && <p aria-live="polite" className="mt-2 flex items-center gap-2 text-[0.8125rem] text-ink-muted"><span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-accent" />Redactando plan con Inkling 2 Mini…</p>}
            </div>
          )}

          {step === "crear" && (
            <div>
              <p className="label font-semibold text-ink">Listo para crear</p>
              <Field id="np-name" label="Nombre del proyecto"><input id="np-name" value={name} onChange={(e) => setName(e.target.value)} className="field w-full px-2 py-1.5" placeholder="p. ej.: Acceso mall, mitigación Holanda" /></Field>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.8125rem]">
                <dt className="text-ink-subtle">Ubicación</dt><dd>{address}{comuna ? `, ${comuna}` : ""}</dd>
                <dt className="text-ink-subtle">Red para simular</dt><dd>{baseName()}{far && <span className="text-warning"> · red de plantilla, supuesto</span>}</dd>
              </dl>
              {hasAi && (
                <label className="mt-3 flex items-start gap-2 text-[0.8125rem] font-medium">
                  <input type="checkbox" className="mt-0.5" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                  Revisé lo que propuso la IA: queda guardado como notas y como supuesto, no como dato verificado
                </label>
              )}
            </div>
          )}
          {err && <p role="alert" className="mt-3 border-l-2 border-negative bg-negative-soft px-2 py-1.5 text-[0.8125rem] text-ink">{err}</p>}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-4 py-2.5">
          <button type="button" className="btn btn-ghost" onClick={() => { setErr(null); if (!mode) onClose(); else if (i === 0) setMode(null); else setI(i - 1); }}>{!mode ? "Cancelar" : i === 0 ? "Cambiar camino" : "Atrás"}</button>
          <div className="ml-auto flex items-center gap-2">
            {step === "docs" && <button type="button" className="btn btn-ghost" onClick={() => { setErr(null); setI(2); }} title="Seguir sin leer los documentos">Omitir lectura</button>}
            {step === "plan" && <button type="button" className="btn btn-ghost" onClick={() => { setErr(null); setI(2); }}>Escribir mi plan</button>}
            {mode && step !== "crear" && step !== "docs" && step !== "plan" && <button type="button" className="btn btn-primary" onClick={() => setI(i + 1)} disabled={nextDisabled}>Siguiente</button>}
            {step === "docs" && <button type="button" className="btn btn-primary" onClick={readDocs} disabled={working || nextDisabled} aria-busy={working}>{working ? "Leyendo…" : "Leer con IA"}</button>}
            {step === "plan" && <button type="button" className="btn btn-primary" onClick={draftPlan} disabled={working || nextDisabled} aria-busy={working}>{working ? "Redactando…" : "Proponer plan con IA"}</button>}
            {step === "crear" && <button type="button" className="btn btn-primary" onClick={create} disabled={busy || !name.trim() || !locOk || (hasAi && !reviewed)} aria-busy={busy}>{busy ? "Creando…" : "Crear proyecto"}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
