"""Composition Root: único punto donde se inyecta infraestructura en casos de uso."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from digital_twin.application.areas import (
    BuildAreaUseCase,
    GetAreaUseCase,
    ListAreasUseCase,
    StudyAreaAdvisorPort,
)
from digital_twin.application.ports import ProposalDrafterPort
from digital_twin.application.use_cases import (
    CalculateDelayVpnUseCase,
    CompareScenariosUseCase,
    DraftProposalUseCase,
    EnrichCaseEvidenceUseCase,
    OptimizeSignalPlanUseCase,
)
from digital_twin.infrastructure.ai.prompt_library import default_library
from digital_twin.infrastructure.config.settings import Settings
from digital_twin.infrastructure.areas.heuristic_advisor import HeuristicStudyAreaAdvisor
from digital_twin.infrastructure.areas.local_osm_index import LocalOsmIndex
from digital_twin.infrastructure.areas.overpass_area_source import OverpassAreaSource
from digital_twin.infrastructure.areas.overpass_client import OverpassClient
from digital_twin.infrastructure.finance.vpn_calculator import DeterministicVpnCalculator
from digital_twin.infrastructure.geodata.chile_boundary import ChileBoundary
from digital_twin.infrastructure.geocoding.nominatim_adapter import NominatimGeocoder
from digital_twin.infrastructure.integrations.croma_adapter import CromaEvidenceAdapter
from digital_twin.infrastructure.integrations.inkling_adapter import InklingProposalDrafterAdapter
from digital_twin.infrastructure.integrations.mistral_adapter import MistralProposalDrafterAdapter
from digital_twin.infrastructure.optimization.constrained_signal_optimizer import (
    ConstrainedSignalOptimizer,
)
from digital_twin.infrastructure.persistence.composite_case_repository import (
    CompositeCaseRepository,
)
from digital_twin.infrastructure.persistence.json_area_store import JsonAreaStore
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.persistence.json_project_repository import JsonProjectRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


def get_area_store() -> JsonAreaStore:
    return JsonAreaStore(get_settings().resolved_areas_dir())


def get_case_repository() -> CompositeCaseRepository:
    return CompositeCaseRepository(
        JsonCaseRepository(get_settings().resolved_cases_dir()), get_area_store()
    )


def get_project_repository() -> JsonProjectRepository:
    s = get_settings()
    return JsonProjectRepository(
        s.resolved_cases_dir(), s.resolved_projects_dir(), area_store=get_area_store()
    )


@lru_cache(maxsize=1)
def get_chile_boundary() -> ChileBoundary:
    return ChileBoundary()


def get_study_area_advisor() -> StudyAreaAdvisorPort:
    """Inkling 2 Mini decide radio y centro (respaldo Mistral texto); la heurística cubre fallos o falta de keys."""
    from digital_twin.infrastructure.ai.study_area_advisor import InklingStudyAreaAdvisor
    from digital_twin.infrastructure.documents.models import InklingTextModel, MistralTextModel

    s = get_settings()
    heuristic = HeuristicStudyAreaAdvisor()
    if s.inkling_api_key:
        text = InklingTextModel(api_key=s.inkling_api_key, base_url=s.inkling_base_url, model=s.inkling_model)
    elif s.mistral_api_key:
        text = MistralTextModel(api_key=s.mistral_api_key, model=s.mistral_model)
    else:
        return heuristic
    return InklingStudyAreaAdvisor(text_model=text, prompts=default_library(), fallback=heuristic)


@lru_cache(maxsize=1)
def get_build_area_use_case() -> BuildAreaUseCase:
    """Singleton: conserva el candado global de 1 construcción concurrente."""
    s = get_settings()
    return BuildAreaUseCase(
        store=get_area_store(),
        source=OverpassAreaSource(
            OverpassClient(url=s.overpass_url.split(",")),
            local=LocalOsmIndex(s.osm_index_path) if s.osm_index_path else None,
        ),
        advisor=get_study_area_advisor(),
        boundary=get_chile_boundary(),
        ttl_days=s.area_cache_ttl_days,
    )


def get_list_areas_use_case() -> ListAreasUseCase:
    return ListAreasUseCase(get_area_store())


def get_get_area_use_case() -> GetAreaUseCase:
    return GetAreaUseCase(get_area_store())


@lru_cache(maxsize=1)
def get_geocoder() -> NominatimGeocoder:
    return NominatimGeocoder()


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
    # Regla: Inkling para texto; Mistral solo OCR (o respaldo de texto sin INKLING_API_KEY).
    if s.inkling_api_key:
        adapter = InklingProposalDrafterAdapter(
            api_key=s.inkling_api_key,
            base_url=s.inkling_base_url,
            model=s.inkling_model,
            mistral_api_key=s.mistral_api_key,
            mistral_ocr_model=s.mistral_ocr_model,
            system_prompt=default_library().get("refine_proposal"),
        )
    else:
        adapter = MistralProposalDrafterAdapter(
            api_key=s.mistral_api_key,
            model=s.mistral_model,
            ocr_model=s.mistral_ocr_model,
            system_prompt=default_library().get("refine_proposal"),
        )
    return DraftProposalUseCase(case_repo=get_case_repository(), drafter=adapter)


get_ai_draft_use_case = get_mistral_use_case


def get_pipeline_info(has_pdf: bool = False) -> dict[str, str | None]:
    """Modelos efectivos del pipeline de borrador (solo metadatos, sin red)."""
    s = get_settings()
    text_model = s.inkling_model if s.inkling_api_key else s.mistral_model
    ocr_model = s.mistral_ocr_model if has_pdf and s.mistral_api_key else None
    return {"text_model": text_model, "ocr_model": ocr_model}


@lru_cache(maxsize=1)
def get_organism_registry():  # type: ignore[no-untyped-def]
    """Registro de organismos (backend/data/organismos.json); alimenta la lista blanca de descargas."""
    from digital_twin.application import documents
    from digital_twin.infrastructure.organismos.json_registry import JsonOrganismRegistry

    registry = JsonOrganismRegistry(Path(get_settings().organismos_path))
    documents.configure_registry(registry)
    return registry


@lru_cache(maxsize=1)
def get_evidence_pack_store():  # type: ignore[no-untyped-def]
    from digital_twin.infrastructure.persistence.json_evidence_pack_store import JsonEvidencePackStore

    return JsonEvidencePackStore(Path(get_settings().evidence_packs_dir))


# --- Evaluación multicriterio (aditivo) -----------------------------------------------------
def _refs_dir() -> Path:
    return get_settings().resolved_references_dir()


def get_tender_source():  # type: ignore[no-untyped-def]
    from digital_twin.infrastructure.integrations.mercado_publico_adapter import (
        FallbackTenderSource,
        MercadoPublicoTenderSource,
        load_seeds,
    )
    from digital_twin.infrastructure.references.json_references import JsonTenderComparables

    s = get_settings()
    file_src = JsonTenderComparables(_refs_dir() / "tender_comparables.json")
    if not s.mercado_publico_ticket:
        return file_src
    api = MercadoPublicoTenderSource(
        ticket=s.mercado_publico_ticket,
        seeds=load_seeds(_refs_dir() / "mercado_publico_codes.json"),
        cache_dir=Path(s.mercado_publico_cache_dir),
        base_url=s.mercado_publico_base_url,
        daily_limit=s.mercado_publico_daily_limit,
    )
    return FallbackTenderSource(api, file_src)


def get_nearby_source():  # type: ignore[no-untyped-def]
    from digital_twin.infrastructure.references.json_references import JsonNearbyCases

    return JsonNearbyCases(_refs_dir() / "nearby_cases.json")


def get_prices_source():  # type: ignore[no-untyped-def]
    from digital_twin.infrastructure.references.json_references import JsonSocialPrices

    return JsonSocialPrices(_refs_dir() / "social_prices.json")


def get_evaluate_options_use_case():  # type: ignore[no-untyped-def]
    from digital_twin.application.options import EvaluateOptionsUseCase
    from digital_twin.infrastructure.references.json_references import (
        GeojsonCensus,
        JsonUfSeries,
    )

    s = get_settings()
    sim = DiscreteQueueTrafficSimulator()
    census_path = s.resolved_cases_dir() / "layers" / "censo_2024_costanera.geojson"
    return EvaluateOptionsUseCase(
        case_repo=get_case_repository(),
        simulator=sim,
        optimizer=ConstrainedSignalOptimizer(simulator=sim),
        comparables=get_tender_source(),
        nearby=get_nearby_source(),
        prices=get_prices_source(),
        uf=JsonUfSeries(_refs_dir() / "uf_series.json"),
        census=GeojsonCensus(census_path),
    )
