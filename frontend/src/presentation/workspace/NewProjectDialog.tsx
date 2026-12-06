import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CitedValue, DraftPipeline, HitEnrichment, NearestBase, PlanDraft, ProjectDraft, ProjectSummary, PublicDocumentPreview, PublicProjectHit, SourceDocument, Tipo } from "../../domain/types";
import { api, ApiError } from "../../infrastructure/api/client";
import { SUGGESTED_SOURCES } from "../../application/suggestedSources";
import { StatusBadge } from "../dashboard/StatusBadge";
import { LocationPicker } from "../map/LocationPicker";
import { IconClose } from "../ui/icons";
import { LoadingBanner, LoadingBar, SkeletonLines, Spinner } from "../ui/Loading";
import { TypePicker, fromType, type Chosen } from "./TypePicker";
import { PROJECT_TYPES, norm } from "../../application/projectTypes";
import { choiceFromExtraction, originLabel, type ExtractionInfo } from "../../application/extractionInfo";
import { AreaPanel, useAreaZone, type AreaTipo } from "./AreaPanel";
import { PANEL } from "./Surface";
import { TabList } from "./Tabs";
import { checkStep } from "../../application/newProjectSteps";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const is404 = (e: unknown) => e instanceof ApiError && (e.status === 404 || e.status === 405);
/** Texto de fallo: si el mensaje ya está redactado para personas se muestra solo; si no, con su encabezado. */
const fail = (e: unknown, head: string) => (e instanceof ApiError && e.friendly ? e.message : `${head}: ${msg(e)}`);
const modelLabel = (m?: string | null) => (!m ? null : /inkling/i.test(m) ? "IA" : /mistral/i.test(m) ? "IA" : m);
const provenance = (p?: DraftPipeline | null) => {
  const o = modelLabel(p?.ocr_model), t = modelLabel(p?.text_model);
  return o && t ? `Leído por ${o} → redactado por ${t}` : `Redactado por ${t ?? o ?? "el asistente IA"}`;
};
const asList = (v: unknown): CitedValue[] => (Array.isArray(v) ? (v as CitedValue[]) : v ? [v as CitedValue] : []);
const EDIT_GROUPS: [keyof ProjectDraft, string][] = [
  ["costos", "Costos e inversión"],
  ["supuestos_clave", "Supuestos clave"],
  ["accesos", "Accesos"],
  ["pistas", "Pistas"],
  ["fases_semaforo", "Fases de semáforo"],
  ["demanda", "Demanda"],
  ["mitigaciones", "Mitigaciones exigidas"],
];
/** El plan con IA solo conoce 3 tipos: "barrio" se pide como corredor. */
const PLAN_TIPO: Record<AreaTipo, Tipo> = { cruce: "interseccion", acceso: "acceso_comercial", corredor: "corredor", barrio: "corredor" };
const detectType = (txt: string, fallbackLabel: string): Chosen => {
  const n = norm(txt);
  let best: { p: (typeof PROJECT_TYPES)[number]; len: number } | null = null;
  for (const p of PROJECT_TYPES) for (const w of [p.label, ...p.words]) { const k = norm(w); if (k.length > 2 && n.includes(k) && (!best || k.length > best.len)) best = { p, len: k.length }; }
  return best ? fromType(best.p) : { key: "libre", label: fallbackLabel || "Proyecto", base: "acceso", catalogId: null };
};
const NEAR_LIMIT_M = 1500;
const ROUTES = [
  ["existente", "buscar", "Buscar una obra o proyecto existente", "Necesitas: nombre o ciudad de la obra.", "Obtienes: fichas oficiales de organismos chilenos, vista previa y datos extraídos con citas por página."],
  ["existente", "subir", "Subir documentos o pegar URL oficial", "Necesitas: un PDF (EISTU/IMIV, decreto, resolución) o su URL oficial.", "Obtienes: accesos, pistas, semáforos y mitigaciones con cita por página."],
  ["planificar", "buscar", "Planificar desde cero en el mapa", "Necesitas: tipo de intervención y un punto en Chile.", "Obtienes: red real desde OpenStreetMap y un plan inicial para simular Base vs Propuesta con los mismos viajes."],
] as const;

type Mode = "existente" | "planificar";
type DocTab = "buscar" | "subir" | "catalogo" | "recientes";
type Edit = Record<string, CitedValue[]>;

interface Props {
  projects: ProjectSummary[]; busy: boolean; onClose: () => void;
  onCreate: (body: Parameters<typeof api.createProject>[0], notes: string) => Promise<boolean>;
}

const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="mt-3"><label htmlFor={id} className="label block text-body font-semibold text-ink">{label}</label><div className="mt-1">{children}</div></div>
);

const DOCUMENT_FILTERS_UNUSED = false;
void DOCUMENT_FILTERS_UNUSED;
type DocumentResult = Pick<PublicProjectHit,
  "title" | "url" | "organismo" | "snippet" | "is_pdf" |
  "doc_category" | "is_specific_work" | "simulability" | "why_category"
>;

const CATEGORY_LABELS = {
  obra_proyecto: "Obra o proyecto",
  estudio_impacto: "Impacto y mitigaciones",
  bases_licitacion: "Bases de licitación",
  normativa_manual: "Normativa o manual",
  administrativo_otro: "Administrativo u otro",
} satisfies Record<NonNullable<PublicProjectHit["doc_category"]>, string>;

const SIMULABILITY_LABELS = {
  alta: { label: "Base para configurar simulación", color: "bg-positive-soft text-positive" },
  parcial: { label: "Faltan datos para simular", color: "bg-warning-soft text-warning" },
  solo_referencia: { label: "Solo referencia", color: "bg-surface-sunken text-ink-muted" },
} satisfies Record<NonNullable<PublicProjectHit["simulability"]>, { label: string; color: string }>;

function isWorkCandidate(hit: DocumentResult) {
  return hit.doc_category !== "normativa_manual" && hit.doc_category !== "administrativo_otro"
    && hit.simulability !== "solo_referencia" && hit.is_specific_work !== false;
}

const CATALOG_RESULTS: DocumentResult[] = SUGGESTED_SOURCES.map((source) => ({
  ...source, is_pdf: true, snippet: "",
})).filter(isWorkCandidate);

const PAGE_SIZE = 6;
type PreviewState = { hit: DocumentResult; data?: PublicDocumentPreview; loading?: boolean; error?: string };

function DocumentResults({ hits, docs, loadingDoc, addingMany = false, enrich, enriching = false, onAdd, onOpenPreview }: {
  hits: DocumentResult[];
  docs: SourceDocument[];
  loadingDoc: string | null;
  addingMany?: boolean;
  enrich?: Record<string, HitEnrichment>;
  enriching?: boolean;
  onAdd: (url: string) => void;
  onOpenPreview?: (hit: DocumentResult, trigger: HTMLButtonElement | null) => void;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [hits]);
  const works = hits.filter(isWorkCandidate);
  const visible = works.length > 0 ? works : hits;
  const totalPages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const slice = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-meta text-ink-muted">
        <p aria-live="polite">
          {visible.length === 0
            ? "Sin obras ni proyectos para mostrar."
            : `Página ${currentPage} de ${totalPages} · ${visible.length} obras y proyectos`}
        </p>
      </div>
      {slice.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {slice.map((hit) => {
            const added = docs.some((doc) => doc.url === hit.url);
            const level = hit.simulability && SIMULABILITY_LABELS[hit.simulability];
            const ai = enrich?.[hit.url];
            const aiRead = !!ai?.read && !!(ai.ai_title || ai.ai_summary);
            return (
              <li key={hit.url} className="flex flex-wrap items-start gap-3 py-2.5">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="text-title font-semibold leading-snug text-ink">{aiRead && ai.ai_title ? ai.ai_title : hit.title}</p>
                  {aiRead && ai.ai_title && ai.ai_title !== hit.title && (
                    <p className="mt-0.5 text-meta text-ink-subtle">Archivo oficial: {hit.title}</p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-meta">
                    <span className="rounded-full border border-line-strong bg-surface-elevated px-2 py-0.5 font-semibold text-ink">{hit.organismo}</span>
                    <span className="text-ink-subtle">PDF oficial</span>
                    <span className="rounded-full border border-line px-2 py-0.5 text-ink-muted">
                      {hit.doc_category ? CATEGORY_LABELS[hit.doc_category] : "Sin categoría"}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 ${level ? level.color : "border border-line text-ink-muted"}`}>
                      {level ? level.label : "Por verificar"}
                    </span>
                  </div>
                  {aiRead && ai.ai_summary ? (
                    <p className="mt-1.5 text-meta leading-relaxed text-ink-muted">
                      {ai.ai_summary} <span className="text-ink-subtle">(Resumen estimado por IA tras leer {ai.pages_read} pág. del PDF)</span>
                    </p>
                  ) : hit.snippet ? (
                    <p className="mt-1.5 line-clamp-2 text-meta leading-relaxed text-ink-muted">{hit.snippet}</p>
                  ) : hit.why_category ? (
                    <p className="mt-1.5 text-meta text-ink-muted">{hit.why_category}</p>
                  ) : null}
                  {enriching && !ai && <p className="mt-1.5 text-meta text-ink-subtle" aria-live="polite">Leyendo el PDF…</p>}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {hit.is_pdf && (
                    <>
                      {onOpenPreview && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => onOpenPreview(hit, e.currentTarget)}>
                          Vista previa<span className="sr-only"> de {hit.title}</span>
                        </button>
                      )}
                      <button type="button" className="btn btn-secondary btn-sm"
                        disabled={added || loadingDoc !== null || addingMany} aria-busy={loadingDoc === hit.url}
                        onClick={() => onAdd(hit.url)}>
                        {added ? "Agregado ✓" : loadingDoc === hit.url ? "Trayendo…" : "Agregar PDF"}
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {totalPages > 1 && (
        <nav aria-label="Paginación de resultados" className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button type="button" className="btn btn-secondary btn-sm" disabled={currentPage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Anterior
          </button>
          <div className="flex flex-wrap items-center gap-1">
            {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((n) => (
              <button key={n} type="button" aria-current={n === currentPage ? "page" : undefined} onClick={() => setPage(n)}
                className={`btn btn-sm min-w-8 px-2 ${n === currentPage ? "border-accent bg-accent-soft font-semibold text-ink" : "btn-ghost text-ink-muted"}`}>
                {n}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-secondary btn-sm" disabled={currentPage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
            Siguiente
          </button>
        </nav>
      )}
    </div>
  );
}

function DocumentPreviewPage({ preview, hasParent, docs, loadingDoc, addingMany, batchProgress, onBack, onAdd, onAddMany, onPreviewPdf }: {
  preview: PreviewState;
  hasParent: boolean;
  docs: SourceDocument[];
  loadingDoc: string | null;
  addingMany: boolean;
  batchProgress: { done: number; total: number; ok: number } | null;
  onBack: () => void;
  onAdd: (url: string) => void;
  onAddMany: (urls: string[]) => void;
  onPreviewPdf: (pdf: PublicProjectHit) => void;
}) {
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => { panelRef.current?.focus(); }, [preview.hit.url]);
  const addedSelf = docs.some((doc) => doc.url === preview.hit.url);
  const linked = preview.data?.linked_pdfs ?? [];
  const pendingUrls = linked.map((p) => p.url).filter((u) => !docs.some((d) => d.url === u));
  const level = preview.hit.simulability && SIMULABILITY_LABELS[preview.hit.simulability];

  return (
    <section ref={panelRef} tabIndex={-1} aria-label="Vista previa del documento" className="space-y-4 outline-none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
          {hasParent ? "← Volver a la concesión" : "← Volver a resultados"}
        </button>
        <a className="btn btn-secondary btn-sm" href={preview.hit.url} target="_blank" rel="noopener noreferrer">
          {preview.hit.is_pdf ? "Abrir PDF original" : "Abrir ficha oficial"}<span className="sr-only"> (nueva pestaña)</span>
        </a>
      </div>

      <header className="space-y-2 rounded-panel border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center gap-1.5 text-meta">
          <span className="rounded-full border border-line-strong bg-surface-elevated px-2.5 py-0.5 font-semibold text-ink">{preview.data?.organismo || preview.hit.organismo}</span>
          <span className="rounded-full border border-line px-2.5 py-0.5 text-ink-muted">{preview.hit.doc_category ? CATEGORY_LABELS[preview.hit.doc_category] : "Sin categoría"}</span>
          <span className={`rounded-full px-2.5 py-0.5 ${level ? level.color : "border border-line text-ink-muted"}`}>{level ? level.label : "Por verificar"}</span>
        </div>
        <h3 className="text-title font-semibold leading-snug text-ink">{preview.data?.title || preview.hit.title}</h3>
        {preview.data?.note && <p className="text-meta text-ink-subtle">{preview.data.note}</p>}
      </header>

      <div aria-live="polite" className="rounded-panel border border-line bg-surface p-4">
        <p className="label mb-2 text-meta font-semibold uppercase tracking-wide text-ink-muted">Extracto / Vista previa</p>
        {preview.loading ? (
          <div className="space-y-3">
            <LoadingBar label="Cargando vista previa" />
            <SkeletonLines lines={4} />
          </div>
        ) : (
          <div className="space-y-2 text-body leading-relaxed text-ink-muted">
            {preview.error && <p role="alert" className="text-negative">{preview.error}</p>}
            <p className="max-h-[14rem] overflow-y-auto whitespace-pre-line pr-1">{preview.data?.summary || preview.hit.snippet || "No hay resumen disponible para esta URL. Puedes abrir el documento original o agregarlo para lectura OCR con IA."}</p>
          </div>
        )}
      </div>

      {preview.hit.is_pdf && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-panel border border-line bg-surface p-3.5">
          <p className="text-body text-ink-muted">
            {addedSelf ? "Este PDF ya está en tu lista de extracción." : "Si este documento corresponde a la obra, agrégalo para extraer datos con IA."}
          </p>
          <button type="button" className="btn btn-primary btn-sm" disabled={addedSelf || loadingDoc !== null || addingMany} aria-busy={loadingDoc === preview.hit.url} onClick={() => onAdd(preview.hit.url)}>
            {addedSelf ? "Agregado al proyecto ✓" : loadingDoc === preview.hit.url ? "Trayendo…" : "Confirmar y agregar PDF"}
          </button>
        </div>
      )}

      {linked.length > 0 && (
        <div className="space-y-3 rounded-panel border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="label text-title font-semibold text-ink">PDFs oficiales de esta concesión ({linked.length})</h4>
              <p className="text-meta text-ink-muted">Agrega todos los PDFs de la concesión de una vez o abre la vista previa individual de cada documento.</p>
            </div>
            {pendingUrls.length > 0 ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={addingMany || loadingDoc !== null} aria-busy={addingMany} onClick={() => onAddMany(pendingUrls)}>
                {addingMany && <Spinner />}
                {addingMany ? "Agregando todos…" : `Agregar todos los PDFs (${pendingUrls.length})`}
              </button>
            ) : (
              <span className="text-meta font-semibold text-positive">Todos agregados ✓ · Pulsa Continuar abajo</span>
            )}
          </div>
          {addingMany && batchProgress && (
            <LoadingBanner compact title="Descargando documentos de la concesión…"
              detail={`${batchProgress.ok} agregados correctamente`}
              stepLabel={`${batchProgress.done}/${batchProgress.total}`}
              progress={(batchProgress.done / Math.max(1, batchProgress.total)) * 100} />
          )}
          <ul className="divide-y divide-line border-t border-line">
            {linked.map((pdf) => {
              const addedPdf = docs.some((d) => d.url === pdf.url);
              return (
                <li key={pdf.url} className="flex flex-wrap items-center gap-2 py-2.5">
                  <span className="min-w-0 flex-1 text-body text-ink">{pdf.title}</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPreviewPdf(pdf)}>
                    Vista previa<span className="sr-only"> de {pdf.title}</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={addedPdf || loadingDoc !== null || addingMany} aria-busy={loadingDoc === pdf.url} onClick={() => onAdd(pdf.url)}>
                    {addedPdf ? "Agregado ✓" : loadingDoc === pdf.url ? "Trayendo…" : "Agregar PDF"}<span className="sr-only"> {pdf.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Onboarding de "Nuevo proyecto": búsqueda pública (MOP/Croma), subida de PDFs con extracción Mistral+Inkling o planificación desde cero. */
export function NewProjectDialog({ projects, busy, onClose, onCreate }: Props) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [docTab, setDocTab] = useState<DocTab>("buscar");
  const [docEntry, setDocEntry] = useState<"buscar" | "subir">("buscar");
  const [i, setI] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  // búsqueda pública unificada
  const [searchQ, setSearchQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchRes, setSearchRes] = useState<{ mode: string; note: string; hits: PublicProjectHit[] } | null>(null);
  const [enrich, setEnrich] = useState<Record<string, HitEnrichment>>({});
  const [enriching, setEnriching] = useState(false);
  const enrichSeq = useRef(0);
  // documentos + borrador (existente)
  const [docs, setDocs] = useState<SourceDocument[]>([]);
  const [recentDocs, setRecentDocs] = useState<SourceDocument[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [recentError, setRecentError] = useState(false);
  const [url, setUrl] = useState("");
  const [extraction, setExtraction] = useState<ExtractionInfo | null>(null);
  const [loadingDoc, setLoadingDoc] = useState<string | null>(null);
  const [addingMany, setAddingMany] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; ok: number } | null>(null);
  const [previewStack, setPreviewStack] = useState<PreviewState[]>([]);
  const previewSeq = useRef(0);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const [working, setWorking] = useState(false);
  const [pipeline, setPipeline] = useState<DraftPipeline | null>(null);
  const [draftDocs, setDraftDocs] = useState<SourceDocument[]>([]);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [rangoHorario, setRangoHorario] = useState("");
  const [horizonte, setHorizonte] = useState("");
  // ubicación
  const [pt, setPt] = useState<{ lat: number; lon: number } | null>(null);
  const [address, setAddress] = useState("");
  const [comuna, setComuna] = useState("");
  const [locationSuggestion, setLocationSuggestion] = useState<{ lat: number; lon: number; label: string; comuna: string; onlyComuna: boolean } | null>(null);
  const [locationSearch, setLocationSearch] = useState<"idle" | "searching" | "empty" | "error">("idle");
  const locationSearchSeq = useRef(0);
  const [near, setNear] = useState<{ base: NearestBase | null; failed: boolean } | null>(null);
  // plan (planificar)
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const tipo: AreaTipo | null = chosen?.base ?? null;
  const descripcion = chosen ? `${chosen.label}${chosen.descripcion && chosen.key !== "libre" ? `. ${chosen.descripcion}` : ""}` : "";
  const [objetivo, setObjetivo] = useState("");
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  // crear
  const [name, setName] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const steps = mode === "existente" ? ["docs", "ubicacion", "revisar", "crear"] : mode === "planificar" ? ["tipo", "ubicacion", "plan", "revisar", "crear"] : [];
  const z = useAreaZone(pt, tipo ?? "acceso", address, descripcion);
  const step = mode ? steps[i] : "inicio";
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    return () => prev?.focus?.();
  }, []);
  const onDialogKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (e.key !== "Tab" || !box.current) return;
    const f = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]):not([type=file]),textarea:not([disabled]),select:not([disabled]),summary,[tabindex]:not([tabindex='-1'])")].filter((x) => x.offsetParent !== null || x === document.activeElement);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (e.shiftKey && (cur === first || !box.current.contains(cur))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (cur === last || !box.current.contains(cur))) { e.preventDefault(); first.focus(); }
  };
  useEffect(() => {
    const m = box.current?.querySelector<HTMLElement>("main");
    const head = m?.querySelector<HTMLElement>("p.label");
    if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); return; }
    m?.querySelector<HTMLElement>("input:not([type=file]),button:not([disabled]),textarea")?.focus();
  }, [step]);

  useEffect(() => {
    if (step !== "docs" || docTab !== "recientes") return;
    let live = true;
    setLoadingRecent(true);
    setRecentError(false);
    api.recentDocuments().then((items) => { if (live) setRecentDocs(items); })
      .catch(() => { if (live) setRecentError(true); })
      .finally(() => { if (live) setLoadingRecent(false); });
    return () => { live = false; };
  }, [step, docTab]);

  useEffect(() => {
    if (!pt) { setNear(null); return; }
    let live = true;
    api.nearestBase(pt.lat, pt.lon).then((b) => { if (live) setNear({ base: b, failed: false }); }).catch(() => { if (live) setNear({ base: null, failed: true }); });
    return () => { live = false; };
  }, [pt?.lat, pt?.lon]);

  const fallbackBase = projects.find((p) => p.kind === "demo") ?? projects[0];
  const baseId = (): string => {
    if (z.chosen) return z.chosen.case_id ?? `area:${z.chosen.id}`;
    const b = near?.base;
    if (b?.project_id) return b.project_id;
    if (b?.id) return b.id;
    if (b?.base_case_id) return `demo:${b.base_case_id}`;
    return fallbackBase?.id ?? "";
  };
  const baseName = () => z.chosen ? `${z.chosen.name} (red armada desde OpenStreetMap)` : near?.base?.name ?? projects.find((p) => p.id === baseId())?.name ?? "una red de plantilla";
  const far = !z.chosen && (!near?.base || (near.base.distancia_m ?? 0) > NEAR_LIMIT_M || !!near.base.aviso);

  const runSearch = async () => {
    if (searchQ.trim().length < 2) return;
    setSearching(true); setErr(null); setPreviewStack([]);
    try {
      const r = await api.searchPublicProjects(searchQ.trim(), "todos", 20);
      setSearchRes({ mode: r.mode, note: r.note, hits: r.hits });
      const seq = ++enrichSeq.current;
      setEnrich({});
      if (r.hits.length > 0) {
        setEnriching(true);
        void api.enrichPublicHits(searchQ.trim(), r.hits)
          .then((e) => { if (seq === enrichSeq.current) setEnrich(Object.fromEntries(e.enrichments.map((x) => [x.url, x]))); })
          .catch(() => { /* sin IA se conservan los títulos oficiales */ })
          .finally(() => { if (seq === enrichSeq.current) setEnriching(false); });
      }
    } catch (e) {
      setErr(is404(e) ? "La búsqueda pública no está disponible en el servidor." : fail(e, "No se pudo buscar"));
    } finally { setSearching(false); }
  };

  const openPreview = async (hit: DocumentResult, push = false, trigger?: HTMLButtonElement | null) => {
    if (trigger) previewTrigger.current = trigger;
    const reqId = ++previewSeq.current;
    const initial: PreviewState = { hit, loading: true };
    setPreviewStack((prev) => (push ? [...prev, initial] : [initial]));
    const replaceTop = (next: PreviewState) => {
      if (reqId !== previewSeq.current) return;
      setPreviewStack((prev) => (prev.length ? [...prev.slice(0, -1), next] : [next]));
    };
    try {
      const data = await api.previewPublicDocument(hit.url);
      replaceTop({ hit, data });
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 405)) replaceTop({ hit });
      else replaceTop({ hit, error: fail(error, "No se pudo cargar la vista previa") });
    }
  };
  const closePreviewStep = () => {
    previewSeq.current += 1;
    setPreviewStack((prev) => {
      if (prev.length <= 1) {
        requestAnimationFrame(() => previewTrigger.current?.focus());
        return [];
      }
      return prev.slice(0, -1);
    });
  };

  const addDoc = async (key: string, fn: () => Promise<SourceDocument>) => {
    setLoadingDoc(key); setErr(null);
    try { const d = await fn(); setDocs((x) => (x.some((y) => y.url === d.url || y.id === d.id) ? x : [...x, d])); }
    catch (e) {
      const m = msg(e);
      if (is404(e)) setErr("Esta función aún no está disponible en el servidor. Puedes seguir sin documentos.");
      else if ((e as { status?: number })?.status === 502 || /La fuente respondió HTTP (5\d\d|404)/.test(m)) setErr("El portal oficial respondió con error para ese archivo (suele pasar en algunos PDFs antiguos del SEIA). Prueba otro resultado o abre «Vista previa» en una ficha de proyecto.");
      else setErr(fail(e, "No se pudo traer el documento"));
    }
    finally { setLoadingDoc(null); }
  };
  const addManyDocs = async (urls: string[]) => {
    const room = Math.max(0, 25 - docs.length);
    const targets = urls.filter((u) => !docs.some((d) => d.url === u)).slice(0, room);
    if (!targets.length) {
      if (docs.length >= 25) setErr("Ya tienes el máximo de 25 documentos en este proyecto.");
      return;
    }
    setAddingMany(true); setErr(null);
    setBatchProgress({ done: 0, total: targets.length, ok: 0 });
    let done = 0;
    let okCount = 0;
    const settled = await Promise.allSettled(
      targets.map(async (u) => {
        try {
          const doc = await api.fetchDocument(u);
          okCount += 1;
          return doc;
        } finally {
          done += 1;
          setBatchProgress({ done, total: targets.length, ok: okCount });
        }
      }),
    );
    const okDocs = settled.filter((r): r is PromiseFulfilledResult<SourceDocument> => r.status === "fulfilled").map((r) => r.value);
    if (okDocs.length) {
      setDocs((prev) => {
        const next = [...prev];
        for (const d of okDocs) if (!next.some((x) => x.url === d.url || x.id === d.id) && next.length < 25) next.push(d);
        return next;
      });
    }
    const failed = settled.length - okDocs.length;
    if (failed > 0) setErr(`Agregué ${okDocs.length} PDF(s); ${failed} no pudieron descargarse desde la fuente oficial.`);
    else if (urls.length > targets.length) setErr(`Agregué ${okDocs.length} PDF(s) (tope de 25 documentos por proyecto).`);
    setAddingMany(false);
    setBatchProgress(null);
  };
  const readDocs = async () => {
    const selectedTitle = previewStack[0]?.hit.title ?? "";
    setWorking(true); setErr(null); setPreviewStack([]);
    try {
      const r = await api.projectDraft(docs.map((d) => d.id), chosen?.label ?? "");
      const e: Edit = {};
      for (const [k] of EDIT_GROUPS) e[k] = asList(r.draft[k]);
      e.nombre = asList(r.draft.nombre); e.ubicacion = asList(r.draft.ubicacion);
      e.rango_horario = asList(r.draft.rango_horario); e.horizonte = asList(r.draft.horizonte);
      setEdit(e); setPipeline(r.pipeline); setDraftDocs(r.documents.length ? r.documents : docs);
      setName(e.nombre[0]?.value ?? "");
      setAddress((a) => a || r.draft.location?.address?.value || e.ubicacion[0]?.value || "");
      setComuna((c) => c || r.draft.location?.comuna?.value || "");
      setRangoHorario(e.rango_horario[0]?.value ?? "");
      setHorizonte(e.horizonte[0]?.value ?? "");
      setExtraction(r.extraction ?? null);
      const byText = detectType([e.nombre[0]?.value, e.ubicacion[0]?.value, ...(e.accesos ?? []).map((c) => c.value)].filter(Boolean).join(" "), e.nombre[0]?.value ?? "");
      const byAi = r.extraction ? detectType(r.extraction.tipo_detectado, r.extraction.tipo_detectado) : null;
      setChosen(choiceFromExtraction(r.extraction, byAi?.catalogId ? byAi : null) ?? byText);
      const where = (r.draft.location?.address?.value || e.ubicacion[0]?.value || "").trim();
      const district = (r.draft.location?.comuna?.value || "").trim();
      const projectName = (selectedTitle || e.nombre[0]?.value || "").replace(/^(?:primera|segunda|tercera|cuarta|quinta)\s+concesi[oó]n\s+/i, "").trim();
      const query = [where, district && !where.toLocaleLowerCase().includes(district.toLocaleLowerCase()) ? district : ""].filter(Boolean).join(", ");
      const queries = [...new Set([query, projectName, district].filter(Boolean).map((q) => q.slice(0, 200)))];
      const searchId = ++locationSearchSeq.current;
      setLocationSuggestion(null);
      if (queries.length && !pt) {
        setLocationSearch("searching");
        void (async () => {
          let results: Awaited<ReturnType<typeof api.geocode>> = [];
          let onlyComuna = false;
          for (let index = 0; index < queries.length; index += 1) {
            if (index) await new Promise((resolve) => window.setTimeout(resolve, 1100));
            if (searchId !== locationSearchSeq.current) return;
            results = await api.geocode(queries[index]);
            if (results.length) { onlyComuna = queries[index] === district; break; }
          }
          if (searchId !== locationSearchSeq.current) return;
          const place = results[0];
          if (!place) { setLocationSearch("empty"); return; }
          setLocationSuggestion({ lat: place.lat, lon: place.lon, label: place.label, comuna: district || place.comuna || "", onlyComuna });
          setLocationSearch("idle");
        })().catch(() => { if (searchId === locationSearchSeq.current) setLocationSearch("error"); });
      } else setLocationSearch("idle");
      setI(1);
    } catch (e) { setErr(is404(e) ? "La lectura con IA aún no está disponible. Puedes crear el proyecto sin borrador." : fail(e, "No se pudo leer con IA")); }
    finally { setWorking(false); }
  };
  const draftPlan = async () => {
    if (!pt) return;
    setWorking(true); setErr(null);
    try {
      const r = await api.planDraft({ ...pt, address, comuna }, PLAN_TIPO[tipo ?? "acceso"], descripcion ? `${descripcion}. ${objetivo}` : objetivo);
      setPlan(r.draft); setPipeline(r.pipeline ?? null); setName((n) => n || r.draft.nombre || ""); setI(3);
    } catch (e) { setErr(is404(e) ? "El plan con IA aún no está disponible en el servidor. Puedes crear el proyecto y escribir tu plan después." : fail(e, "No se pudo redactar el plan")); }
    finally { setWorking(false); }
  };

  const docTitle = (id: string) => draftDocs.find((d) => d.id === id)?.title ?? "documento";
  const setItem = (k: string, idx: number, v: string) => setEdit((e) => e && { ...e, [k]: e[k].map((c, j) => (j === idx ? { ...c, value: v } : c)) });
  const dropItem = (k: string, idx: number) => setEdit((e) => e && { ...e, [k]: e[k].filter((_, j) => j !== idx) });
  const setPlanList = (k: "preguntas_clave" | "medidas_iniciales" | "datos_faltantes", v: string[]) => setPlan((p) => ({ ...(p ?? {}), [k]: v }));

  const notes = (() => {
    if (mode === "existente" && edit) {
      const meta = [
        rangoHorario.trim() ? `Rango horario: ${rangoHorario.trim()} [${edit.rango_horario?.[0]?.status ?? "supuesto"}]` : "",
        horizonte.trim() ? `Horizonte: ${horizonte.trim()} [${edit.horizonte?.[0]?.status ?? "supuesto"}]` : "",
      ].filter(Boolean);
      const lines = EDIT_GROUPS.flatMap(([k, label]) => (edit[k] ?? []).map((c) => `${label}: ${c.value} [${c.status}${c.citation ? `; ${docTitle(c.citation.doc_id)}, p. ${c.citation.page}` : "; sin cita"}]`));
      const all = [...meta, ...lines];
      return all.length ? `Borrador leído con IA, no verificado:\n${all.join("\n")}` : "";
    }
    if (mode === "planificar" && plan) {
      const l = (t: string, xs?: string[]) => (xs?.length ? `${t}:\n- ${xs.join("\n- ")}` : "");
      return [pipeline?.text_model ? "Plan inicial redactado con IA, no verificado." : "Plan genérico, sin IA, no verificado.", plan.resumen ?? "", l("Preguntas clave", plan.preguntas_clave), l("Medidas iniciales", plan.medidas_iniciales), l("Datos faltantes", plan.datos_faltantes)].filter(Boolean).join("\n");
    }
    return "";
  })();
  const create = async () => {
    if (!pt) return;
    const sourceDocs = draftDocs.length ? draftDocs : docs;
    const documents = sourceDocs.map((d) => ({
      title: d.title, url: d.url, source: d.source || d.organismo || "usuario",
      fetched_at: d.fetched_at, status: d.status,
    }));
    const ok = await onCreate({
      from_id: baseId(),
      ...(z.chosen ? { area_id: z.chosen.id } : {}),
      ...(documents.length > 0 ? { documents } : {}),
      name: name.trim(),
      location: { ...pt, address: address.trim(), comuna: comuna.trim() },
      mode: mode ?? "existente",
      ...(chosen ? { tipo: chosen.catalogId ?? chosen.label, base_tipo: chosen.base } : {}),
    }, notes);
    if (ok) onClose();
  };

  const zoneOk = z.unavailable || z.skip || !!z.chosen;
  const locOk = !!pt && address.trim().length > 0 && zoneOk;
  const hasAi = (mode === "existente" && !!edit) || (mode === "planificar" && !!plan && !!pipeline?.text_model);
  const check = checkStep({ step, docsCount: docs.length, hasType: !!tipo, hasPoint: !!pt, address, zoneReady: zoneOk, hasObjective: !!objetivo.trim() });
  const nextDisabled = !check.ok;
  const blockedReason = nextDisabled && step === "ubicacion" ? check.reason : null;
  const total = steps.length || 4;
  const docTabs: [DocTab, string][] = docEntry === "subir"
    ? [["subir", "Subir PDF / URL"], ["recientes", `Recientes (${recentDocs.length})`]]
    : [["buscar", "Buscar proyecto"], ["catalogo", `Fuentes oficiales (${CATALOG_RESULTS.length})`], ["recientes", `Recientes (${recentDocs.length})`]];
  const pick = (m: Mode, tab: DocTab = "buscar") => { setMode(m); setDocTab(tab); setDocEntry(tab === "subir" ? "subir" : "buscar"); setI(0); setErr(null); };
  const addRecent = (doc: SourceDocument) => setDocs((current) => current.some((item) => item.id === doc.id) ? current : [...current, doc]);

  const renderList = (k: string, label: string) => (
    <div key={k} className="mt-2.5">
      <p className="label text-body font-semibold text-ink">{label}</p>
      {(edit?.[k] ?? []).length === 0 ? <p className="text-body text-ink-subtle">No aparece en los documentos.</p> : (
        <ul className="border-t border-line">{edit![k].map((c, j) => (
          <li key={j} className="flex items-start gap-2 border-b border-line py-1.5 text-body">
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
      <textarea id={`pl-${k}`} rows={3} className="field w-full p-2 text-body" value={(plan?.[k] ?? []).join("\n")} onChange={(e) => setPlanList(k, e.target.value.split("\n"))} onBlur={(e) => setPlanList(k, e.target.value.split("\n").map((x) => x.trim()).filter(Boolean))} />
    </Field>
  );

  const activePreview = step === "docs" && previewStack.length > 0 ? previewStack[previewStack.length - 1] : null;
  const extractingDocs = step === "docs" && working;
  const isMap = step === "ubicacion";
  const footer = (
    <div className="sticky bottom-0 z-10 flex shrink-0 items-center gap-2 border-t border-line bg-surface-elevated px-4 py-2.5">
      <button type="button" className="btn btn-ghost" disabled={extractingDocs} onClick={() => { setErr(null); if (activePreview) closePreviewStep(); else if (!mode) onClose(); else if (i === 0) setMode(null); else setI(i - 1); }}>{activePreview && !extractingDocs ? (previewStack.length > 1 ? "Volver a concesión" : "Volver a resultados") : !mode ? "Cancelar" : i === 0 ? "Cambiar camino" : "Atrás"}</button>
      <div className="ml-auto flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {step === "docs" && !activePreview && !extractingDocs && <button type="button" className="btn btn-ghost" onClick={() => { setErr(null); setI(1); }} title="Seguir sin leer los documentos">Omitir lectura</button>}
        {step === "plan" && <button type="button" className="btn btn-ghost" onClick={() => { setErr(null); setI(3); }}>Escribir mi plan</button>}
        {mode && step !== "crear" && step !== "docs" && step !== "plan" && <button type="button" className="btn btn-primary" onClick={() => setI(i + 1)} disabled={nextDisabled} aria-describedby={blockedReason ? "np-next-reason" : undefined}>Siguiente</button>}
        {step === "docs" && <button type="button" className="btn btn-primary" onClick={readDocs} disabled={working || addingMany || nextDisabled} aria-busy={working}>{working && <Spinner />}{working ? "Analizando…" : docs.length > 0 ? `Continuar (${docs.length})` : "Continuar"}</button>}
        {step === "plan" && <button type="button" className="btn btn-primary" onClick={draftPlan} disabled={working || nextDisabled} aria-busy={working}>{working && <Spinner />}{working ? "Redactando…" : "Proponer plan con IA"}</button>}
        {step === "crear" && <button type="button" className="btn btn-primary" onClick={create} disabled={busy || !name.trim() || !locOk || (hasAi && !reviewed)} aria-busy={busy}>{busy && <Spinner />}{busy ? "Creando…" : "Crear proyecto"}</button>}
      </div>
      {blockedReason && <p id="np-next-reason" className="text-meta text-ink-muted">{blockedReason}</p>}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={onDialogKey}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="np-title"
        className="mx-auto flex h-[100dvh] w-full max-w-[90rem] flex-col border border-line-strong bg-surface-elevated sm:h-full sm:rounded-panel">
        <div className="shrink-0 border-b border-line px-4 py-2.5">
          <div className="flex items-center gap-3">
            <h2 id="np-title" className="label text-title font-semibold">Nuevo proyecto{mode && <span className="font-normal text-ink-subtle"> · paso {i + 1} de {total}</span>}</h2>
            <button type="button" className="btn btn-ghost btn-sm ml-auto" onClick={onClose} aria-label="Cerrar"><IconClose /></button>
          </div>
          {mode && <div aria-hidden className="mt-2 h-1 bg-line"><div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${(i + 1) / total})` }} /></div>}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
          {isMap && (
            <div className="h-[55dvh] shrink-0 lg:h-auto lg:min-w-0 lg:flex-1">
              <LocationPicker value={pt} zone={z.zone} areas={z.areas} onChange={(p) => { locationSearchSeq.current += 1; setLocationSuggestion(null); setLocationSearch("idle"); setPt(p); }} onPlace={(x) => { setAddress(x.address); if (x.comuna) setComuna(x.comuna); }} />
            </div>
          )}
          <div className={`flex flex-col lg:min-h-0 ${isMap ? "lg:w-[24rem] lg:shrink-0 lg:border-l lg:border-line" : "mx-auto w-full max-w-[46rem] flex-1"}`}>
        <main className="px-4 py-3 text-body lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          {step === "inicio" && (
            <div>
              <p className="label font-semibold text-ink">¿Cómo quieres partir?</p>
              <p className="mt-0.5 text-body text-ink-muted">Elige un camino. Al final, REMUS compara Base y Propuesta con los mismos viajes.</p>
              {ROUTES.map(([m, tab, t, need, get]) => (
                <button key={t} type="button" onClick={() => pick(m, tab)} className="mt-2.5 block w-full rounded-panel border border-line-strong bg-surface p-3 text-left hover:bg-surface-hover">
                  <span className="label block text-title font-semibold text-ink">{t}</span>
                  <span className="mt-0.5 block text-body text-ink">{need}</span>
                  <span className="block text-body text-ink-muted">{get}</span>
                </button>
              ))}
            </div>
          )}

          {step === "tipo" && <TypePicker value={chosen} onChange={setChosen} />}

          {step === "docs" && extractingDocs && (
            <section aria-label="Extracción de documentos" className="space-y-4">
              <header className="space-y-1 border-b border-line pb-3">
                <p className="label text-meta font-semibold uppercase tracking-wide text-ink-muted">Procesando proyecto</p>
                <h3 className="text-title font-semibold text-ink">Preparando borrador del proyecto</h3>
                <p className="text-body text-ink-muted">
                  Extrayendo ubicación, costos y parámetros desde {docs.length} documento(s).
                </p>
              </header>
              <LoadingBanner
                title={`Analizando ${docs.length} documento(s)…`}
                detail="Sin porcentaje: el servidor no informa etapas. El tiempo depende del tamaño de los documentos."
              />
              <div className="rounded-panel border border-line bg-surface p-3.5">
                <p className="label text-body font-semibold text-ink">Documentos incluidos ({docs.length})</p>
                <ul className="mt-2 divide-y divide-line border-t border-line">
                  {docs.map((d) => (
                    <li key={d.id} className="flex items-center gap-2 py-2 text-body">
                      <span className="min-w-0 flex-1 truncate text-ink" title={d.title}>{d.title}</span>
                      <StatusBadge status={d.status} />
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          {step === "docs" && !extractingDocs && activePreview && (
            <DocumentPreviewPage
              preview={activePreview}
              hasParent={previewStack.length > 1}
              docs={docs}
              loadingDoc={loadingDoc}
              addingMany={addingMany}
              batchProgress={batchProgress}
              onBack={closePreviewStep}
              onAdd={(sourceUrl) => void addDoc(sourceUrl, () => api.fetchDocument(sourceUrl))}
              onAddMany={(urls) => void addManyDocs(urls)}
              onPreviewPdf={(pdf) => void openPreview(pdf, true)}
            />
          )}

          {step === "docs" && !extractingDocs && !activePreview && (
            <div className="space-y-3">
              <div>
                <p className="label font-semibold text-ink">Antecedentes del proyecto</p>
                <p className="mt-0.5 text-body text-ink-muted">
                  {docTab === "buscar" ? "Busca una obra o proyecto publicado en organismos oficiales." : docTab === "subir" ? "Agrega el PDF o pega la URL oficial que quieres analizar." : docTab === "catalogo" ? "Documentos oficiales verificados para usar como punto de partida." : "Documentos descargados o subidos recientemente y guardados en este equipo."}
                </p>
              </div>

              <TabList id="doc-origin" label="Origen de documentos" tabs={docTabs.map(([key, label]) => ({ key, label })) as { key: DocTab; label: string }[]}
                value={docTab} onChange={setDocTab} className={`grid ${docTabs.length === 2 ? "grid-cols-2" : docTabs.length === 4 ? "grid-cols-4" : "grid-cols-3"} border-b border-line`} />

              {docTab === "buscar" && (
                <div id="doc-origin-panel-buscar" role="tabpanel" aria-labelledby="doc-origin-tab-buscar" className={`${PANEL} space-y-2.5`}>
                  <div className="flex flex-wrap gap-2">
                    <input type="search" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void runSearch(); } }}
                      placeholder="Ej.: Iquique, Costanera, Teleférico, Condominio" aria-label="Buscar proyecto público"
                      className="field min-w-[12rem] flex-1 px-2.5 py-1.5 text-body" />
                    <button type="button" className="btn btn-secondary btn-sm" disabled={searching || searchQ.trim().length < 2} aria-busy={searching} onClick={() => void runSearch()}>
                      {searching && <Spinner />}
                      {searching ? "Buscando…" : "Buscar"}
                    </button>
                  </div>
                  {searching && <LoadingBanner compact title="Buscando obras y proyectos oficiales…" detail="Consultando MOP, SEA / SEIA y verificando enlaces PDF activos." />}
                  {addingMany && batchProgress && <LoadingBanner compact title="Descargando PDFs de la concesión…" detail={`${batchProgress.ok} agregados correctamente`} stepLabel={`${batchProgress.done}/${batchProgress.total}`} progress={(batchProgress.done / Math.max(1, batchProgress.total)) * 100} />}
                  {searchRes && (
                    <div className="space-y-2">
                      {searchRes.hits.length === 0 && (
                        <p className="text-body text-ink-muted">Sin obras encontradas en dominios verificados. Prueba otra ciudad o nombre de proyecto.</p>
                      )}
                      <DocumentResults hits={searchRes.hits} docs={docs} loadingDoc={loadingDoc} addingMany={addingMany} enrich={enrich} enriching={enriching}
                        onAdd={(sourceUrl) => void addDoc(sourceUrl, () => api.fetchDocument(sourceUrl))}
                        onOpenPreview={(hit, trigger) => void openPreview(hit, false, trigger)} />
                    </div>
                  )}
                </div>
              )}

              {docTab === "subir" && (
                <div id="doc-origin-panel-subir" role="tabpanel" aria-labelledby="doc-origin-tab-subir" className={`${PANEL} space-y-2.5`}>
                  <div className="flex gap-2">
                    <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Pegar URL oficial (MOP, SEA, Diario Oficial)" aria-label="URL oficial" className="field min-w-0 flex-1 px-2 py-1.5 text-body" />
                    <button type="button" className="btn btn-secondary btn-sm" disabled={!url.trim() || loadingDoc !== null} onClick={() => addDoc("url", () => api.fetchDocument(url.trim())).then(() => setUrl(""))}>Traer</button>
                  </div>
                  <label className="btn btn-ghost btn-sm cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus)]">
                    <input type="file" accept="application/pdf,image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addDoc("file", () => api.uploadDocument(f)); e.target.value = ""; }} />
                    Subir PDF o imagen <span className="sr-only">desde tu equipo</span>
                  </label>
                </div>
              )}

              {docTab === "catalogo" && (
                <div id="doc-origin-panel-catalogo" role="tabpanel" aria-labelledby="doc-origin-tab-catalogo" className={PANEL}>
                  <p className="mb-3 text-meta text-ink-muted">Es una selección curada de enlaces oficiales permitidos y revisados. No se personaliza según el nombre o la ubicación del proyecto.</p>
                  <DocumentResults hits={CATALOG_RESULTS} docs={docs} loadingDoc={loadingDoc}
                    onAdd={(sourceUrl) => void addDoc(sourceUrl, () => api.fetchDocument(sourceUrl))} />
                </div>
              )}

              {docTab === "recientes" && (
                <div id="doc-origin-panel-recientes" role="tabpanel" aria-labelledby="doc-origin-tab-recientes" className={PANEL}>
                  {loadingRecent && <LoadingBanner compact title="Cargando documentos recientes…" />}
                  {recentError && <p role="alert" className="text-body text-negative">No se pudieron cargar los documentos recientes.</p>}
                  {!loadingRecent && !recentError && recentDocs.length === 0 && <p className="text-body text-ink-muted">Todavía no hay documentos recientes guardados en este equipo.</p>}
                  <ul className="divide-y divide-line">
                    {recentDocs.map((doc) => {
                      const added = docs.some((item) => item.id === doc.id);
                      return <li key={doc.id} className="flex flex-wrap items-center gap-2 py-2 text-body">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-ink" title={doc.title}>{doc.title}</span>
                          <span className="text-ink-subtle">{doc.organismo} · {new Date(doc.fetched_at).toLocaleDateString("es-CL")}</span>
                        </span>
                        <button type="button" className="btn btn-secondary btn-sm" disabled={added || docs.length >= 25}
                          onClick={() => addRecent(doc)}>{added ? "Agregado ✓" : "Agregar"}</button>
                      </li>;
                    })}
                  </ul>
                </div>
              )}

              {docs.length > 0 && (
                <div className={PANEL}>
                  <p className="label text-body font-semibold">Documentos listos para extraer ({docs.length})</p>
                  <ul className="mt-1">{docs.map((d) => (
                    <li key={d.id} className="flex items-center gap-2 border-t border-line py-1.5 text-body">
                      <span className="min-w-0 flex-1 truncate" title={d.title}>{d.title}</span><StatusBadge status={d.status} />
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))} aria-label={`Quitar ${d.title}`}>Quitar</button>
                    </li>))}</ul>
                  <details className="mt-2 text-body">
                    <summary className="cursor-pointer text-ink-muted">Qué buscará la IA</summary>
                    <p className="mt-1 text-ink-muted">Primero identifica el tipo de proyecto y luego busca, con cita por página, la punta horaria propia de ese tipo, horizonte, demanda, accesos, mitigaciones y supuestos.</p>
                  </details>
                </div>
              )}
              {working && <LoadingBanner compact className="mt-2" title={`Analizando ${docs.length} documento(s)…`} detail="Extrayendo ubicación, rango horario, horizonte y supuestos con citas por página." />}
            </div>
          )}

          {step === "revisar" && mode === "existente" && edit && (
            <div>
              <p className="label font-semibold text-ink">Revisa y corrige lo extraído</p>
              <p className="mt-0.5 text-body text-ink-muted">{provenance(pipeline)}. La IA no calcula cifras. Todo es un supuesto hasta que lo verifiques.</p>
              <Field id="np-name-e" label="Nombre del proyecto"><input id="np-name-e" value={name} onChange={(e) => setName(e.target.value)} className="field w-full px-2 py-1.5" /></Field>
              <Field id="np-addr-e" label="Ubicación (se confirma en el mapa)"><input id="np-addr-e" value={address} onChange={(e) => setAddress(e.target.value)} className="field w-full px-2 py-1.5" />
                {edit.ubicacion?.[0] && <p className="mt-0.5 text-meta text-ink-subtle">{edit.ubicacion[0].citation ? `${docTitle(edit.ubicacion[0].citation.doc_id)}, p. ${edit.ubicacion[0].citation.page}` : "sin cita"} · {edit.ubicacion[0].status}</p>}</Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="np-rango-e" label="Rango horario"><input id="np-rango-e" value={rangoHorario} onChange={(e) => setRangoHorario(e.target.value)} placeholder="p. ej.: punta mañana 07:30-09:30" className="field w-full px-2 py-1.5" />
                  {edit.rango_horario?.[0] && <p className="mt-0.5 text-meta text-ink-subtle">{edit.rango_horario[0].citation ? `${docTitle(edit.rango_horario[0].citation.doc_id)}, p. ${edit.rango_horario[0].citation.page}` : "sin cita"} · {edit.rango_horario[0].status}</p>}</Field>
                <Field id="np-horizonte-e" label="Horizonte del estudio"><input id="np-horizonte-e" value={horizonte} onChange={(e) => setHorizonte(e.target.value)} placeholder="p. ej.: 2030 / 10 años" className="field w-full px-2 py-1.5" />
                  {edit.horizonte?.[0] && <p className="mt-0.5 text-meta text-ink-subtle">{edit.horizonte[0].citation ? `${docTitle(edit.horizonte[0].citation.doc_id)}, p. ${edit.horizonte[0].citation.page}` : "sin cita"} · {edit.horizonte[0].status}</p>}</Field>
              </div>
              {EDIT_GROUPS.map(([k, label]) => renderList(k, label))}
            </div>
          )}
          {step === "revisar" && mode === "planificar" && (
            <div>
              <p className="label font-semibold text-ink">Plan inicial</p>
              <p className="mt-0.5 text-body text-ink-muted">{plan ? (pipeline?.text_model ? `${provenance(pipeline)}. Es una propuesta de trabajo, no una medida aprobada.` : "Plan genérico, sin IA: edítalo con tu información. No es una medida aprobada.") : "Sin plan de la IA: puedes escribir el tuyo."}</p>
              <Field id="np-name-p" label="Nombre del proyecto"><input id="np-name-p" value={name} onChange={(e) => setName(e.target.value)} className="field w-full px-2 py-1.5" /></Field>
              <Field id="np-res" label="Resumen"><textarea id="np-res" rows={3} className="field w-full p-2 text-body" value={plan?.resumen ?? ""} onChange={(e) => setPlan((p) => ({ ...(p ?? {}), resumen: e.target.value }))} /></Field>
              {renderPlanList("preguntas_clave", "Preguntas clave")}
              {renderPlanList("medidas_iniciales", "Medidas iniciales a probar")}
              {renderPlanList("datos_faltantes", "Datos que faltan")}
            </div>
          )}

          {step === "ubicacion" && (
            <div>
              <p className="label font-semibold text-ink">¿Dónde está?</p>
              <p className="mt-0.5 text-body text-ink-muted">{mode === "existente" ? "Confirma la ubicación que leyó la IA (o corrígela en el mapa)." : "Busca arriba en el mapa o haz clic en cualquier punto de Chile."} La zona se prepara sola.</p>
              {locationSearch === "searching" && <p role="status" className="mt-2 text-body text-ink-muted">Buscando una ubicación aproximada…</p>}
              {locationSearch === "empty" && <p role="status" className="mt-2 text-body text-ink-muted">No encontramos esa ubicación. Busca otro lugar o selecciona un punto en el mapa.</p>}
              {locationSearch === "error" && <p role="status" className="mt-2 text-body text-ink-muted">No se pudo buscar la ubicación. Intenta buscarla en el mapa o selecciona un punto.</p>}
              {locationSuggestion && <div className="mt-2 border border-warning bg-warning-soft px-3 py-2 text-body" role="status">
                <p><b>Ubicación aproximada para revisar:</b> {locationSuggestion.label}. {locationSuggestion.onlyComuna ? "Solo se encontró la comuna; este punto no identifica la obra." : "El resultado puede no coincidir exactamente con la obra."}</p>
                <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={() => { setPt({ lat: locationSuggestion.lat, lon: locationSuggestion.lon }); setAddress((a) => a || locationSuggestion.label); setComuna((c) => c || locationSuggestion.comuna); setLocationSuggestion(null); }}>Usar punto aproximado</button>
              </div>}
              {mode === "existente" && (
                <div className="mt-2">
                  <TypePicker compact value={chosen} onChange={setChosen} />
                  {extraction && (
                    <details className="mt-1 text-body">
                      <summary className="cursor-pointer text-ink-muted">Tipo detectado: {extraction.tipo_detectado} · reglas aplicadas</summary>
                      <ul className="mt-1 list-disc pl-5 text-ink-muted">{extraction.reglas.map((r) => <li key={r}>{r}</li>)}</ul>
                      <p className="mt-1 text-meta text-ink-subtle">Tipo {originLabel(extraction.origen)}. Todo lo extraído queda como supuesto hasta verificarlo.</p>
                    </details>
                  )}
                </div>
              )}
              <AreaPanel z={z} pt={pt} address={address} onAddress={setAddress} addressRequired addressDescribedBy={blockedReason && !address.trim() ? "np-next-reason" : undefined} />
              <label htmlFor="np-com" className="label mt-3 block text-body font-semibold">Comuna <span className="font-normal text-ink-muted">(opcional)</span></label>
              <input id="np-com" value={comuna} onChange={(e) => setComuna(e.target.value)} placeholder="Providencia" className="field mt-1 w-full px-2 py-1.5" />
              {!z.chosen && pt && near && (
                <p className={`mt-2 border px-2 py-1.5 text-body ${far ? "border-warning bg-warning-soft text-ink" : "border-line-strong text-ink-muted"}`}>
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
              <Field id="np-obj" label="Objetivo"><textarea id="np-obj" rows={3} value={objetivo} onChange={(e) => setObjetivo(e.target.value)} className="field w-full p-2 text-body" placeholder="p. ej.: que la fila de entrada al estacionamiento no bloquee la calle en hora punta" /></Field>
              {working && <LoadingBanner compact className="mt-2" title="Redactando plan inicial…" />}
            </div>
          )}

          {step === "crear" && (
            <div>
              <p className="label font-semibold text-ink">Listo para crear</p>
              <Field id="np-name" label="Nombre del proyecto"><input id="np-name" value={name} onChange={(e) => setName(e.target.value)} className="field w-full px-2 py-1.5" placeholder="p. ej.: Acceso mall, mitigación Holanda" /></Field>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-body">
                <dt className="text-ink-subtle">Ubicación</dt><dd>{address}{comuna ? `, ${comuna}` : ""}</dd>
                {rangoHorario.trim() && <><dt className="text-ink-subtle">Rango</dt><dd>{rangoHorario}</dd></>}
                {horizonte.trim() && <><dt className="text-ink-subtle">Horizonte</dt><dd>{horizonte}</dd></>}
                <dt className="text-ink-subtle">Red para simular</dt><dd>{baseName()}{far && <span className="text-warning"> · red de plantilla, supuesto</span>}</dd>
                {(draftDocs.length || docs.length) > 0 && (
                  <><dt className="text-ink-subtle">Documentos</dt><dd>{(draftDocs.length || docs.length)} adjunto(s) persistidos en el proyecto</dd></>
                )}
              </dl>
              {hasAi && (
                <label className="mt-3 flex items-start gap-2 text-body font-medium">
                  <input type="checkbox" className="mt-0.5" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
                  Revisé lo que propuso la IA: queda guardado como notas y como supuesto, no como dato verificado
                </label>
              )}
            </div>
          )}
          {err && <p role="alert" className="mt-3 border border-negative bg-negative-soft px-2 py-1.5 text-body text-ink">{err}</p>}
        </main>
        {footer}
          </div>
        </div>
      </div>
    </div>
  );
}
