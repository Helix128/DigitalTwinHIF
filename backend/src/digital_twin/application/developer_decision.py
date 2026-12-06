"""Caso de uso: decisión del desarrollador inmobiliario sobre un caso."""

from __future__ import annotations

from dataclasses import dataclass

from digital_twin.application.use_cases import CalculateDelayVpnUseCase
from digital_twin.application.ports import CaseRepositoryPort
from digital_twin.domain.developer_decision import (
    DecisionThresholds,
    DeveloperDecisionResult,
    decide,
)
from digital_twin.domain.models import FinancialAssumptions, VpnRangeComparison


@dataclass(frozen=True)
class DeveloperDecisionOutcome:
    result: DeveloperDecisionResult
    vpn: VpnRangeComparison | None


class DecideDeveloperUseCase:
    def __init__(self, case_repo: CaseRepositoryPort, vpn: CalculateDelayVpnUseCase) -> None:
        self._repo = case_repo
        self._vpn = vpn

    def execute(
        self,
        case_id: str,
        assumptions: FinancialAssumptions | None = None,
        spillover: bool | None = None,
        thresholds: DecisionThresholds | None = None,
    ) -> DeveloperDecisionOutcome:
        case = self._repo.get_case(case_id)
        vpn = self._vpn.execute(assumptions or case.financial_defaults)
        result = decide(vpn, case.regulatory_history, case.data_gaps, spillover, thresholds)
        return DeveloperDecisionOutcome(result=result, vpn=vpn)
