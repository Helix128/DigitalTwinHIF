import type {
  AreaBuildResult, AreaMeta, ApplyResult, AssumptionSpec, BaseTipo, CalibResult, CaseDetail, ExplainResult, Hora, IntentResult, CaseLayerInfo, ComparisonResult, CoverageCollection, GeoResult, DelayVpnRequest, DelayVpnResponse, DeveloperDecision, DeveloperDecisionRequest, DraftPipeline, EvidenceRecord, EvidencePack, NearestBase, OptimizeResult, PlanDraft, ProjectDetail, ProjectDocument, ProjectDraft, ProjectLocation, HitEnrichment, PublicDocumentPreview, PublicProjectHit, PublicProjectSearchResult, Suggestion, Tipo, ProjectSummary, ProposalPatch, SimulateRequest, SourceDocument, VariablesPayload,
} from "../../domain/types";

import { NETWORK_ERROR_MESSAGE, mapHttpError } from "./errorMessages";
import type { DecisionBrief } from "../../domain/decisionBrief";
import type { Accepted, AppApi } from "../../application/ports";
import type { ExtractionInfo } from "../../application/extractionInfo";
export type { Accepted };
export type { DecisionBrief };

export const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

export class ApiError extends Error {
  /** `friendly`: el mensaje ya está redactado para personas; `technical`: detalle del servidor (solo consola). */
  constructor(public status: number, message: string, public retryAfter?: number, public friendly = false, public technical?: string) { super(message); }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(`${API_BASE}${path}`, init); }
  catch (e) {
    console.warn(`[api] sin conexión con ${API_BASE}${path}`, e);
    throw new ApiError(0, NETWORK_ERROR_MESSAGE, undefined, true, `sin conexión con ${API_BASE}${path}`);
  }
  if (!res.ok) {
    let detail = res.statusText;
    try { const b = await res.json(); detail = typeof b.detail === "string" ? b.detail : JSON.stringify(b.detail ?? b); } catch { /* cuerpo no JSON */ }
    const ra = Number(res.headers.get("retry-after"));
    const m = mapHttpError(path, res.status, detail);
    if (res.status >= 500 || res.status === 429) console.warn(`[api] ${m.technical}`);
    throw new ApiError(res.status, m.message, Number.isFinite(ra) && ra > 0 ? ra : undefined, m.friendly, m.technical);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}
const json = (body: unknown): RequestInit => ({
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

const patchJson = (body: unknown): RequestInit => ({ ...json(body), method: "PATCH" });

/** El backend entrega center como {lat, lon}; la UI usa [lon, lat]. Acepta ambas formas. */
const normArea = (a: AreaMeta): AreaMeta => {
  const c = a.center as unknown;
  const center = Array.isArray(c) ? (c as [number, number]) : ([(c as { lon: number }).lon, (c as { lat: number }).lat] as [number, number]);
  return { ...a, center };
};

export const api = {
  listProjects: () => request<{ projects: ProjectSummary[] }>("/api/projects").then((r) => r.projects),
  getProject: (id: string) => request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`),
  createProject: (body: { from_id: string; name: string; tipo?: string; base_tipo?: BaseTipo; location?: ProjectLocation; mode?: "existente" | "planificar"; template_id?: string; area_id?: string; documents?: ProjectDocument[] }) =>
    request<ProjectDetail>("/api/projects", json(body)),
  getEffectiveCase: (projectId: string) =>
    request<CaseDetail>(`/api/projects/${encodeURIComponent(projectId)}/effective-case`),
  getProjectAssumptions: (projectId: string) =>
    request<{ assumptions?: AssumptionSpec[]; params?: AssumptionSpec[]; items?: AssumptionSpec[] } | AssumptionSpec[]>(
      `/api/projects/${encodeURIComponent(projectId)}/assumptions`,
    ).then((r) => (Array.isArray(r) ? r : r.assumptions ?? r.params ?? r.items ?? [])),
  getVariables: (projectId: string) => request<VariablesPayload>(`/api/projects/${encodeURIComponent(projectId)}/variables`),
  selectVariables: (projectId: string) => request<VariablesPayload>(`/api/projects/${encodeURIComponent(projectId)}/variables/select`, { method: "POST" }),
  setVariables: (projectId: string, active: string[]) => request<VariablesPayload>(`/api/projects/${encodeURIComponent(projectId)}/variables`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }) }),
  chileGeo: () => request<GeoJSON.Geometry | GeoJSON.Feature | GeoJSON.FeatureCollection>("/api/geo/chile"),
  listAreas: () => request<{ areas: AreaMeta[] }>("/api/areas").then((r) => r.areas.map(normArea)),
  buildArea: (body: { lat: number; lon: number; tipo?: string; tamano?: string; descripcion_proyecto?: string; radius_m?: number; name?: string }, signal?: AbortSignal) =>
    request<AreaBuildResult>("/api/areas/build", { ...json(body), signal }).then((r) => ({ ...r, area: normArea(r.area) })),
  refreshArea: (id: string, signal?: AbortSignal) =>
    request<{ area: AreaMeta }>(`/api/areas/${encodeURIComponent(id)}/refresh`, { method: "POST", signal }).then((r) => normArea(r.area)),
  intent: (texto: string, signal?: AbortSignal) => request<IntentResult>("/api/ai/intent", { ...json({ texto }), signal }),
  calibrate: (ref: { case_id?: string; project_id?: string }, hora: Hora, signal?: AbortSignal) =>
    request<CalibResult>("/api/ai/calibrate", { ...json({ ...ref, contexto: { hora } }), signal }),
  applyCalibration: (body: { case_id?: string; project_id?: string; aceptadas: Accepted[]; confirmed_by_human: true }) =>
    request<ApplyResult>("/api/ai/calibrate/apply", json(body)),
  removeAssumptionOverride: (projectId: string, parametro: string) =>
    request<{ project: ProjectDetail; removed: string }>(`/api/projects/${encodeURIComponent(projectId)}/assumption-overrides/${encodeURIComponent(parametro)}`, { method: "DELETE" }),
  explain: (comparison: unknown, signal?: AbortSignal) => request<ExplainResult>("/api/ai/explain", { ...json({ comparison }), signal }),
  decisionBrief: (options: unknown, signal?: AbortSignal) => request<DecisionBrief>("/api/ai/decision-brief", { ...json({ options }), signal }),
  coverage: () => request<CoverageCollection>("/api/coverage"),
  geocode: (q: string) => request<{ results: GeoResult[] }>(`/api/geocode?q=${encodeURIComponent(q)}`).then((r) => r.results),
  nearestBase: (lat: number, lon: number) => request<NearestBase>(`/api/projects/nearest-base?lat=${lat}&lon=${lon}`),
  planDraft: (location: ProjectLocation, tipo: Tipo, objetivo: string) =>
    request<{ draft: PlanDraft; pipeline?: DraftPipeline | null }>("/api/ai/plan-draft", json({ location, tipo, objetivo })),
  suggestions: (body: { case_id: string; project_id?: string; last_run?: unknown }) =>
    request<{ suggestions: Suggestion[]; source: "inkling" | "mistral" | "grafo"; pipeline?: DraftPipeline | null }>("/api/ai/suggestions", json(body)),
  updateProject: (id: string, body: { name?: string; notes?: string }) =>
    request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`, patchJson(body)),
  deleteProject: (id: string) =>
    request<void>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
  saveProposal: (id: string, label: string, origin: "manual" | "ia" | "caso" | "optimizador", patch: ProposalPatch) =>
    request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}/proposals`, json({ label, origin, patch })),
  saveRun: (id: string, proposalRef: string, metrics: Record<string, number>, label: string) =>
    request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}/runs`, json({ proposal_ref: proposalRef, metrics, label })),
  fetchDocument: (url: string) => request<{ document: SourceDocument }>("/api/documents/fetch", json({ url })).then((r) => r.document),
  searchPublicProjects: (query: string, organismo = "todos", limit = 20) =>
    request<PublicProjectSearchResult>("/api/documents/search-public", json({ query, organismo, limit })),
  enrichPublicHits: (query: string, hits: PublicProjectHit[]) =>
    request<{ enrichments: HitEnrichment[]; note: string }>("/api/documents/search-public/enrich",
      json({ query, hits: hits.slice(0, 20).map((h) => ({ url: h.url, title: h.title, snippet: h.snippet, organismo: h.organismo, simulability: h.simulability ?? null })) })),
  previewPublicDocument: (url: string) => request<PublicDocumentPreview>("/api/documents/preview", json({ url })),
  uploadDocument: (file: File) => {
    const fd = new FormData(); fd.append("file", file);
    return request<{ document: SourceDocument }>("/api/documents/upload", { method: "POST", body: fd }).then((r) => r.document);
  },
  recentDocuments: () => request<{ documents: SourceDocument[] }>("/api/documents/recent").then((r) => r.documents),
  projectDraft: (documentIds: string[], tipo = "") =>
    request<{ draft: ProjectDraft; documents: SourceDocument[]; pipeline: DraftPipeline; extraction?: ExtractionInfo }>("/api/ai/project-draft", json({ document_ids: documentIds, tipo })),
  refineProposal: (caseId: string, proposal: ProposalPatch, instruccion: string) =>
    request<{ draft: ProposalPatch; pipeline?: DraftPipeline | null }>("/api/ai/refine-proposal", json({ case_id: caseId, proposal, instruccion })),
  health: () => request<{ status: string }>("/health"),
  listCases: () => request<{ case_ids: string[] }>("/api/cases").then((r) => r.case_ids),
  getCase: (id: string) => request<CaseDetail>(`/api/cases/${encodeURIComponent(id)}`),
  listLayers: (id: string) =>
    request<{ case_id: string; layers: CaseLayerInfo[] }>(`/api/cases/${encodeURIComponent(id)}/layers`).then((r) => r.layers),
  /** JSON crudo de la capa: FeatureCollection directa o `{ metadata, routes, geojson }` (croma_red_geometries). */
  getLayer: (id: string, name: string) =>
    request<Record<string, unknown>>(`/api/cases/${encodeURIComponent(id)}/layers/${encodeURIComponent(name)}`),
  compare: (req: SimulateRequest) =>
    request<{ comparisons: ComparisonResult[] }>("/api/simulate/compare", json(req)).then((r) => r.comparisons),
  optimize: (body: { case_id: string; project_id?: string; demand_id: string | null; objective: "veh_delay" | "person_delay"; max_transversal_saturation: number; dt_s?: number }) =>
    request<OptimizeResult>("/api/simulate/optimize", json({ dt_s: 5, ...body })),
  gatherEvidence: (ref: { case_id?: string; project_id?: string }, signal?: AbortSignal) =>
    request<{ pack: EvidencePack; pipeline: Record<string, unknown> }>("/api/ai/gather-evidence", { ...json(ref), signal }).then((r) => r.pack),
  latestEvidencePack: (projectId: string) =>
    request<{ pack: EvidencePack | null }>(`/api/ai/evidence-packs?project_id=${encodeURIComponent(projectId)}`).then((r) => r.pack),
  vpn: (req: DelayVpnRequest) => request<DelayVpnResponse>("/api/finance/vpn", json(req)),
  developerDecision: (req: DeveloperDecisionRequest, signal?: AbortSignal) =>
    request<DeveloperDecision>("/api/developer/decision", { ...json(req), signal }),
  croma: (caseId: string, normativeQuery: string | null = null) =>
    request<{ records: EvidenceRecord[] }>("/api/croma/enrich", json({ case_id: caseId, normative_query: normativeQuery }))
      .then((r) => r.records),
  /** Ruta nueva /api/ai/ (Inkling para texto, Mistral solo para leer PDF); cae a la ruta antigua si el backend aún no la tiene. */
  draftProposal: async (caseId: string, userPrompt: string, pdf?: File | null) => {
    const form = () => {
      const fd = new FormData();
      fd.append("case_id", caseId); fd.append("user_prompt", userPrompt);
      if (pdf) fd.append("pdf", pdf);
      return { method: "POST", body: fd } satisfies RequestInit;
    };
    type Out = { draft: ProposalPatch; pipeline?: DraftPipeline | null };
    try { return await request<Out>("/api/ai/draft-proposal", form()); }
    catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 405)) return request<Out>("/api/mistral/draft-proposal", form());
      throw e;
    }
  },
};
/** Verificación de tipos: la implementación cumple el puerto que consume application/. */
export const appApi: AppApi = api;
