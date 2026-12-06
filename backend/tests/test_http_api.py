"""Tests HTTP end-to-end sobre la capa de interfaces (FastAPI)."""

from __future__ import annotations

from fastapi.testclient import TestClient

from digital_twin.interfaces.http.app import create_app


def test_http_health_cases_compare_and_vpn() -> None:
    client = TestClient(create_app())

    r_health = client.get("/health")
    assert r_health.status_code == 200
    assert r_health.json() == {"status": "ok"}

    r_cases = client.get("/api/cases")
    assert r_cases.status_code == 200
    case_ids = r_cases.json()["case_ids"]
    assert "costanera_nueva_tajamar" in case_ids
    assert "costanera_holanda_hospital" in case_ids

    r_comp = client.post("/api/simulate/compare", json={"case_id": "costanera_nueva_tajamar"})
    assert r_comp.status_code == 200
    comparisons = r_comp.json()["comparisons"]
    assert len(comparisons) == 3

    r_vpn = client.post(
        "/api/finance/vpn",
        json={
            "currency": "MUSD",
            "capex_musd": 200.0,
            "annual_net_cashflow_musd": 32.0,
            "operating_years": 15,
            "discount_rate_annual": 0.09,
            "delay_months": 18,
            "monthly_holding_cost_musd": 0.45,
            "redesign_cost_musd": 35.0,
        },
    )
    assert r_vpn.status_code == 200
    body = r_vpn.json()
    assert body["delta_npv_mid_musd"] < 0
