"""DTOs HTTP (Pydantic v2) para la capa de interfaces."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class SignalPhaseOverrideDTO(BaseModel):
    intersection_id: str
    phase_id: str
    green_s: int = Field(ge=5, le=180)


class LaneOverrideDTO(BaseModel):
    link_id: str
    lanes: int = Field(ge=0)
    saturation_flow_vph: float | None = Field(default=None, ge=0)


class ProposalPatchDTO(BaseModel):
    id: str
    name: str
    summary: str = ""
    signal_overrides: list[SignalPhaseOverrideDTO] = Field(default_factory=list)
    lane_overrides: list[LaneOverrideDTO] = Field(default_factory=list)
    offset_overrides: dict[str, int] = Field(default_factory=dict)
    stagger_overrides: dict[str, float] = Field(default_factory=dict)
    assumptions: list[str] = Field(default_factory=list)
    data_gaps: list[str] = Field(default_factory=list)
    source_pages: list[str] = Field(default_factory=list)
    confirmed_by_human: bool = False


class CompareRequestDTO(BaseModel):
    case_id: str
    project_id: str | None = None  # usa el caso derivado (overrides de supuestos del proyecto)
    demand_id: str | None = None
    dt_s: int = Field(default=5, ge=1, le=15)
    record_timeline: bool = True
    proposal: ProposalPatchDTO | None = None


class OptimizeRequestDTO(BaseModel):
    case_id: str
    project_id: str | None = None
    demand_id: str | None = None
    dt_s: int = Field(default=5, ge=1, le=15)
    max_transversal_saturation: float = Field(default=0.85, gt=0.0, le=1.0)
    min_green_s: int = Field(default=10, ge=5, le=180)
    max_green_s: int = Field(default=120, ge=5, le=180)
    objective: Literal["veh_delay", "person_delay"] = "veh_delay"
    preserve_cycle: bool = True
    max_evaluations: int = Field(default=80, ge=1, le=300)


class DelayVpnRequestDTO(BaseModel):
    currency: str = "MUSD"
    capex_musd: float = Field(ge=0)
    annual_net_cashflow_musd: float
    operating_years: int = Field(gt=0)
    discount_rate_annual: float = Field(gt=0.0, lt=1.0)
    delay_months: int = Field(ge=0)
    monthly_holding_cost_musd: float = Field(default=0.0, ge=0)
    redesign_cost_musd: float = Field(default=0.0, ge=0)
    salvage_value_musd: float = Field(default=0.0, ge=0)
    is_cancelled: bool = False
    notes: str = ""


class CromaEnrichRequestDTO(BaseModel):
    case_id: str
    normative_query: str | None = None


# --- Evaluación multicriterio (aditivo) -----------------------------------------------------
class OptionsEvaluateRequestDTO(BaseModel):
    case_id: str
    demand_profile: str | None = None  # id del DemandSet; por defecto el central
    weights: dict[str, float] | None = None  # supuesto del usuario; solo reordena
    buffer_m: float = Field(default=100.0, ge=0, le=1000)
    queue_share: float = Field(default=0.25, gt=0, le=1)
    max_candidates: int = Field(default=12, ge=1, le=40)
    timeout_s: float = Field(default=20.0, gt=0, le=60)
    seed: int = 0
    reference_date: str | None = None  # ISO; fecha de normalización UF
    use_optimizer: bool = True


class RangeDTO(BaseModel):
    low: float
    mid: float
    high: float


class CriterionDTO(BaseModel):
    key: str
    label: str
    value: float | None
    unit: str
    status: Literal["observado", "publicado", "estimado", "supuesto"]
    method: str
    range: RangeDTO | None = None
    sources: list[str] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
    detail: dict = Field(default_factory=dict)


class CandidateDTO(BaseModel):
    id: str
    label: str
    origin: Literal["baseline", "optimizer", "catalog"]
    interventions: list[dict]
    proposal_patch: ProposalPatchDTO
    criteria: dict[str, CriterionDTO]
    axes: dict[str, float | None]
    recommendation: str | None = None


class DiscardedDTO(BaseModel):
    id: str
    label: str
    reason: str


class ComplementDTO(BaseModel):
    type: str
    label: str
    kind: str
    reason: str
    capex_per_unit: CriterionDTO
    social_regulatory_risk: CriterionDTO
    road_metrics: None = None


class OptionsEvaluateResponseDTO(BaseModel):
    case_id: str
    demand_id: str
    demand_fingerprint: str
    reference_date: str
    seed: int
    buffer_m: float
    buffer_status: Literal["supuesto"] = "supuesto"
    queue_share: float
    baseline: CandidateDTO
    candidates: list[CandidateDTO]
    front: list[str]
    dominated: dict[str, list[str]]
    axes_used: list[str]
    axes_dropped: dict[str, str]
    discarded: list[DiscardedDTO]
    complements: list[ComplementDTO]
    ranking: list[str] | None
    weights: dict[str, float] | None
    weights_status: str
    truncated: bool
    sources: list[str]
    notes: list[str]
    prioritizer_used: bool
