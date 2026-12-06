import type {
  CaseDetail, CaseLayerInfo, ComparisonResult, CoverageCollection, GeoResult, DelayVpnRequest, DelayVpnResponse, DraftPipeline, EvidenceRecord, NearestBase, PlanDraft, ProjectDetail, ProjectDraft, ProjectLocation, Suggestion, Tipo, ProjectSummary, ProposalPatch, SimulateRequest, SourceDocument,
} from "../../domain/types";

export const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(`${API_BASE}${path}`, init); }
  catch { throw new ApiError(0, `No hay conexión con la API en ${API_BASE}. ¿Está corriendo el backend?`); }
  if (!res.ok) {
    let detail = res.statusText;
    try { const b = await res.json(); detail = typeof b.detail === "string" ? b.detail : JSON.stringify(b.detail ?? b); } catch { /* cuerpo no JSON */ }
    throw new ApiError(res.status, `HTTP ${res.status}: ${detail}`);
  }
  return res.json() as Promise<T>;
}
const json = (body: unknown): RequestInit => ({
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

const patchJson = (body: unknown): RequestInit => ({ ...json(body), method: "PATCH" });

export const api = {
  listProjects: () => request<{ projects: ProjectSummary[] }>("/api/projects").then((r) => r.projects),
  getProject: (id: string) => request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`),
  createProject: (body: { from_id: string; name: string; location?: ProjectLocation; mode?: "existente" | "planificar"; template_id?: string }) =>
    request<ProjectDetail>("/api/projects", json(body)),
  coverage: () => request<CoverageCollection>("/api/coverage"),
  geocode: (q: string) => request<{ results: GeoResult[] }>(`/api/geocode?q=${encodeURIComponent(q)}`).then((r) => r.results),
  nearestBase: (lat: number, lon: number) => request<NearestBase>(`/api/projects/nearest-base?lat=${lat}&lon=${lon}`),
  planDraft: (location: ProjectLocation, tipo: Tipo, objetivo: string) =>
    request<{ draft: PlanDraft; pipeline?: DraftPipeline | null }>("/api/ai/plan-draft", json({ location, tipo, objetivo })),
  suggestions: (body: { case_id: string; project_id?: string; last_run?: unknown }) =>
    request<{ suggestions: Suggestion[]; source: "inkling" | "mistral" | "grafo"; pipeline?: DraftPipeline | null }>("/api/ai/suggestions", json(body)),
  updateProject: (id: string, body: { name?: string; notes?: string }) =>
    request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`, patchJson(body)),
  saveProposal: (id: string, label: string, origin: "manual" | "ia" | "caso", patch: ProposalPatch) =>
    request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}/proposals`, json({ label, origin, patch })),
  saveRun: (id: string, proposalRef: string, metrics: Record<string, number>, label: string) =>
    request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}/runs`, json({ proposal_ref: proposalRef, metrics, label })),
  fetchDocument: (url: string) => request<{ document: SourceDocument }>("/api/documents/fetch", json({ url })).then((r) => r.document),
  uploadDocument: (file: File) => {
    const fd = new FormData(); fd.append("file", file);
    return request<{ document: SourceDocument }>("/api/documents/upload", { method: "POST", body: fd }).then((r) => r.document);
  },
  projectDraft: (documentIds: string[], instrucciones: string) =>
    request<{ draft: ProjectDraft; documents: SourceDocument[]; pipeline: DraftPipeline }>("/api/ai/project-draft", json({ document_ids: documentIds, instrucciones })),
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
  vpn: (req: DelayVpnRequest) => request<DelayVpnResponse>("/api/finance/vpn", json(req)),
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
