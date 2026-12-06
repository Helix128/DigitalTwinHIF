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
  assumptions: string[]; data_gaps: string[]; source_pages: string[];
  confirmed_by_human: boolean;
}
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
  delta_completed_trips: number; delta_person_delay_hours?: number; recommendation: string; proposal_rejected_for_spillover: boolean;
  spillover_alerts: SpilloverAlert[]; base: SimulationRunResult; proposal: SimulationRunResult;
}
export interface SimulateRequest {
  case_id: string; demand_id: string | null; dt_s: number; record_timeline: boolean; proposal: ProposalPatch | null;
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

/** GET /api/cases/{id}/layers (handoff §3.8). */
export interface CaseLayerInfo {
  name: string; source_dir: string; filename: string; format: string; available: boolean; url: string;
}
/** Metadatos de procedencia que trae cada capa (`metadata`). */
export interface LayerMetadata {
  source_name?: string; source_url?: string; fetched_at?: string; status?: DataStatus; period?: string; notes?: string;
  [k: string]: unknown;
}
