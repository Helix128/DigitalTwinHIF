import type {
  CaseDetail, CaseLayerInfo, ComparisonResult, DelayVpnRequest, DelayVpnResponse, EvidenceRecord, ProposalPatch, SimulateRequest,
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

export const api = {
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
  draftProposal: (caseId: string, userPrompt: string, pdf?: File | null) => {
    const fd = new FormData();
    fd.append("case_id", caseId); fd.append("user_prompt", userPrompt);
    if (pdf) fd.append("pdf", pdf);
    return request<{ draft: ProposalPatch }>("/api/mistral/draft-proposal", { method: "POST", body: fd }).then((r) => r.draft);
  },
};
