"""Tests Pass 3: endurecimiento offline de Inkling y especificidad de URLs en Croma."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import httpx
import pytest

from digital_twin.application.use_cases import DraftProposalUseCase
from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.infrastructure.config.settings import Settings
from digital_twin.infrastructure.integrations.croma_adapter import CromaEvidenceAdapter
from digital_twin.infrastructure.integrations.inkling_adapter import (
    InklingProposalDrafterAdapter,
    _extract_json_object,
)
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"


def _repo() -> JsonCaseRepository:
    return JsonCaseRepository(Settings().resolved_cases_dir())


def _sample_patch_dict() -> dict[str, object]:
    return {
        "id": "inkling_hardened_1",
        "name": "Ajuste verde peatonal y desfase",
        "summary": "Sube verde en Nueva Tajamar y fija desfase en Nueva Tobalaba.",
        "signal_overrides": [
            {
                "intersection_id": "int_tajamar",
                "phase_id": "ph_tajamar_cross",
                "green_s": 44,
            }
        ],
        "lane_overrides": [],
        "offset_overrides": {"int_tobalaba": 20},
        "assumptions": ["IDs verificados contra catálogo real."],
        "data_gaps": [],
    }


def test_inkling_extract_json_strips_think_block_with_braces() -> None:
    payload = _sample_patch_dict()
    raw = (
        "<think>\n"
        "Voy a revisar {signal_overrides: descartado} y evaluar opciones {foo: bar}.\n"
        "</think>\n"
        + json.dumps(payload, ensure_ascii=False)
    )
    parsed = _extract_json_object(raw)
    assert parsed["id"] == "inkling_hardened_1"
    assert parsed["offset_overrides"] == {"int_tobalaba": 20}


def test_inkling_parses_think_block_and_markdown_fences_end_to_end() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    payload = _sample_patch_dict()
    wrapped = (
        "<think>Analizando int_tajamar y {borrador_invalido}...</think>\n"
        "Aquí está la propuesta solicitada:\n"
        "```json\n"
        + json.dumps(payload, ensure_ascii=False)
        + "\n```\n"
        "Fin de la respuesta."
    )

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": wrapped}}]},
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )
    uc = DraftProposalUseCase(case_repo=repo, drafter=adapter)
    patch = asyncio.run(
        uc.execute(
            case_id=case.id,
            user_prompt="+6s verde peatonal en Nueva Tajamar y desfase 20s en Nueva Tobalaba",
        )
    )

    assert patch.id == "inkling_hardened_1"
    assert patch.confirmed_by_human is False
    assert patch.signal_overrides[0].intersection_id == "int_tajamar"
    assert patch.signal_overrides[0].phase_id == "ph_tajamar_cross"
    assert patch.signal_overrides[0].green_s == 44
    assert patch.offset_overrides == {"int_tobalaba": 20}


def test_inkling_retries_without_response_format_on_http_400() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    payload = _sample_patch_dict()
    sent_bodies: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_bodies.append(body)
        if "response_format" in body:
            return httpx.Response(
                400,
                json={"error": {"message": "response_format is not supported"}},
            )
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": "```json\n" + json.dumps(payload, ensure_ascii=False) + "\n```"
                        }
                    }
                ]
            },
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )
    uc = DraftProposalUseCase(case_repo=repo, drafter=adapter)
    patch = asyncio.run(uc.execute(case_id=case.id, user_prompt="Desfase 20s en Nueva Tobalaba"))

    assert len(sent_bodies) == 2
    assert sent_bodies[0]["response_format"] == {"type": "json_object"}
    assert "response_format" not in sent_bodies[1]
    assert patch.id == "inkling_hardened_1"
    assert patch.confirmed_by_human is False


def test_inkling_retry_still_failing_raises_external_integration_error() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    attempts = 0

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(400, text="bad request")

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )

    with pytest.raises(ExternalIntegrationError, match="HTTP 400"):
        asyncio.run(adapter.draft_from_prompt(case=case, user_prompt="Prueba fallo"))
    assert attempts == 2


def test_inkling_handles_null_collections_and_list_content_blocks() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")
    body = {
        "id": "inkling_nulls",
        "name": "Propuesta vacía segura",
        "summary": "Sin overrides.",
        "signal_overrides": None,
        "lane_overrides": None,
        "offset_overrides": None,
        "assumptions": None,
        "data_gaps": None,
    }

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": [
                                {"type": "text", "text": json.dumps(body, ensure_ascii=False)}
                            ]
                        }
                    }
                ]
            },
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )
    patch = asyncio.run(adapter.draft_from_prompt(case=case, user_prompt="Sin cambios"))

    assert patch.id == "inkling_nulls"
    assert patch.signal_overrides == ()
    assert patch.lane_overrides == ()
    assert patch.offset_overrides == {}
    assert patch.confirmed_by_human is False


def test_inkling_non_json_response_raises_external_integration_error() -> None:
    repo = _repo()
    case = repo.get_case("costanera_nueva_tajamar")

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "<think>Sin datos</think> No es JSON"}}]},
        )

    adapter = InklingProposalDrafterAdapter(
        api_key="test-inkling-key-placeholder",
        transport=httpx.MockTransport(handler),
    )
    with pytest.raises(ExternalIntegrationError, match="JSON válido"):
        asyncio.run(adapter.draft_from_prompt(case=case, user_prompt="Algo"))


@pytest.mark.asyncio
async def test_croma_red_movilidad_builds_specific_official_urls(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    async def fake_post(self, url: str, *, headers=None, json=None, **kwargs):
        payload = json or {}
        request = httpx.Request("POST", url, json=payload)
        if url.endswith("/cl/red-movilidad/route/v1"):
            route_id = payload.get("route_id", "405")
            body = {
                "data": {
                    "found": True,
                    "as_of": "2026-12-01T00:00:00Z",
                    "route": {
                        "short_name": route_id,
                        "long_name": "Maipú - Cantagallo",
                        "trips_per_week": 1872,
                        "services": [{"service_id": "L", "days": ["monday"], "trips": 284}],
                    },
                }
            }
            return httpx.Response(200, request=request, json=body)
        if url.endswith("/cl/red-movilidad/stops-search/v1"):
            body = {
                "data": {
                    "as_of": "2026-12-01T00:00:00Z",
                    "total": 2,
                    "stops": [
                        {
                            "code": "PC1227",
                            "name": "Nueva Tajamar / esq. Av. Andrés Bello",
                            "route_codes": ["405", "405c"],
                        },
                        {
                            "code": "PC269",
                            "name": "Av. Vitacura / esq. Encomenderos",
                            "route_codes": ["405"],
                        },
                    ],
                }
            }
            return httpx.Response(200, request=request, json=body)
        return httpx.Response(404, request=request, json={"error": "not mocked"})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    adapter = CromaEvidenceAdapter(
        api_key="test-key",
        base_url="https://api.croma.run",
        cache_dir=tmp_path,
        fallback_to_cache=False,
    )
    records = await adapter.fetch_case_evidence(
        case_id="costanera_nueva_tajamar",
        routes=("405", "405c"),
        center_lat=-33.4155,
        center_lon=-70.6056,
    )

    by_id = {r.id: r for r in records}
    assert (
        by_id["croma_red_route_405"].source_url
        == "https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido=405"
    )
    assert (
        by_id["croma_red_route_405c"].source_url
        == "https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido=405c"
    )
    assert (
        by_id["croma_red_stops_costanera_nueva_tajamar"].source_url
        == "https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt=PC1227"
    )
    for rec in records:
        assert rec.source_url.startswith("https://www.red.cl/")
        assert rec.source_url != "https://www.red.cl/"


@pytest.mark.asyncio
async def test_croma_red_movilidad_prefers_explicit_official_url_when_provided(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    async def fake_post(self, url: str, *, headers=None, json=None, **kwargs):
        request = httpx.Request("POST", url, json=json or {})
        if url.endswith("/cl/red-movilidad/route/v1"):
            return httpx.Response(
                200,
                request=request,
                json={
                    "data": {
                        "found": True,
                        "as_of": "2026-12-01T00:00:00Z",
                        "route": {
                            "short_name": "405",
                            "long_name": "Maipú - Cantagallo",
                            "official_url": "https://www.red.cl/recorrido/405-oficial",
                            "trips_per_week": 1872,
                            "services": [{"service_id": "L", "days": ["monday"], "trips": 284}],
                        },
                    }
                },
            )
        return httpx.Response(404, request=request, json={"error": "not mocked"})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    adapter = CromaEvidenceAdapter(
        api_key="test-key",
        base_url="https://api.croma.run",
        cache_dir=tmp_path,
        fallback_to_cache=False,
    )
    records = await adapter.fetch_case_evidence(
        case_id="costanera_nueva_tajamar",
        routes=("405",),
        center_lat=-33.4155,
        center_lon=-70.6056,
    )
    assert records[0].source_url == "https://www.red.cl/recorrido/405-oficial"


@pytest.mark.asyncio
async def test_croma_offline_cache_upgrades_generic_red_urls() -> None:
    adapter = CromaEvidenceAdapter(
        api_key="",
        base_url="https://api.croma.run",
        cache_dir=CASES_DIR / "cache",
        fallback_to_cache=True,
    )
    records = await adapter.fetch_case_evidence(
        case_id="costanera_nueva_tajamar",
        routes=("405",),
        center_lat=-33.4155,
        center_lon=-70.6056,
    )
    red_routes = [r for r in records if r.id.startswith("croma_red_route_")]
    red_stops = [r for r in records if r.id.startswith("croma_red_stops_")]
    assert red_routes
    assert red_stops
    for rec in red_routes:
        code = rec.id.removeprefix("croma_red_route_")
        assert (
            rec.source_url
            == f"https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido={code}"
        )
    for rec in red_stops:
        assert rec.source_url.startswith(
            "https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt="
        )
