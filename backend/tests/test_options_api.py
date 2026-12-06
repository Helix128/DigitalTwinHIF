"""API /options/evaluate y /references/* con fixtures (sin red)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from options_support import CASE_ID, FIX, build_use_case

from digital_twin.infrastructure.references.json_references import (
    JsonNearbyCases,
    JsonSocialPrices,
    JsonTenderComparables,
)
from digital_twin.interfaces.http import dependencies
from digital_twin.interfaces.http.app import create_app


@pytest.fixture()
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(dependencies, "get_evaluate_options_use_case", lambda: build_use_case())
    monkeypatch.setattr(dependencies, "get_tender_source",
                        lambda: JsonTenderComparables(FIX / "tender_comparables.json"))
    monkeypatch.setattr(dependencies, "get_nearby_source",
                        lambda: JsonNearbyCases(FIX / "nearby_cases.json"))
    monkeypatch.setattr(dependencies, "get_prices_source",
                        lambda: JsonSocialPrices(FIX / "social_prices.json"))
    return TestClient(create_app())


def test_evaluate_returns_criteria_front_and_sources(client: TestClient) -> None:
    r = client.post("/options/evaluate", json={"case_id": CASE_ID, "max_candidates": 4,
                                                "reference_date": "2026-01-15"})
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["buffer_m"] == 100 and j["buffer_status"] == "supuesto"
    assert set(j["baseline"]["criteria"]) == {
        "mobility", "hospital_access", "exposed_population", "capex",
        "social_time_cost", "social_regulatory_risk"}
    assert j["front"] and j["candidates"]
    for c in j["candidates"]:
        for crit in c["criteria"].values():
            assert crit["status"] in {"observado", "publicado", "estimado", "supuesto"}
            assert "method" in crit and "unit" in crit
    assert all(c["road_metrics"] is None for c in j["complements"])
    assert any(u.startswith("https://") for u in j["sources"])


def test_evaluate_validation_and_errors(client: TestClient) -> None:
    assert client.post("/options/evaluate", json={"case_id": "no_existe"}).status_code == 404
    bad = client.post("/options/evaluate", json={"case_id": CASE_ID, "weights": {"x": 1}})
    assert bad.status_code == 422
    assert client.post("/options/evaluate", json={"case_id": CASE_ID, "max_candidates": 0}).status_code == 422
    assert client.post("/options/evaluate", json={"case_id": CASE_ID, "demand_profile": "zz"}).status_code == 422


def test_evaluate_weights_are_labeled(client: TestClient) -> None:
    j = client.post("/options/evaluate", json={"case_id": CASE_ID, "max_candidates": 3,
                                                "weights": {"mobility": 2, "capex": 1}}).json()
    assert j["weights_status"] == "supuesto" and j["ranking"]


def test_references_endpoints(client: TestClient) -> None:
    comp = client.get("/references/comparables").json()
    assert comp["kind"] == "comparables" and len(comp["records"]) == 5
    assert client.get("/references/nearby").json()["records"][0]["events"]
    assert client.get("/references/social-prices").json()["records"][0]["url"]
    assert client.get("/references/otra").status_code == 404
