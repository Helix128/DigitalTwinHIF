"""Selección de proveedor (Inkling texto, Mistral OCR/respaldo) y alias /api/ai/draft-proposal. Sin red."""

from __future__ import annotations

from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient

from digital_twin.infrastructure.config.settings import Settings
from digital_twin.infrastructure.integrations.inkling_adapter import InklingProposalDrafterAdapter
from digital_twin.infrastructure.integrations.mistral_adapter import MistralProposalDrafterAdapter
from digital_twin.interfaces.http import app as app_module
from digital_twin.interfaces.http import dependencies


def _use(monkeypatch: pytest.MonkeyPatch, **kw: str) -> Settings:
    s = Settings(_env_file=None, **kw)  # type: ignore[call-arg]
    monkeypatch.setattr(dependencies, "get_settings", lambda: s)
    return s


def test_default_provider_is_inkling() -> None:
    assert Settings(_env_file=None).llm_provider == "inkling"  # type: ignore[call-arg]


def test_inkling_selected_when_key_even_if_provider_mistral(monkeypatch: pytest.MonkeyPatch) -> None:
    _use(monkeypatch, inkling_api_key="k", mistral_api_key="m", llm_provider="mistral")
    uc = dependencies.get_ai_draft_use_case()
    assert isinstance(uc._drafter, InklingProposalDrafterAdapter)


def test_mistral_fallback_without_inkling_key(monkeypatch: pytest.MonkeyPatch) -> None:
    _use(monkeypatch, inkling_api_key="", mistral_api_key="m")
    assert isinstance(dependencies.get_mistral_use_case()._drafter, MistralProposalDrafterAdapter)


def test_pipeline_info(monkeypatch: pytest.MonkeyPatch) -> None:
    _use(monkeypatch, inkling_api_key="k", mistral_api_key="m")
    assert dependencies.get_pipeline_info(True) == {
        "text_model": "inkling-2-mini",
        "ocr_model": "mistral-ocr-latest",
    }
    assert dependencies.get_pipeline_info(False)["ocr_model"] is None
    _use(monkeypatch, inkling_api_key="", mistral_api_key="m")
    assert dependencies.get_pipeline_info(False)["text_model"] == "mistral-small-latest"


@dataclass
class _Draft:
    id: str = "d1"


class _FakeUC:
    async def execute(self, **_: object) -> _Draft:
        return _Draft()


@pytest.mark.parametrize("path", ["/api/ai/draft-proposal", "/api/mistral/draft-proposal"])
def test_draft_endpoints_share_handler_and_pipeline(
    monkeypatch: pytest.MonkeyPatch, path: str
) -> None:
    _use(monkeypatch, inkling_api_key="k", mistral_api_key="m")
    monkeypatch.setattr(app_module, "get_ai_draft_use_case", lambda: _FakeUC())
    with TestClient(app_module.create_app()) as client:
        r = client.post(path, data={"case_id": "x", "user_prompt": "p"})
    assert r.status_code == 200
    body = r.json()
    assert body["draft"] == {"id": "d1"}
    assert body["pipeline"] == {"text_model": "inkling-2-mini", "ocr_model": None}
