"""Pruebas Pass 2: enriquecimiento Croma con Contraloría Chile y CMF (HTTP mockeado y caché offline)."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.models import EvidenceStatus
from digital_twin.infrastructure.integrations.croma_adapter import CromaEvidenceAdapter
from digital_twin.interfaces.http.app import create_app
from digital_twin.interfaces.http.dependencies import get_settings

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"


def _mock_croma_response(url: str, payload: dict) -> httpx.Response:
    request = httpx.Request("POST", url, json=payload)
    if url.endswith("/cl/red-movilidad/route/v1"):
        body = {
            "data": {
                "found": True,
                "as_of": "2026-12-01T00:00:00Z",
                "route": {
                    "short_name": payload.get("route_id", "405"),
                    "long_name": "Maipú - Cantagallo",
                    "trips_per_week": 1400,
                    "services": [{"service_id": "L", "days": ["monday"], "trips": 220}],
                },
            }
        }
    elif url.endswith("/cl/red-movilidad/stops-search/v1"):
        body = {
            "data": {
                "as_of": "2026-12-01T00:00:00Z",
                "total": 2,
                "stops": [
                    {"code": "PC150", "name": "Av. Andrés Bello / N. Tajamar", "route_codes": ["405", "406"]},
                    {"code": "PC151", "name": "Costanera Center", "route_codes": ["405"]},
                ],
            }
        }
    elif url.endswith("/cl/leychile/norm/v1"):
        body = {
            "data": {
                "found": True,
                "norm": {
                    "norm_id": "1095541",
                    "name": "Ley 20958",
                    "title": "ESTABLECE UN SISTEMA DE APORTES AL ESPACIO PÚBLICO",
                    "current_version_date": "2020-11-12",
                },
            }
        }
    elif url.endswith("/cl/contraloria-cl/dictamenes-search/v1"):
        query = payload.get("query", "")
        if query == "Costanera Center":
            body = {
                "data": {
                    "total": 2,
                    "results": [
                        {
                            "id": "022426N12",
                            "number": "22426",
                            "year": 2012,
                            "issued_date": "2012-04-19",
                            "subject": "Atiende presentación de Fundación relativa a Proyecto Costanera Center",
                            "official_url": "https://www.contraloria.cl/pdfbuscador/dictamenes/022426N12/html",
                            "status": "publicado",
                        }
                    ],
                }
            }
        else:
            body = {
                "data": {
                    "total": 53,
                    "results": [
                        {
                            "id": "E370766N23",
                            "number": "E370766",
                            "year": 2023,
                            "issued_date": "2023-07-20",
                            "subject": "Convenios de aportes voluntarios para mitigar impactos viales vs Ley 20.958.",
                            "official_url": "https://www.contraloria.cl/pdfbuscador/dictamenes/E370766N23/html",
                            "status": "publicado",
                        }
                    ],
                }
            }
    elif url.endswith("/cl/cmf/regulations-search/v1"):
        body = {
            "data": {
                "as_of": "2026-12-05T10:32:42.546Z",
                "total": 4,
                "results": [
                    {
                        "id": "ncg-316-2011",
                        "type": "NCG",
                        "number": "316",
                        "year": 2011,
                        "title": "NORMAS SOBRE VALORIZACION DE INVERSIONES INMOBILIARIAS.",
                        "official_url": "https://www.cmfchile.cl/normativa/ncg_316_2011.pdf",
                        "status": "publicado",
                    }
                ],
            }
        }
    else:
        return httpx.Response(404, request=request, json={"error": "not found"})

    return httpx.Response(200, request=request, json=body)


@pytest.mark.asyncio
async def test_croma_adapter_enriches_contraloria_and_cmf_with_mocked_http(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls: list[tuple[str, dict]] = []

    async def fake_post(self, url: str, *, headers=None, json=None, **kwargs):
        calls.append((url, json or {}))
        return _mock_croma_response(url, json or {})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    adapter = CromaEvidenceAdapter(
        api_key="test-key",
        base_url="https://api.croma.run",
        cache_dir=tmp_path,
        fallback_to_cache=True,
    )
    records = await adapter.fetch_case_evidence(
        case_id="costanera_nueva_tajamar",
        routes=("405",),
        center_lat=-33.4155,
        center_lon=-70.6056,
    )

    called_urls = [u for u, _ in calls]
    assert any(u.endswith("/cl/contraloria-cl/dictamenes-search/v1") for u in called_urls)
    assert any(u.endswith("/cl/cmf/regulations-search/v1") for u in called_urls)

    cgr_records = [r for r in records if r.id.startswith("croma_contraloria_")]
    assert len(cgr_records) == 2
    for rec in cgr_records:
        assert rec.status == EvidenceStatus.PUBLICADO
        assert rec.via == "croma"
        assert rec.cached is False
        assert rec.source_url.startswith("https://www.contraloria.cl/")
        assert rec.period

    cmf_records = [r for r in records if r.id == "croma_cmf_regulations_inmobiliaria"]
    assert len(cmf_records) == 1
    cmf = cmf_records[0]
    assert cmf.status == EvidenceStatus.PUBLICADO
    assert cmf.via == "croma"
    assert cmf.cached is False
    assert "4 normas generales" in cmf.value
    assert "NCG 316 (2011)" in cmf.value
    assert cmf.source_url == "https://www.cmfchile.cl/normativa/ncg_316_2011.pdf"
    assert "NO estados financieros" in cmf.notes


@pytest.mark.asyncio
async def test_croma_adapter_offline_merges_case_and_legal_cmf_cache() -> None:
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

    ids = {r.id for r in records}
    assert any(rid.startswith("croma_red_") for rid in ids)
    assert any(rid.startswith("croma_contraloria_") for rid in ids)
    assert "croma_cmf_regulations_inmobiliaria" in ids
    assert all(r.cached is True for r in records)
    assert all(r.status == EvidenceStatus.PUBLICADO for r in records)
    assert all(r.via == "croma" for r in records)


@pytest.mark.asyncio
async def test_croma_adapter_http_error_falls_back_to_merged_cache(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    shutil.copy(CASES_DIR / "cache" / "costanera_nueva_tajamar_croma.json", tmp_path / "costanera_nueva_tajamar_croma.json")
    shutil.copy(CASES_DIR / "cache" / "croma_legal_cmf.json", tmp_path / "croma_legal_cmf.json")

    async def failing_post(self, url: str, **kwargs):
        raise httpx.ConnectError("network unreachable", request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.AsyncClient, "post", failing_post)

    adapter = CromaEvidenceAdapter(
        api_key="test-key",
        base_url="https://api.croma.run",
        cache_dir=tmp_path,
        fallback_to_cache=True,
    )
    records = await adapter.fetch_case_evidence(
        case_id="costanera_nueva_tajamar",
        routes=("405",),
        center_lat=-33.4155,
        center_lon=-70.6056,
    )
    assert any(r.id.startswith("croma_contraloria_") for r in records)
    assert any(r.id == "croma_cmf_regulations_inmobiliaria" for r in records)
    assert all(r.cached is True for r in records)

    strict_adapter = CromaEvidenceAdapter(
        api_key="test-key",
        base_url="https://api.croma.run",
        cache_dir=tmp_path,
        fallback_to_cache=False,
    )
    with pytest.raises(ExternalIntegrationError):
        await strict_adapter.fetch_case_evidence(
            case_id="costanera_nueva_tajamar",
            routes=("405",),
            center_lat=-33.4155,
            center_lon=-70.6056,
        )


def test_api_croma_enrich_live_mocked_returns_contraloria_and_cmf(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    async def fake_post(self, url: str, *, headers=None, json=None, **kwargs):
        return _mock_croma_response(url, json or {})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    monkeypatch.setenv("CROMA_API_KEY", "test-key")
    monkeypatch.setenv("CROMA_FALLBACK_TO_CACHE", "true")
    monkeypatch.setenv("CROMA_CACHE_DIR", str(tmp_path))
    get_settings.cache_clear()
    try:
        with TestClient(create_app()) as client:
            response = client.post(
                "/api/croma/enrich",
                json={"case_id": "costanera_nueva_tajamar"},
            )
    finally:
        get_settings.cache_clear()

    assert response.status_code == 200, response.text
    records = response.json()["records"]
    ids = {r["id"] for r in records}
    assert "croma_contraloria_022426N12" in ids
    assert "croma_contraloria_E370766N23" in ids
    assert "croma_cmf_regulations_inmobiliaria" in ids
    cached_file = tmp_path / "costanera_nueva_tajamar_croma.json"
    assert cached_file.exists()
    saved = json.loads(cached_file.read_text(encoding="utf-8"))
    assert any(item["id"] == "croma_cmf_regulations_inmobiliaria" for item in saved)
