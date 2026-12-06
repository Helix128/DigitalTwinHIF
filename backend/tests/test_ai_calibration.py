"""Calibración de supuestos con IA, explicación validada, asesor de zona y prompts. Sin red."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from digital_twin.application.ai_calibration import (
    ExplainResultUseCase,
    allowed_numbers,
    template_explanation,
    validate_explanation,
    validate_suggestions,
)
from digital_twin.application.areas import StudyAreaContext
from digital_twin.application.assumptions import apply_overrides, catalog
from digital_twin.domain.documents import DocumentExtract, SourceDocument
from digital_twin.domain.errors import DomainValidationError
from digital_twin.infrastructure.ai.prompt_library import PROMPT_NAMES, PromptLibrary
from digital_twin.infrastructure.ai.study_area_advisor import InklingStudyAreaAdvisor
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.persistence.json_project_repository import (
    JsonProjectRepository,
    project_from_dict,
)
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http import routes_documents as rd
from digital_twin.interfaces.http import routes_projects
from digital_twin.interfaces.http.app import create_app

CASES = Path(__file__).resolve().parents[2] / "cases"
CASE = "costanera_nueva_tajamar"
GREEN = "signal_plans.plan_base_tajamar.phases.ph_ab_main.green_s"
FLOW = "demand.dem_mid.flows[lk_ab_west_in:auto]"
URL = "https://www.infraestructurapublica.cl/la-inversion-hara-cencosud-las-54-nuevas-mitigaciones-viales-del-costanera-center/"


class FakeText:
    model_name = "inkling-fake"

    def __init__(self, *outs: Any) -> None:
        self.outs, self.calls, self.users = list(outs), 0, []

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        self.calls += 1
        self.users.append(user)
        out = self.outs[min(self.calls - 1, len(self.outs) - 1)]
        if isinstance(out, Exception):
            raise out
        return out


class MemStore:
    def __init__(self, status: str = "publicado") -> None:
        doc = SourceDocument(id="doc1", title="Acta", url="https://mop.gob.cl/a.pdf", organismo="MOP",
                             source="mop", fetched_at="2026-12-01", status=status, sha256="x", pages=2)
        ex = DocumentExtract(doc_id="doc1", pages=("Portada", "Ciclo semafórico de 90 s; verde 46 s."))
        self._d = {"doc1": (doc, ex)}

    def get(self, doc_id: str):  # noqa: ANN201
        return (self._d[doc_id][0], b"x") if doc_id in self._d else None

    def get_extract(self, doc_id: str):  # noqa: ANN201
        return self._d[doc_id][1] if doc_id in self._d else None


@pytest.fixture
def case():  # noqa: ANN201
    return JsonCaseRepository(CASES).get_case(CASE)


def _lookup(status: str = "publicado"):  # noqa: ANN202
    s = MemStore(status)
    return lambda i: (s.get(i)[0], s.get_extract(i)) if s.get(i) else None


def _sug(parametro: str, valor: Any, **kw: Any) -> dict[str, Any]:
    d = {"parametro": parametro, "valor_sugerido": valor, "rango": [valor, valor],
         "status": "supuesto", "citas": [], "razonamiento": "Práctica típica del eje.",
         "confianza": "media"}
    d.update(kw)
    return d


# --- prompts ------------------------------------------------------------------------------------

def test_prompts_load_with_schema_example_and_rules() -> None:
    lib = PromptLibrary()
    for name in PROMPT_NAMES:
        text = lib.get(name)
        assert lib.version(name) not in ("", "0"), name
        assert "{{include" not in text and "---\nversion" not in text
        assert "Esquema de salida" in text and "Ejemplo" in text, name
        assert "NUNCA calculas" in text and "SOLO con un objeto JSON" in text, name
    assert "publicado" in lib.get("calibrate_assumptions") and "rango" in lib.get("calibrate_assumptions")


def test_missing_prompt_raises() -> None:
    with pytest.raises(DomainValidationError):
        PromptLibrary().get("no_existe")


# --- catálogo / límites -------------------------------------------------------------------------

def test_catalog_and_apply_overrides(case) -> None:  # noqa: ANN001
    ids = {s.parametro for s in catalog(case)}
    assert {GREEN, FLOW, "occupancy.auto", "occupancy.bus_red"} <= ids
    new = apply_overrides(case, [(GREEN, 46), (FLOW, 1000), ("occupancy.auto", 1.5)])
    cur = {s.parametro: s.valor_actual for s in catalog(new)}
    assert cur[GREEN] == 46 and cur[FLOW] == 1000 and cur["occupancy.auto"] == 1.5
    # alias por id de intersección
    alias = apply_overrides(case, [("signal_plans.int_tajamar.phases.ph_ab_main.green_s", 44)])
    assert {s.parametro: s.valor_actual for s in catalog(alias)}[GREEN] == 44
    # el caso original no se muta
    assert {s.parametro: s.valor_actual for s in catalog(case)}[GREEN] == 42


@pytest.mark.parametrize(
    "param,val",
    [(GREEN, 4), (GREEN, 181), (GREEN, 150), ("occupancy.auto", 5), ("occupancy.bus_red", 5),
     (FLOW, 99999), ("nope.param", 1), (GREEN, float("nan"))],
)
def test_apply_rejects_out_of_limits(case, param: str, val: float) -> None:  # noqa: ANN001
    with pytest.raises(DomainValidationError):
        apply_overrides(case, [(param, val)])  # 150 s de verde rompe ciclo > 180 s


# --- validación de sugerencias -----------------------------------------------------------------

def test_validation_drops_invalid_and_keeps_valid(case) -> None:  # noqa: ANN001
    raw = {"suggestions": [
        _sug(GREEN, 46),
        _sug("fantasma.x", 3),
        _sug(GREEN, 50),  # duplicado
        _sug("occupancy.auto", 7),  # fuera de límites
        _sug("occupancy.bus_red", 40, razonamiento="La demora total sería 12 min menos."),  # métrica
        _sug(FLOW, 9_999_999),  # supera capacidad x 1.2
        _sug("occupancy.auto", 1.4, rango=[1.2, 1.6], confianza="rarísima",
             razonamiento="x" * 400),
    ]}
    ok, dropped = validate_suggestions(raw, case, lambda i: None)
    assert [s.parametro for s in ok] == [GREEN, "occupancy.auto"]
    assert len(dropped) == 5
    occ = ok[1]
    assert occ.confianza == "baja" and len(occ.razonamiento) <= 240
    assert occ.rango == (1.2, 1.6) and occ.status == "supuesto"
    assert ok[0].valor_actual == 42 and ok[0].unidad == "s"  # valor_actual lo pone el sistema


def test_citations_publicado_only_when_verified(case) -> None:  # noqa: ANN001
    good = _sug(GREEN, 46, status="publicado", citas=[{"doc_id": "doc1", "page": 2}])
    fake_doc = _sug("occupancy.auto", 1.4, status="publicado", citas=[{"doc_id": "zzz", "page": 1}])
    bad_page = _sug("links.lk_ab_mid.free_flow_speed_kmh", 50, status="publicado",
                    citas=[{"doc_id": "doc1", "page": 9}])
    no_number = _sug("links.lk_ab_east_out.free_flow_speed_kmh", 55, status="publicado",
                     citas=[{"doc_id": "doc1", "page": 2}])  # 55 no figura en la página
    fake_url = _sug("occupancy.bus_red", 40, status="publicado", citas=[{"url": "https://x.cl/inventada"}])
    ok, _ = validate_suggestions(
        {"suggestions": [good, fake_doc, bad_page, no_number, fake_url]}, case, _lookup())
    by = {s.parametro: s for s in ok}
    assert by[GREEN].status == "publicado" and by[GREEN].citas == ({"doc_id": "doc1", "page": 2},)
    for p in ("occupancy.auto", "links.lk_ab_mid.free_flow_speed_kmh",
              "links.lk_ab_east_out.free_flow_speed_kmh", "occupancy.bus_red"):
        assert by[p].status == "supuesto" and by[p].citas == (), p
    assert by["occupancy.auto"].to_dict()["informado_por_ia"] is True


def test_upload_document_never_publicado(case) -> None:  # noqa: ANN001
    s = _sug(GREEN, 46, status="publicado", citas=[{"doc_id": "doc1", "page": 2}])
    ok, _ = validate_suggestions({"suggestions": [s]}, case, _lookup("supuesto"))
    assert ok[0].status == "supuesto" and ok[0].citas  # cita válida pero documento no oficial


def test_url_and_osm_citations(case) -> None:  # noqa: ANN001
    ev = next(e for e in case.evidence if e.source_url == URL)
    nums = "".join(ch for ch in ev.value if ch.isdigit() or ch == " ").split()
    if not nums:
        pytest.skip("evidencia sin número")
    n = float(nums[0])
    s = _sug("links.lk_ab_mid.free_flow_speed_kmh", n if 10 <= n <= 80 else 54, status="publicado",
             citas=[{"url": URL}])
    osm = _sug("links.lk_ab_east_out.free_flow_speed_kmh", 50, status="publicado",
               citas=[{"osm_tag": "maxspeed=50"}])
    ok, _ = validate_suggestions({"suggestions": [s, osm]}, case, lambda i: None, ("maxspeed=50",))
    by = {x.parametro: x for x in ok}
    # La etiqueta OSM llega del cliente: se conserva la cita pero no basta para `publicado`.
    assert by["links.lk_ab_east_out.free_flow_speed_kmh"].status == "supuesto"
    ok2, _ = validate_suggestions({"suggestions": [osm]}, case, lambda i: None, ())
    assert ok2[0].status == "supuesto"  # tag no presente en el contexto


# --- HTTP: calibrar / aplicar / simular --------------------------------------------------------

@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    repo = JsonProjectRepository(CASES, tmp_path / "pr")
    monkeypatch.setattr(deps, "get_project_repository", lambda: repo)
    monkeypatch.setattr(routes_projects, "get_project_repository", lambda: repo)
    store = MemStore()
    monkeypatch.setattr(rd, "get_store", lambda: store)
    monkeypatch.setattr(rd, "get_ocr", lambda: type("O", (), {"model_name": "ocr-fake"})())
    return TestClient(create_app())


def _set_text(monkeypatch: pytest.MonkeyPatch, *outs: Any) -> FakeText:
    m = FakeText(*outs)
    monkeypatch.setattr(rd, "get_text_model", lambda: m)
    return m


def test_http_calibrate_contract(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    m = _set_text(monkeypatch, {"suggestions": [
        _sug(GREEN, 46, status="publicado", citas=[{"doc_id": "doc1", "page": 2}]),
        _sug("occupancy.auto", 1.4, rango=[1.2, 1.6]),
        _sug("inventado", 1),
    ]})
    r = client.post("/api/ai/calibrate", json={
        "case_id": CASE,
        "contexto": {"descripcion": "Punta de tarde", "documentos_ids": ["doc1", "nope"], "hora": "punta_tarde"},
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert [s["parametro"] for s in body["suggestions"]] == [GREEN, "occupancy.auto"]
    first = body["suggestions"][0]
    assert set(first) >= {"parametro", "valor_actual", "valor_sugerido", "rango", "unidad", "status",
                          "citas", "razonamiento", "confianza"}
    assert first["status"] == "publicado" and first["valor_actual"] == 42
    assert body["pipeline"]["text_model"] == "inkling-fake" and body["pipeline"]["ocr_model"] == "ocr-fake"
    assert any("nope" in w for w in body["warnings"])
    assert "Ciclo semafórico de 90 s" in m.users[0] and "catalogo_parametros" in m.users[0]
    assert client.post("/api/ai/calibrate", json={"case_id": CASE, "contexto": {"hora": "madrugada"}}).status_code == 422
    assert client.post("/api/ai/calibrate", json={}).status_code == 422
    assert client.post("/api/ai/calibrate", json={"case_id": "x_no"}).status_code == 404


def test_http_calibrate_model_down_returns_empty(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _set_text(monkeypatch, RuntimeError("sin key"))
    r = client.post("/api/ai/calibrate", json={"case_id": CASE})
    assert r.status_code == 200 and r.json()["suggestions"] == []
    assert r.json()["pipeline"]["text_model"] is None and r.json()["warnings"]


def _ids(r: Any) -> str:
    return r.json()["project"]["id"]


def test_apply_requires_confirmation_and_derives_project(client: TestClient) -> None:
    body = {"case_id": CASE, "aceptadas": [
        {"parametro": GREEN, "valor_sugerido": 46, "razonamiento": "Práctica típica.",
         "citas": [{"doc_id": "doc1", "page": 2}], "confianza": "alta"},
        {"parametro": "occupancy.auto", "valor_sugerido": 9},  # inválido: se rechaza
        {"parametro": FLOW, "valor_sugerido": 1000, "citas": [{"doc_id": "falso", "page": 1}]},
    ]}
    assert client.post("/api/ai/calibrate/apply", json=body).status_code == 422  # sin confirmación
    before = (CASES / f"{CASE}.json").read_bytes()
    r = client.post("/api/ai/calibrate/apply", json={**body, "confirmed_by_human": True})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["created"] is True and out["project"]["kind"] == "user"
    assert [a for a in out["aplicadas"]] == [GREEN, FLOW]
    assert [x["parametro"] for x in out["rechazadas"]] == ["occupancy.auto"]
    ov = {o["parametro"]: o for o in out["project"]["assumption_overrides"]}
    assert ov[GREEN]["status"] == "publicado" and ov[GREEN]["citas"] == ["doc:doc1#p2"]
    assert ov[FLOW]["status"] == "supuesto" and ov[FLOW]["source"] == "ia"
    assert (CASES / f"{CASE}.json").read_bytes() == before  # cases/** intacto
    # persistido y retrocompatible
    pid = _ids(r)
    assert client.get(f"/api/projects/{pid}").json()["assumption_overrides"][0]["parametro"] == GREEN
    # actualizar el mismo proyecto de usuario fusiona
    r2 = client.post("/api/ai/calibrate/apply", json={
        "project_id": pid, "confirmed_by_human": True,
        "aceptadas": [{"parametro": "occupancy.auto", "valor_sugerido": 1.5}]})
    assert r2.json()["created"] is False and len(r2.json()["project"]["assumption_overrides"]) == 3
    # demo sigue de solo lectura: deriva uno nuevo
    r3 = client.post("/api/ai/calibrate/apply", json={
        "project_id": f"demo:{CASE}", "confirmed_by_human": True,
        "aceptadas": [{"parametro": "occupancy.auto", "valor_sugerido": 1.5}]})
    assert r3.json()["created"] is True and _ids(r3) != pid


def test_apply_rejects_incoherent_combination(client: TestClient) -> None:
    r = client.post("/api/ai/calibrate/apply", json={
        "case_id": CASE, "confirmed_by_human": True,
        "aceptadas": [{"parametro": GREEN, "valor_sugerido": 150}]})  # ciclo > 180 s
    assert r.status_code == 422


def test_compare_with_project_uses_overrides(client: TestClient) -> None:
    base = client.post("/api/simulate/compare", json={"case_id": CASE, "demand_id": "dem_mid", "record_timeline": False})
    r = client.post("/api/ai/calibrate/apply", json={
        "case_id": CASE, "confirmed_by_human": True,
        "aceptadas": [{"parametro": FLOW, "valor_sugerido": 800}]})
    pid = _ids(r)
    eff = client.get(f"/api/projects/{pid}/effective-case").json()
    mid = next(d for d in eff["demand_profiles"] if d["id"] == "dem_mid")
    n_auto = sum(1 for t in mid["trips"] if t["origin_link_id"] == "lk_ab_west_in" and t["mode"] == "auto")
    assert n_auto == round(800 * mid["horizon_s"] / 3600)
    der = client.post("/api/simulate/compare", json={
        "case_id": CASE, "project_id": pid, "demand_id": "dem_mid", "record_timeline": False})
    assert der.status_code == 200, der.text
    b, d = base.json()["comparisons"][0], der.json()["comparisons"][0]
    assert d["base"]["requested_trips"] < b["base"]["requested_trips"]
    for c in (b, d):  # mismos viajes en base y propuesta; completados+pendientes == solicitados
        for s in (c["base"], c["proposal"]):
            assert s["completed_trips"] + s["pending_in_network"] + s["pending_external"] == s["requested_trips"]
        assert c["base"]["demand_fingerprint"] == c["proposal"]["demand_fingerprint"]
    bad = client.post("/api/simulate/compare", json={"case_id": "otro", "project_id": pid})
    assert bad.status_code == 422


def test_optimize_with_project_uses_overrides(client: TestClient) -> None:
    r = client.post("/api/ai/calibrate/apply", json={
        "case_id": CASE, "confirmed_by_human": True,
        "aceptadas": [{"parametro": FLOW, "valor_sugerido": 800}]})
    pid = _ids(r)
    body = {"case_id": CASE, "demand_id": "dem_mid", "max_evaluations": 6}
    base = client.post("/api/simulate/optimize", json=body)
    der = client.post("/api/simulate/optimize", json={**body, "project_id": pid})
    assert base.status_code == 200 and der.status_code == 200, der.text
    assert (der.json()["comparison"]["base"]["requested_trips"]
            < base.json()["comparison"]["base"]["requested_trips"])
    assert client.post("/api/simulate/optimize", json={**body, "case_id": "otro", "project_id": pid}).status_code == 422
    # el proyecto acepta propuestas con origen "optimizador"
    sv = client.post(f"/api/projects/{pid}/proposals", json={
        "label": "Plan", "origin": "optimizador", "patch": der.json()["best_proposal"]})
    assert sv.status_code in (200, 201), sv.text


def test_project_without_overrides_is_backward_compatible() -> None:
    p = project_from_dict({"id": "p-aaaaaaaaaaaa", "name": "x", "kind": "user", "base_case_id": CASE,
                           "created_at": "t", "updated_at": "t"})
    assert p.assumption_overrides == ()


# --- explain ------------------------------------------------------------------------------------

COMPARISON = {"case_id": CASE, "delta_delay_pct": -12.5, "proposal_rejected_for_spillover": False,
              "spillover_alerts": [],
              "base": {"total_delay_veh_min": 820.44, "completed_trips": 410, "requested_trips": 420},
              "proposal": {"total_delay_veh_min": 717.9, "completed_trips": 415, "requested_trips": 420}}


def _explain(*outs: Any):  # noqa: ANN202
    m = FakeText(*outs)
    return m, asyncio.run(ExplainResultUseCase(m, PromptLibrary()).execute(COMPARISON))


GOOD = {"titular": "Mejora: baja un 12,5 % el tiempo perdido en la fila.",
        "resumen": "Los minutos perdidos bajan de unos 820 a unos 718 con los mismos viajes. Más autos terminan su recorrido.",
        "puntos": ["Completan su viaje 415 de 420, contra 410 sin el cambio."],
        "que_hacer": "Revisa los supuestos de demanda antes de proponerlo.", "advertencias": []}


def test_explain_accepts_only_input_numbers() -> None:
    m, r = _explain(GOOD)
    assert r.source == "modelo" and m.calls == 1 and r.titular == GOOD["titular"] and r.que_hacer
    assert "veh" not in m.users[0] and "minutos_perdidos" in m.users[0]
    bad = {**GOOD, "titular": "Mejora: baja un 37 % el tiempo perdido."}
    m, r = _explain(bad, GOOD)  # reintento 1 vez, con feedback del error
    assert r.source == "modelo" and m.calls == 2 and "37" in m.users[1] and "rechazada" in m.users[1]
    m, r = _explain(bad, bad)  # luego plantilla
    assert r.source == "plantilla" and m.calls == 2


def _errs(**over: Any) -> list[str]:
    return validate_explanation({**GOOD, **over}, allowed_numbers(COMPARISON))[1]


def test_explain_limits_rejected() -> None:
    assert _errs() == []
    assert any("titular" in e for e in _errs(titular=" ".join(["palabra"] * 15)))
    assert any("resumen" in e for e in _errs(resumen=" ".join(["palabra"] * 61)))
    assert any("frases" in e for e in _errs(resumen="Uno. Dos. Tres. Cuatro."))
    assert any("puntos" in e for e in _errs(puntos=["a", "b", "c", "d"]))
    assert any("punto de" in e for e in _errs(puntos=[" ".join(["palabra"] * 19)]))
    assert any("que_hacer" in e for e in _errs(que_hacer="Haz esto. Y luego esto otro."))
    assert any("advertencias" in e for e in _errs(advertencias=["a", "b", "c"]))
    assert any("falta" in e for e in _errs(titular=""))
    assert validate_explanation("texto", set())[0] is None


def test_explain_forbidden_terms_rejected() -> None:
    for term in ("veh-min", "spillback", "derrame", "transversal", "link", "fase", "offset", "traslado de fila"):
        e = _errs(resumen=f"Hay un problema de {term} en la esquina.")
        assert any("prohibidos" in x and term in x for x in e), term
    assert _errs(resumen="Esa calle lateral queda con la fila hasta la esquina anterior.") == []
    assert _errs(resumen="Un blink y un phase no cuentan.") == []  # palabra completa


def test_explain_number_rounding() -> None:
    allowed = allowed_numbers({"a": 6412.3, "b": 1058.9, "c": -83.5, "d": 14, "e": 12.5})
    from digital_twin.application.documents import numbers_in
    ok = ["unos 6.400", "6.412", "6.410", "1.060", "1.059", "83,5", "84", "14", "12,5", "13", "12"]
    for t in ok:
        assert numbers_in(t) <= allowed, t
    for t in ["37", "5.000", "6.500", "1.200", "99", "20"]:
        assert not numbers_in(t) <= allowed, t
    small = allowed_numbers({"x": 7.0})
    assert not numbers_in("100") <= small and not numbers_in("8") <= small


def test_explain_template_short_simple() -> None:
    from digital_twin.application.documents import numbers_in
    for cmp in (COMPARISON, {**COMPARISON, "delta_delay_pct": 8.0}, {**COMPARISON, "delta_delay_pct": 0.0}):
        t = template_explanation(cmp)
        ok, errs = validate_explanation(t, allowed_numbers(cmp))
        assert ok is not None, errs
    t = template_explanation(COMPARISON)
    assert "Mejora" in t["titular"] and numbers_in(t["resumen"]) <= allowed_numbers(COMPARISON)
    rej = template_explanation({**COMPARISON, "proposal_rejected_for_spillover": True,
                                "spillover_alerts": [{"link_name": "Nueva Tajamar", "spillback_worsened": True}]})
    assert "esquina anterior" in rej["titular"] and any("Nueva Tajamar" in p for p in rej["puntos"])
    assert validate_explanation(rej, allowed_numbers(COMPARISON))[0] is not None
    # Descartada solo porque sube la demora (sin alertas): no debe hablar de la esquina anterior.
    worse = {**COMPARISON, "delta_delay_pct": 10.0, "proposal_rejected_for_spillover": True, "spillover_alerts": []}
    w = template_explanation(worse)
    assert "Empeora" in w["titular"] and "esquina" not in w["titular"]
    # El titular no puede contradecir el signo.
    bad = {**t, "titular": "Mejora: baja la fila."}
    assert validate_explanation(bad, allowed_numbers(worse), worse)[0] is None
    assert "suficientes" in template_explanation({"x": 1})["titular"]


def test_explain_fallback_on_exception() -> None:
    _, r = _explain(RuntimeError("sin key"))
    assert r.source == "plantilla" and r.intentos == 1


def test_http_explain(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    _set_text(monkeypatch, {"veredicto": "Baja 99 %.", "puntos": [], "advertencias": []})
    r = client.post("/api/ai/explain", json={"comparison": COMPARISON})
    assert r.status_code == 200 and r.json()["source"] == "plantilla" and r.json()["validated"]
    assert client.post("/api/ai/explain", json={"comparison": {}}).status_code == 422


# --- asesor de zona -----------------------------------------------------------------------------

CTX = StudyAreaContext(lat=-33.4154, lon=-70.6062, tipo="acceso", tamano="recomendado")


def _advise(*outs: Any):  # noqa: ANN202
    return asyncio.run(InklingStudyAreaAdvisor(FakeText(*outs), PromptLibrary()).advise(CTX))


def test_study_area_advisor_validation_and_fallback() -> None:
    good = {"radius_m": 900, "center_lat": -33.4150, "center_lon": -70.6060, "rationale": "Mall cercano.",
            "confidence": "alta"}
    a = _advise(good)
    assert a.source == "inkling" and a.radius_m == 900 and a.confidence == "alta"
    assert _advise({**good, "radius_m": 50}).radius_m == 250
    assert _advise({**good, "radius_m": 9000}).radius_m == 2500
    assert _advise({**good, "confidence": "??"}).confidence == "baja"
    for bad in ({**good, "center_lat": -33.30}, {**good, "radius_m": "x"}, {**good, "rationale": ""},
                {"nada": 1}, RuntimeError("sin key")):
        f = _advise(bad)
        assert f.source == "heuristica" and f.center_lat == CTX.lat and 250 <= f.radius_m <= 2500
