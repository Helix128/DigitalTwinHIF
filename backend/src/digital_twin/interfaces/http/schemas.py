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
