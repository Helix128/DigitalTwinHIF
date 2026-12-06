"""Composition Root: único punto donde se inyecta infraestructura en casos de uso."""

from __future__ import annotations

from functools import lru_cache

from digital_twin.application.ports import ProposalDrafterPort
from digital_twin.application.use_cases import (
    CalculateDelayVpnUseCase,
    CompareScenariosUseCase,
    DraftProposalUseCase,
    EnrichCaseEvidenceUseCase,
    OptimizeSignalPlanUseCase,
)
from digital_twin.infrastructure.config.settings import Settings
from digital_twin.infrastructure.finance.vpn_calculator import DeterministicVpnCalculator
from digital_twin.infrastructure.integrations.croma_adapter import CromaEvidenceAdapter
from digital_twin.infrastructure.integrations.inkling_adapter import InklingProposalDrafterAdapter
from digital_twin.infrastructure.integrations.mistral_adapter import MistralProposalDrafterAdapter
from digital_twin.infrastructure.optimization.constrained_signal_optimizer import (
    ConstrainedSignalOptimizer,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


def get_case_repository() -> JsonCaseRepository:
    return JsonCaseRepository(get_settings().resolved_cases_dir())


def get_compare_use_case() -> CompareScenariosUseCase:
    return CompareScenariosUseCase(
        case_repo=get_case_repository(),
        simulator=DiscreteQueueTrafficSimulator(),
    )


def get_optimize_use_case() -> OptimizeSignalPlanUseCase:
    return OptimizeSignalPlanUseCase(
        case_repo=get_case_repository(),
        optimizer=ConstrainedSignalOptimizer(simulator=DiscreteQueueTrafficSimulator()),
    )


def get_vpn_use_case() -> CalculateDelayVpnUseCase:
    return CalculateDelayVpnUseCase(calculator=DeterministicVpnCalculator())


def get_croma_use_case() -> EnrichCaseEvidenceUseCase:
    s = get_settings()
    adapter = CromaEvidenceAdapter(
        api_key=s.croma_api_key,
        base_url=s.croma_base_url,
        cache_dir=s.resolved_cache_dir(),
        timeout_seconds=s.croma_timeout_seconds,
        fallback_to_cache=s.croma_fallback_to_cache,
    )
    return EnrichCaseEvidenceUseCase(case_repo=get_case_repository(), evidence_provider=adapter)


def get_mistral_use_case() -> DraftProposalUseCase:
    s = get_settings()
    adapter: ProposalDrafterPort
    if s.llm_provider == "inkling" or (not s.mistral_api_key and s.inkling_api_key):
        adapter = InklingProposalDrafterAdapter(
            api_key=s.inkling_api_key,
            base_url=s.inkling_base_url,
            model=s.inkling_model,
            mistral_api_key=s.mistral_api_key,
            mistral_ocr_model=s.mistral_ocr_model,
        )
    else:
        adapter = MistralProposalDrafterAdapter(
            api_key=s.mistral_api_key,
            model=s.mistral_model,
            ocr_model=s.mistral_ocr_model,
        )
    return DraftProposalUseCase(case_repo=get_case_repository(), drafter=adapter)
