"""Tests unitarios para InklingProposalDrafterAdapter y wiring en dependencies.py."""

from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from digital_twin.application.use_cases import DraftProposalUseCase
from digital_twin.domain.errors import DomainValidationError, ExternalIntegrationError
from digital_twin.infrastructure.config.settings import Settings
from digital_twin.infrastructure.integrations.inkling_adapter import InklingProposalDrafterAdapter
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.interfaces.http import dependencies


def _repo() -> JsonCaseRepository:
    return JsonCaseRepository(Settings().resolved_cases_dir())


def test_inkling_valid_json_produces_unconfirmed_patch() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    real_link = case.network.links[0]
    captured: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["auth"] = request.headers.get("authorization")
        captured["body"] = json.loads(request.content.decode("utf-8"))
        content = json.dumps(
            {
                "id": "inkling_test_1",
                "name": "Ajuste pistas",
                "summary": "Prueba válida con ID real.",
                "signal_overrides": [],
                "lane_overrides": [
                    {
                        "link_id": real_link.id,
                        "lanes": real_link.lanes,
                        "saturation_flow_vph": None,
                    }
                ],
                "offset_overrides": {},
                "assumptions": ["Uso exclusivo de IDs reales"],
                "data_gaps": [],
            }
        )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": content}}]},
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        base_url="https://inkling.velum.sh/v1",
        model="inkling-2-mini",
        transport=httpx.MockTransport(handler),
    )
    uc = DraftProposalUseCase(case_repo=repo, drafter=adapter)
    patch = asyncio.run(uc.execute(case_id=case.id, user_prompt="Mantener pistas en primer tramo"))

    assert captured["url"] == "https://inkling.velum.sh/v1/chat/completions"
    assert captured["auth"] == "Bearer test-inkling-key-placeholder"
    assert captured["body"]["model"] == "inkling-2-mini"
    assert captured["body"]["response_format"] == {"type": "json_object"}
    assert patch.id == "inkling_test_1"
    assert patch.confirmed_by_human is False
    assert len(patch.lane_overrides) == 1
    assert patch.lane_overrides[0].link_id == real_link.id


def test_inkling_markdown_fenced_json_cleanup() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")

    fenced_content = (
        "```json\n"
        + json.dumps(
            {
                "id": "inkling_fenced",
                "name": "Con fences",
                "summary": "JSON envuelto en markdown.",
                "signal_overrides": [],
                "lane_overrides": [],
                "offset_overrides": {},
                "assumptions": [],
                "data_gaps": [],
            }
        )
        + "\n```"
    )

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": fenced_content}}]},
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )
    uc = DraftProposalUseCase(case_repo=repo, drafter=adapter)
    patch = asyncio.run(uc.execute(case_id=case.id, user_prompt="Sin cambios"))

    assert patch.id == "inkling_fenced"
    assert patch.confirmed_by_human is False


def test_inkling_hallucinated_link_id_rejected_by_use_case() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")

    def handler(_request: httpx.Request) -> httpx.Response:
        content = json.dumps(
            {
                "id": "inkling_bad_id",
                "name": "ID alucinado",
                "summary": "Usa un tramo inexistente.",
                "signal_overrides": [],
                "lane_overrides": [
                    {"link_id": "tramo_inventado_999", "lanes": 2, "saturation_flow_vph": None}
                ],
                "offset_overrides": {},
                "assumptions": [],
                "data_gaps": [],
            }
        )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": content}}]},
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )
    uc = DraftProposalUseCase(case_repo=repo, drafter=adapter)

    with pytest.raises(DomainValidationError):
        asyncio.run(uc.execute(case_id=case.id, user_prompt="Modificar calle inventada"))


def test_inkling_missing_api_key_raises_external_integration_error() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    adapter = InklingProposalDrafterAdapter(api_key="")

    with pytest.raises(ExternalIntegrationError, match="INKLING_API_KEY"):
        asyncio.run(adapter.draft_from_prompt(case=case, user_prompt="Propuesta cualquiera"))


def test_inkling_pdf_without_mistral_key_raises_error() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        mistral_api_key="",
    )

    with pytest.raises(ExternalIntegrationError, match="MISTRAL_API_KEY"):
        asyncio.run(
            adapter.draft_from_prompt(
                case=case,
                user_prompt="Extraer PDF",
                pdf_bytes=b"%PDF-1.4 dummy",
                pdf_filename="expediente.pdf",
            )
        )


def test_dependencies_selects_inkling_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    fake_settings = Settings(
        llm_provider="inkling",
        inkling_api_key="test-inkling-key-placeholder",
        mistral_api_key="",
    )
    monkeypatch.setattr(dependencies, "get_settings", lambda: fake_settings)
    uc = dependencies.get_mistral_use_case()
    assert isinstance(uc._drafter, InklingProposalDrafterAdapter)
