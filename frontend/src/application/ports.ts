/**
 * Puerto de la API para application/ (Regla de Dependencia: application no importa infrastructure).
 * `infrastructure/api/client.ts` lo implementa; la composición se hace en main.tsx (ApiProvider).
 */
import type {
  CalibSuggestion, CaseDetail, CaseLayerInfo, ComparisonResult, DelayVpnRequest, DelayVpnResponse, DeveloperDecision, DeveloperDecisionRequest, DraftPipeline,
  EvidencePack, EvidenceRecord, OptimizeResult, ProjectDetail, ProjectLocation, ProjectDocument, ProjectSummary, ProposalPatch,
  SimulateRequest, Suggestion, ApplyResult, ExplainResult,
} from "../domain/types";

export type Accepted = Pick<CalibSuggestion, "parametro" | "razonamiento" | "citas" | "confianza"> & {
  valor_sugerido: number;
  source?: "ia" | "manual";
};

export interface OptimizeBody {
  case_id: string; project_id?: string; demand_id: string | null;
  objective: "veh_delay" | "person_delay"; max_transversal_saturation: number; dt_s?: number;
}

export interface CreateProjectBody {
  from_id: string; name: string; location?: ProjectLocation; mode?: "existente" | "planificar";
  template_id?: string; area_id?: string; documents?: ProjectDocument[];
}

/** Métodos de la API que usan los casos de uso. */
export interface AppApi {
  listCases(): Promise<string[]>;
  listProjects(): Promise<ProjectSummary[]>;
  getProject(id: string): Promise<ProjectDetail>;
  createProject(body: CreateProjectBody): Promise<ProjectDetail>;
  updateProject(id: string, body: { name?: string; notes?: string }): Promise<ProjectDetail>;
  getEffectiveCase(projectId: string): Promise<CaseDetail>;
  getCase(id: string): Promise<CaseDetail>;
  listLayers(id: string): Promise<CaseLayerInfo[]>;
  getLayer(id: string, name: string): Promise<Record<string, unknown>>;
  compare(req: SimulateRequest): Promise<ComparisonResult[]>;
  optimize(body: OptimizeBody): Promise<OptimizeResult>;
  gatherEvidence(ref: { case_id?: string; project_id?: string }, signal?: AbortSignal): Promise<EvidencePack>;
  latestEvidencePack(projectId: string): Promise<EvidencePack | null>;
  applyCalibration(body: { case_id?: string; project_id?: string; aceptadas: Accepted[]; confirmed_by_human: true }): Promise<ApplyResult>;
  removeAssumptionOverride(projectId: string, parametro: string): Promise<{ project: ProjectDetail; removed: string }>;
  vpn(req: DelayVpnRequest): Promise<DelayVpnResponse>;
  developerDecision(req: DeveloperDecisionRequest, signal?: AbortSignal): Promise<DeveloperDecision>;
  croma(caseId: string, normativeQuery?: string | null): Promise<EvidenceRecord[]>;
  draftProposal(caseId: string, userPrompt: string, pdf?: File | null): Promise<{ draft: ProposalPatch; pipeline?: DraftPipeline | null }>;
  refineProposal(caseId: string, proposal: ProposalPatch, instruccion: string): Promise<{ draft: ProposalPatch; pipeline?: DraftPipeline | null }>;
  saveProposal(id: string, label: string, origin: "manual" | "ia" | "caso" | "optimizador", patch: ProposalPatch): Promise<ProjectDetail>;
  saveRun(id: string, proposalRef: string, metrics: Record<string, number>, label: string): Promise<ProjectDetail>;
  explain(comparison: unknown, signal?: AbortSignal): Promise<ExplainResult>;
  suggestions(body: { case_id: string; project_id?: string; last_run?: unknown }): Promise<{ suggestions: Suggestion[]; source: "inkling" | "mistral" | "grafo"; pipeline?: DraftPipeline | null }>;
}
