import type { DataStatus } from "./types";

/** Contrato de POST /options/evaluate y GET /references/*. Solo tipos: la lógica vive en application/optionsModel.ts. */
export type CriterionKey = "mobility" | "hospital_access" | "exposed_population" | "capex" | "social_time_cost" | "social_regulatory_risk";
export type WeightKey = "mobility" | "hospital_access" | "exposed_population" | "capex";

export interface OptionRange { low: number; mid: number; high: number }
export interface OptionCriterion {
  key: string; label: string; value: number | null; unit: string; status: DataStatus; method: string;
  range: OptionRange | null; sources: string[]; notes: string[]; detail: Record<string, unknown>;
}
export interface OptionCandidate {
  id: string; label: string; origin: "baseline" | "optimizer" | "catalog";
  interventions: Record<string, unknown>[]; proposal_patch: Record<string, unknown>;
  criteria: Record<string, OptionCriterion>; axes: Record<string, number | null>; recommendation: string | null;
}
export interface OptionComplement {
  type: string; label: string; kind: string; reason: string;
  capex_per_unit: OptionCriterion; social_regulatory_risk: OptionCriterion; road_metrics: null;
}
export interface OptionsEvaluation {
  case_id: string; demand_id: string; reference_date: string; seed: number; buffer_m: number; buffer_status: "supuesto"; queue_share: number;
  baseline: OptionCandidate; candidates: OptionCandidate[]; front: string[]; dominated: Record<string, string[]>;
  axes_used: string[]; axes_dropped: Record<string, string>; discarded: { id: string; label: string; reason: string }[];
  complements: OptionComplement[]; ranking: string[] | null; weights: Record<string, number> | null; weights_status: string;
  truncated: boolean; sources: string[]; notes: string[];
}
export interface OptionsEvaluateBody {
  case_id: string; demand_profile?: string; weights?: Record<string, number>;
  buffer_m?: number; queue_share?: number; max_candidates?: number; timeout_s?: number; seed?: number; use_optimizer?: boolean;
}

export interface ComparableRef {
  id: string; typology: string; title: string; buyer: string; comuna: string; amount: number; currency: string; amount_kind: string;
  amount_date: string; quantity: number | null; unit: string; url: string; quote: string; source_date: string; accessed: string;
  status: DataStatus; notes: string;
}
export interface NearbyEventRef { date: string; kind: string; description: string; count: number | null; url: string; quote: string; status: DataStatus }
export interface NearbyCaseRef {
  id: string; name: string; lat: number | null; lon: number | null; comuna: string; typology: string;
  events: NearbyEventRef[]; reported_effects: { description: string; url: string; quote: string; status: DataStatus }[];
}
export type ReferenceKind = "comparables" | "nearby" | "social-prices";
export interface ReferenceList<T> { kind: ReferenceKind; records: T[] }
