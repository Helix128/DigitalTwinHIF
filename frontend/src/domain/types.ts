/** Tipos puros del contrato HTTP (agent-comms/handoff.md §3). Sin dependencias de framework. */
export type DataStatus = "observado" | "publicado" | "estimado" | "supuesto";
export interface GeoPoint { lon: number; lat: number }

export interface Link {
  id: string; name: string; from_node: string; to_node: string; length_m: number; lanes: number;
  storage_capacity_veh: number; saturation_flow_vph: number; free_flow_speed_kmh: number;
  allowed_turns: string[]; coordinates: GeoPoint[]; is_external_entry: boolean;
  is_transversal: boolean; data_status: DataStatus;
}
export interface Intersection {
  id: string; name: string; location: GeoPoint; incoming_link_ids: string[]; outgoing_link_ids: string[];
}
export interface Network {
  id: string; name: string; city: string; center: GeoPoint; links: Link[]; intersections: Intersection[];
}
export interface SignalPhaseOverride { intersection_id: string; phase_id: string; green_s: number }
export interface LaneOverride { link_id: string; lanes: number; [k: string]: unknown }
export interface ProposalPatch {
  id: string; name: string; summary: string;
  signal_overrides: SignalPhaseOverride[]; lane_overrides: LaneOverride[];
  offset_overrides: Record<string, number>;
  stagger_overrides?: Record<string, number>;
  assumptions: string[]; data_gaps: string[]; source_pages: string[];
  confirmed_by_human: boolean;
}
/** Procedencia del borrador IA (POST /api/ai/draft-proposal). */
export interface DraftPipeline { text_model?: string | null; ocr_model?: string | null }
export interface EvidenceRecord {
  id: string; metric: string; value: string; unit: string; period: string; geography: string;
  source_name: string; source_url: string; status: DataStatus; via: string; fetched_at: string;
  notes: string; cached?: boolean;
}
export interface FinancialDefaults extends DelayVpnRequest { data_status: DataStatus }
export interface CaseDetail {
  id: string; name: string; scenario_role: string; summary: string; network: Network;
  base_plans: unknown[]; default_proposal: ProposalPatch; demand_profiles: { id: string; label: string; data_status: DataStatus }[];
  regulatory_history: Record<string, unknown>[]; financial_defaults: FinancialDefaults;
  evidence: EvidenceRecord[]; data_gaps: string[]; croma_routes: string[];
}
export interface SpilloverAlert {
  link_id: string; link_name: string; base_max_queue: number; proposal_max_queue: number;
  delta_queue: number; is_transversal: boolean; spillback_worsened: boolean; reason: string;
}
export interface LinkMetric {
  link_id: string; link_name: string; is_transversal: boolean; storage_capacity_veh: number;
  max_queue_veh: number; max_external_queue_veh: number; spillback_steps: number;
  avg_queue_veh: number; throughput_veh: number;
}
export interface TimelinePoint {
  time_s: number; link_queues: Record<string, number>; external_queues: Record<string, number>;
  spillback_links: string[]; completed_so_far: number;
}
export interface SimulationRunResult {
  scenario_label: string; demand_fingerprint: string; horizon_s: number; dt_s: number;
  requested_trips: number; completed_trips: number; pending_in_network: number; pending_external: number;
  total_delay_veh_min: number; external_wait_veh_min: number; avg_delay_per_trip_min: number;
  /** Horas-persona: depende de ocupación supuesta por modo (siempre `supuesto`). Opcional: backends previos no lo envían. */
  total_person_delay_hours?: number; occupancy_assumption_note?: string;
  link_metrics: LinkMetric[]; timeline: TimelinePoint[];
}
export interface ComparisonResult {
  case_id: string; demand_label: string; delta_delay_veh_min: number; delta_delay_pct: number;
  delta_completed_trips: number; delta_person_delay_hours?: number; staggered_origins?: string[]; displacement_veh_min?: number; recommendation: string; proposal_rejected_for_spillover: boolean;
  spillover_alerts: SpilloverAlert[]; base: SimulationRunResult; proposal: SimulationRunResult;
}
export interface SimulateRequest {
  case_id: string; project_id?: string; demand_id: string | null; dt_s: number; record_timeline: boolean; proposal: ProposalPatch | null;
}
export interface DelayVpnRequest {
  currency: string; capex_musd: number; annual_net_cashflow_musd: number; operating_years: number;
  discount_rate_annual: number; delay_months: number; monthly_holding_cost_musd: number;
  redesign_cost_musd: number; salvage_value_musd: number; is_cancelled: boolean; notes: string;
}
export interface DelayVpnResponse {
  currency: string; base_npv_musd: number;
  delayed_npv_low_musd: number; delayed_npv_mid_musd: number; delayed_npv_high_musd: number;
  delta_npv_low_musd: number; delta_npv_mid_musd: number; delta_npv_high_musd: number;
  assumptions_summary: string; data_status: DataStatus;
}

/** POST /api/developer/decision: recomendación para el desarrollador inmobiliario (según supuestos; no es una aprobación). */
export type DeveloperChoice = "avanzar" | "redisenar" | "encargar_estudio";
export interface DecisionReason { texto: string; estatus: DataStatus }
export interface Condicionante {
  id: string; proyecto: string; autoridad: string; resolucion: string; estado: string; pendiente: string; fuente_url: string;
}
export interface DecisionGap { texto: string; cambia_decision: boolean }
export interface DecisionThreshold { nombre: string; valor: number | string; estatus: DataStatus }
export interface DeveloperDecisionRequest {
  case_id: string; vpn: Partial<DelayVpnRequest> | null; spillover: boolean | null; umbrales: { redesign_loss_pct: number } | null;
}
export interface DeveloperDecision {
  decision: DeveloperChoice; titular: string; razones: DecisionReason[]; condicionantes: Condicionante[];
  brechas: DecisionGap[]; umbrales: DecisionThreshold[]; vpn: DelayVpnResponse;
}

/** GET /api/cases/{id}/layers (handoff §3.8). */
export interface CaseLayerInfo {
  name: string; source_dir: string; filename: string; format: string; available: boolean; url: string;
}
/** Metadatos de procedencia que trae cada capa (`metadata`). */
export interface LayerMetadata {
  source_name?: string; source_url?: string; fetched_at?: string; status?: DataStatus; period?: string; notes?: string;
  [k: string]: unknown;
}

/** Proyectos (GET /api/projects). `demo:<case_id>` = caso precargado de solo lectura. */
export type ProjectKind = "template" | "demo" | "user";
export interface ProjectSummary {
  id: string; name: string; kind: ProjectKind; base_case_id: string; description: string;
  created_at: string; updated_at: string; editable: boolean; proposals_count: number; runs_count: number;
  /** Tipo declarado (id de catálogo o etiqueta libre) y su familia; vacíos si no se declaró. */
  tipo?: string; base_tipo?: BaseTipo | "";
}
export interface SavedProposal { label: string; created_at: string; origin: "manual" | "ia" | "caso" | "optimizador"; patch: ProposalPatch }
export interface RunSummary { id: string; created_at: string; proposal_ref: string; metrics: Record<string, number>; label: string }
export interface ProjectDocument { title: string; url: string; source: string; fetched_at: string; status: string }
export interface ProjectDetail extends ProjectSummary {
  saved_proposals: SavedProposal[]; runs: RunSummary[]; assumption_overrides?: AssumptionOverride[]; documents: ProjectDocument[]; notes: string;
}
export interface SourceDocument {
  id: string; title: string; url: string; organismo: string; source: string; fetched_at: string;
  status: "publicado" | "supuesto"; sha256: string; pages: number; content_type: string;
}
export interface CitedValue { value: string; citation: { doc_id: string; page: number } | null; status: "publicado" | "supuesto" }
export interface ProjectDraft {
  nombre: CitedValue | null; ubicacion: CitedValue | null;
  rango_horario?: CitedValue | null; horizonte?: CitedValue | null;
  accesos: CitedValue[]; pistas: CitedValue[]; fases_semaforo: CitedValue[]; demanda: CitedValue[]; mitigaciones: CitedValue[];
  supuestos_clave?: CitedValue[];
  costos?: CitedValue[];
  confirmed_by_human: boolean;
  location?: { address: CitedValue | null; comuna: CitedValue | null } | null;
}

export interface PublicProjectHit {
  title: string; url: string; organismo: string; snippet: string; is_pdf: boolean; source: string; status: string;
  doc_category?: "obra_proyecto" | "estudio_impacto" | "bases_licitacion" | "normativa_manual" | "administrativo_otro" | null;
  is_specific_work?: boolean | null;
  simulability?: "alta" | "parcial" | "solo_referencia" | null;
  why_category?: string;
}
/** Lectura del PDF con Inkling: borrador "estimado", nunca reemplaza el título oficial. */
export interface HitEnrichment {
  url: string; priority: number; read: boolean; ai_title: string; ai_summary: string;
  pages_read: number; model: string; status: string; note: string;
}
export interface PublicDocumentPreview {
  url: string; title: string; organismo: string; source: string; is_pdf: boolean;
  summary: string; linked_pdfs: PublicProjectHit[]; mode: string; note: string;
}
export interface PublicProjectSearchResult {
  query: string; organismo: string; mode: string; hits: PublicProjectHit[]; note: string;
}

export interface ProjectLocation { lat: number; lon: number; address: string; comuna: string }
/** GET /api/projects/nearest-base: la forma exacta puede variar; se leen los campos conocidos con tolerancia. */
export interface NearestBase { id?: string; project_id?: string; base_case_id?: string; name?: string; distancia_m?: number; aviso?: string | null }
export interface PlanDraft { nombre?: string; resumen?: string; preguntas_clave?: string[]; medidas_iniciales?: string[]; datos_faltantes?: string[] }
export type Tipo = "acceso_comercial" | "interseccion" | "corredor";
export interface Suggestion { text: string; kind: "propuesta" | "pregunta"; refs?: string[] }

export interface CoverageFeature { type: "Feature"; geometry: { type: "Polygon"; coordinates: number[][][] }; properties: { name: string; project_id?: string; base_case_id?: string; nivel: string } }
export interface CoverageCollection { type: "FeatureCollection"; features: CoverageFeature[] }
export interface GeoResult { label: string; lat: number; lon: number; comuna?: string; region?: string; bbox?: [number, number, number, number] }

export interface AreaStats { links: number; intersections: number; signals: number; stops: number }
export interface AreaMeta {
  id: string; name: string; center: [number, number]; radius_m: number; bbox: [number, number, number, number];
  fetched_at: string; expires_at: string; stale: boolean; source: string; stats: AreaStats; case_id?: string; adapted_reason?: string | null; advice?: { rationale?: string | null } | null;
}
export interface AreaBuildResult { area: AreaMeta; cache_hit?: boolean }

export type BaseTipo = "cruce" | "acceso" | "corredor" | "barrio";
export interface IntentOption { label: string; descripcion: string; base_tipo: BaseTipo; tipo_catalogo_id: string | null; confianza: number }
export interface IntentResult { opciones: IntentOption[]; source: "inkling" | "mistral" | "local"; pipeline?: DraftPipeline | null }

export interface AssumptionSpec {
  parametro: string; valor_actual: number; unidad: string; limites: [number, number]; descripcion: string; entero?: boolean;
  /** Variable del registro a la que pertenece (null si el servidor no la registra). */
  variable_id?: string | null;
}
/** Variable del registro por familia de proyecto; las de nivel B se muestran como «no simulado». */
export interface VariableItem {
  id: string; label: string; role: "palanca" | "calibracion"; mechanism: string; unit: string; level: "A" | "B";
  note: string; proposable?: boolean; applicable: boolean; active: boolean; reason: string; citas?: string[];
}
export interface VariablesPayload {
  project_id: string; tipo: string; family: BaseTipo; items: VariableItem[];
  selection: { source: "heuristica" | "inkling" | "manual"; model: string; selected_at: string } | null;
  pipeline?: { source: "inkling" | "heuristica"; model: string | null; descartadas: number; motivo_respaldo: string | null };
}
export interface AssumptionOverride { parametro: string; valor: number; unidad: string; status: "publicado" | "supuesto"; razonamiento: string; citas: string[]; confianza: string; source?: "ia" | "manual" }
export interface CalibSuggestion {
  parametro: string; valor_actual: number; valor_sugerido: number; rango: [number, number]; unidad: string;
  status: "publicado" | "supuesto"; citas: Record<string, unknown>[]; razonamiento: string; confianza: string; limites: [number, number]; informado_por_ia: boolean;
}
export type Hora = "punta_manana" | "punta_tarde" | "valle";
export interface CalibResult {
  suggestions: CalibSuggestion[]; descartadas: unknown[]; warnings: string[];
  pipeline: { text_model: string | null; ocr_model: string | null; provider: string | null; prompt_version: string };
}
export interface ApplyResult { project: ProjectDetail; created: boolean; aplicadas: unknown[]; rechazadas: unknown[] }
export interface ExplainResult { texto?: string; titular: string; resumen: string; puntos: string[]; que_hacer: string; advertencias: string[]; source: "inkling" | "mistral" | "plantilla"; validated: boolean }

/** POST /api/simulate/optimize (docs/diseno/optimizador-semaforico.md §4.1). */
export interface OptimizeOptions { objective: "veh_delay" | "person_delay"; max_transversal_saturation: number }
export interface OptimizeResult {
  case_id: string; demand_id: string; feasible: boolean; best_proposal: ProposalPatch; comparison: ComparisonResult;
  iterations_evaluated: number; reason: string; objective_used: string; elapsed_ms: number;
}
/** Paquete de evidencia del agente de datos (POST /api/ai/gather-evidence). */
export interface PackItem { titulo: string; organismo: string; url: string; fecha: string; tipo: string; status: DataStatus; extracto: string; doc_id?: string | null }
export interface PackTrace { tool: string; args: Record<string, unknown>; ok: boolean; resumen: string; ms: number }
export interface EvidencePack {
  id: string; created_at: string; project_id: string | null; case_id: string | null;
  items: PackItem[]; no_encontrado: string[]; traza: PackTrace[]; pipeline: Record<string, unknown>; resumen: string; advertencias: string[];
}
