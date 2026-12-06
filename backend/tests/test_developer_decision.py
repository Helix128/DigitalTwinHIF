"""Regla «¿avanzo, rediseño o pido un estudio?»: ramas, prioridad, determinismo y HTTP."""

from __future__ import annotations

import re

import pytest
from fastapi.testclient import TestClient

from digital_twin.domain.developer_decision import (
    DecisionThresholds,
    DeveloperDecision as D,
    decide,
)
from digital_twin.domain.models import EvidenceStatus, RegulatoryMilestone, VpnRangeComparison
from digital_twin.interfaces.http.app import create_app

APPROVAL = re.compile(r"aprobad|aprobaci|aprueb|autoriz|oficial|garantiz|certificad|avalad|luz verde", re.I)


def vpn(base=100.0, low=-5.0, mid=-3.0, high=-1.0) -> VpnRangeComparison:
    return VpnRangeComparison("MUSD", base, base + low, base + mid, base + high, low, mid, high, "x")


def ms(pending="Falta resolución") -> RegulatoryMilestone:
    return RegulatoryMilestone("m1", "Proy", "Tit", "Permiso", "DOM", "Res 1", "En trámite", "2026-01-01",
                               "", "mec", pending, "https://example.cl/x")


def texts(r):
    return [r.titular] + [t for t, _ in r.razones] + [b.texto for b in r.brechas]


# (vpn, gaps, spillover, esperado)
TABLE = [
    (None, [], False, D.ENCARGAR_ESTUDIO),
    (vpn(), ["Sin aforo UOCT"], False, D.ENCARGAR_ESTUDIO),
    (vpn(), ["Vigencia del semáforo"], False, D.ENCARGAR_ESTUDIO),
    (vpn(), [], None, D.ENCARGAR_ESTUDIO),
    (vpn(), ["Sin aforo"], True, D.ENCARGAR_ESTUDIO),  # (a) > (b)
    (None, [], True, D.ENCARGAR_ESTUDIO),
    (vpn(), ["Longitud de tramos supuesta"], True, D.REDISENAR),
    (vpn(low=-20.0), [], False, D.REDISENAR),
    (vpn(low=-20.0), [], True, D.REDISENAR),
    (vpn(), ["Longitud de tramos supuesta"], False, D.AVANZAR),
    (vpn(), [], False, D.AVANZAR),
]


@pytest.mark.parametrize("v,gaps,spill,expected", TABLE)
def test_rule_table(v, gaps, spill, expected):
    r = decide(v, [ms()], gaps, spill)
    assert r.decision is expected
    assert r.razones and all(isinstance(s, EvidenceStatus) for _, s in r.razones)
    assert not any(APPROVAL.search(t) for t in texts(r))
    assert r.titular.startswith("Según los supuestos")
    assert decide(v, [ms()], gaps, spill) == r  # determinismo


def test_threshold_boundary_and_editable():
    v = vpn(low=-10.0)  # exactamente 10 % del base: no supera
    assert decide(v, [], [], False).decision is D.AVANZAR
    assert decide(v, [], [], False, DecisionThresholds(redesign_loss_pct=5.0)).decision is D.REDISENAR
    assert decide(vpn(low=-20.0), [], [], False, DecisionThresholds(redesign_loss_pct=25.0)).decision is D.AVANZAR


def test_condicionantes_only_pending_and_keywords_editable():
    r = decide(vpn(), [ms(), ms("")], ["otra cosa"], False)
    assert len(r.condicionantes) == 1 and r.condicionantes[0].fuente_url.startswith("https://")
    th = DecisionThresholds(critical_gap_keywords=("otra",))
    r2 = decide(vpn(), [], ["otra cosa", "aforo"], False, th)
    assert r2.decision is D.ENCARGAR_ESTUDIO
    assert [b.cambia_decision for b in r2.brechas] == [True, False]


@pytest.mark.parametrize("case_id", ["costanera_nueva_tajamar", "costanera_holanda_hospital"])
def test_http_ok(case_id):
    c = TestClient(create_app())
    r = c.post("/api/developer/decision", json={"case_id": case_id, "spillover": False})
    assert r.status_code == 200
    j = r.json()
    assert set(j) == {"decision", "titular", "razones", "condicionantes", "brechas", "umbrales", "vpn"}
    assert j["decision"] in {"avanzar", "redisenar", "encargar_estudio"}
    assert all(x["estatus"] in {"observado", "publicado", "estimado", "supuesto"} for x in j["razones"])
    assert all(u["estatus"] == "supuesto" for u in j["umbrales"])
    ref = c.post("/api/finance/vpn", json={
        "capex_musd": 1, "annual_net_cashflow_musd": 1, "operating_years": 1,
        "discount_rate_annual": 0.1, "delay_months": 0}).json()
    assert set(j["vpn"]) == set(ref)
    r2 = c.post("/api/developer/decision", json={"case_id": case_id, "spillover": None})
    assert r2.json()["decision"] == "encargar_estudio"


def test_http_threshold_override_and_422():
    c = TestClient(create_app())
    body = {"case_id": "costanera_nueva_tajamar", "spillover": False}
    a = c.post("/api/developer/decision", json={**body, "umbrales": {"redesign_loss_pct": 0}}).json()
    b = c.post("/api/developer/decision", json={**body, "umbrales": {"redesign_loss_pct": 100000}}).json()
    assert a["umbrales"][0]["valor"] == 0 and b["umbrales"][0]["valor"] == 100000
    assert c.post("/api/developer/decision", json={}).status_code == 422
    assert c.post("/api/developer/decision", json={"case_id": "x", "spillover": "quizá"}).status_code == 422
    assert c.post("/api/developer/decision", json={"case_id": "x", "vpn": {"capex_musd": -1}}).status_code == 422
    assert c.post("/api/developer/decision",
                  json={"case_id": "x", "umbrales": {"redesign_loss_pct": -1}}).status_code == 422
    assert c.post("/api/developer/decision", json={"case_id": "no_existe", "spillover": False}).status_code == 404
