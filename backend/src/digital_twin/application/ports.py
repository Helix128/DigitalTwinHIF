"""Puertos (interfaces) definidos por la capa de aplicación."""

from __future__ import annotations

from typing import Protocol

from digital_twin.domain.models import (
    CaseStudy,
    DemandSet,
    EvidenceRecord,
    FinancialAssumptions,
    Network,
    OptimizationConstraints,
    OptimizationResult,
    ProposalPatch,
    SignalPlan,
    SimulationRunResult,
    VpnRangeComparison,
)


class CaseRepositoryPort(Protocol):
    def list_case_ids(self) -> list[str]: ...
    def get_case(self, case_id: str) -> CaseStudy: ...


class TrafficSimulatorPort(Protocol):
    def run(
        self,
        *,
        scenario_label: str,
        network: Network,
        signal_plans: tuple[SignalPlan, ...],
        demand: DemandSet,
        dt_s: int = 5,
        record_timeline: bool = True,
    ) -> SimulationRunResult: ...


class FinanceCalculatorPort(Protocol):
    def evaluate_delay_vpn(self, assumptions: FinancialAssumptions) -> VpnRangeComparison: ...


class EvidenceProviderPort(Protocol):
    async def fetch_case_evidence(
        self,
        *,
        case_id: str,
        routes: tuple[str, ...],
        center_lat: float,
        center_lon: float,
        normative_query: str | None = None,
    ) -> list[EvidenceRecord]: ...


class SignalOptimizerPort(Protocol):
    def optimize(
        self,
        *,
        case: CaseStudy,
        demand_id: str,
        constraints: OptimizationConstraints,
        dt_s: int = 5,
    ) -> OptimizationResult: ...


class ProposalDrafterPort(Protocol):
    async def draft_from_prompt(
        self,
        *,
        case: CaseStudy,
        user_prompt: str,
        pdf_bytes: bytes | None = None,
        pdf_filename: str | None = None,
    ) -> ProposalPatch: ...
