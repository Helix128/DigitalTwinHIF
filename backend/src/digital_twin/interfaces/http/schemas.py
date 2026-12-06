"""DTOs HTTP (Pydantic v2) para la capa de interfaces."""

from __future__ import annotations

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
    assumptions: list[str] = Field(default_factory=list)
    data_gaps: list[str] = Field(default_factory=list)
    source_pages: list[str] = Field(default_factory=list)
    confirmed_by_human: bool = False


class CompareRequestDTO(BaseModel):
    case_id: str
    demand_id: str | None = None
    dt_s: int = Field(default=5, ge=1, le=15)
    record_timeline: bool = True
    proposal: ProposalPatchDTO | None = None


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
