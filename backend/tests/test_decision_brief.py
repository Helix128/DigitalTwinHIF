"""Ayuda a decidir: el código fija qué se puede afirmar y el modelo solo lo redacta."""

from __future__ import annotations

import asyncio
import copy
from typing import Any

import pytest

from digital_twin.application.decision_brief import DecisionBriefUseCase, build_facts
from digital_twin.domain.errors import DomainValidationError


def _cand(cid: str, label: str, mob: float, pend: float, trips: float = 400.0) -> dict[str, Any]:
    return {"id": cid, "label": label,
            "axes": {"mobility": mob, "mobility_pending": pend, "hospital_access": 5.0 + mob / 100,
                     "exposed_population": 100.0, "capex": 10.0},
            "criteria": {"mobility": {"detail": {"requested_trips": trips}}}}


@pytest.fixture
def options() -> dict[str, Any]:
    return {
        "demand_fingerprint": "abc",
        "baseline": _cand("base", "Base", 900.0, 40.0),
        "candidates": [_cand("a", "Más verde a Andrés Bello", 300.0, 10.0),
                       _cand("b", "Ampliar una pista", 500.0, 5.0),
                       _cand("c", "Opción mala", 800.0, 30.0)],
        "front": ["a", "b"], "dominated": {"base": ["a"], "c": ["a", "b"]},
        "axes_used": ["mobility", "mobility_pending"], "axes_dropped": {}, "discarded": [],
        "truncated": False, "notes": [], "complements": [], "weights": None, "ranking": [],
    }


class Model:
    def __init__(self, *answers: Any) -> None:
        self.answers, self.calls = list(answers), 0
        self.model_name = "fake"

    async def complete_json(self, system: str, user: str) -> Any:
        self.calls += 1
        a = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(a, Exception):
            raise a
        return a


class Prompts:
    def get(self, name: str) -> str:
        return "sistema"


def run(model: Model, options: dict[str, Any]):
    return asyncio.run(DecisionBriefUseCase(model, Prompts()).execute(options))  # type: ignore[arg-type]


def ok(**kw: Any) -> dict[str, Any]:
    base = {"titular": "Depende de qué priorices.", "resumen": "Hay dos opciones sin superar.",
            "opcion_id": None, "compromisos": ["Más verde gana en minutos perdidos."],
            "que_falta": [], "que_hacer": "Elige un criterio y vuelve a simular."}
    return {**base, **kw}


def test_frente_y_en_que_gana_cada_uno(options):
    f = build_facts(options)
    assert [o["id"] for o in f["opciones_en_el_frente"]] == ["a", "b"]
    by = {o["id"]: o["gana_en"] for o in f["opciones_en_el_frente"]}
    assert build_facts({**options, "candidates": [*options["candidates"]]})  # sin efectos laterales
    assert by["a"] == ["minutos perdidos en fila"] and by["b"] == ["viajes sin completar"]
    assert {d["id"] for d in f["dominadas"]} == {"base", "c"}
    assert f["hay_un_solo_ganador"] is False and f["orden_por_pesos"] is None


def test_sin_pesos_no_hay_ganador_unico(options):
    r = run(Model(ok(opcion_id="a")), options)  # el modelo elige ganadora sin pesos: se rechaza
    assert r.source == "plantilla" and r.opcion_id is None


def test_con_pesos_el_orden_es_supuesto(options):
    options.update(weights={"mobility": 1.0}, ranking=["a", "b", "c", "base"])
    f = build_facts(options)
    assert f["orden_por_pesos"]["estatus"] == "supuesto" and f["hay_un_solo_ganador"] is True
    assert run(Model(ok(opcion_id="a")), options).source == "modelo"


def test_con_pesos_la_ganadora_la_fija_el_codigo(options):
    options.update(weights={"mobility": 1.0}, ranking=["a", "b", "c", "base"])
    assert build_facts(options)["_ids"]["ganadora"] == "a"
    r = run(Model(ok(opcion_id="b")), options)  # b está en el frente pero no es la primera del orden
    assert r.source == "plantilla" and r.opcion_id == "a"


def test_conteos_son_cifras_permitidas(options):
    r = run(Model(ok(resumen="Se compararon 4 opciones y 2 quedan sin superar.")), options)
    assert r.source == "modelo"


def test_cada_eje_trae_unidad_y_estatus(options):
    options["baseline"]["criteria"]["mobility"].update(unit="veh·min", status="estimado")
    u = build_facts(options)["unidad_y_estatus_por_eje"]
    assert u["minutos perdidos en fila"] == {"unidad": "minutos de vehículos en fila", "estatus": "estimado"}
    assert u["viajes sin completar"]["unidad"] == "viajes"


def test_la_supera_apunta_al_dominador(options):
    f = build_facts(options)
    assert next(d for d in f["dominadas"] if d["id"] == "c")["la_supera"] == [
        "Más verde a Andrés Bello", "Ampliar una pista"]


def test_modelo_alaba_una_dominada_se_rechaza_y_cae_a_plantilla(options):
    bad = ok(titular="Opción mala es la mejor.", opcion_id="c")
    m = Model(bad)
    r = run(m, options)
    assert r.source == "plantilla" and m.calls == 2 and r.opcion_id is None


def test_cifra_ajena_se_rechaza(options):
    r = run(Model(ok(resumen="Se pierden 777 minutos.")), options)
    assert r.source == "plantilla"


def test_lenguaje_de_aprobacion_se_rechaza(options):
    assert run(Model(ok(que_hacer="La medida está aprobada.")), options).source == "plantilla"


def test_modelo_valido_se_usa_y_las_advertencias_las_pone_el_codigo(options):
    options["truncated"] = True
    r = run(Model(ok()), options)
    assert r.source == "modelo"
    assert any("tiempo" in w for w in r.advertencias) and any("simulación" in w for w in r.advertencias)


def test_modelo_caido_da_plantilla(options):
    r = run(Model(RuntimeError("sin red")), options)
    assert r.source == "plantilla" and r.facts["opciones_en_el_frente"]


def test_viajes_distintos_se_rechazan(options):
    options = copy.deepcopy(options)
    options["candidates"][0] = _cand("a", "Más verde", 300.0, 10.0, trips=401.0)
    with pytest.raises(DomainValidationError):
        run(Model(ok()), options)


def test_entrada_vacia_se_rechaza():
    with pytest.raises(DomainValidationError):
        build_facts({})


def test_ruta_http(options, monkeypatch):
    from fastapi.testclient import TestClient

    from digital_twin.interfaces.http import routes_documents
    from digital_twin.interfaces.http.app import create_app

    monkeypatch.setattr(routes_documents, "get_text_model", lambda: Model(RuntimeError("x")))
    c = TestClient(create_app())
    r = c.post("/api/ai/decision-brief", json={"options": options})
    assert r.status_code == 200 and r.json()["source"] == "plantilla" and r.json()["opcion_id"] is None
    assert c.post("/api/ai/decision-brief", json={"options": {}}).status_code == 422


def test_con_evaluacion_real_de_costanera(monkeypatch):
    """Los hechos salen bien de la respuesta real de /options/evaluate, con y sin pesos."""
    from fastapi.testclient import TestClient
    from options_support import CASE_ID, build_use_case

    from digital_twin.interfaces.http import dependencies, routes_documents
    from digital_twin.interfaces.http.app import create_app

    monkeypatch.setattr(routes_documents, "get_text_model", lambda: Model(RuntimeError("x")))
    monkeypatch.setattr(dependencies, "get_evaluate_options_use_case", lambda: build_use_case())
    c = TestClient(create_app())
    for weights in (None, {"mobility": 1.0}):
        body = {"case_id": CASE_ID, "max_candidates": 4, **({"weights": weights} if weights else {})}
        ev = c.post("/options/evaluate", json=body)
        assert ev.status_code == 200, ev.text
        r = c.post("/api/ai/decision-brief", json={"options": ev.json()})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["hechos"]["opciones_en_el_frente"] and j["titular"]
        by = {c["id"]: c["label"] for c in ev.json()["candidates"]}
        for d in j["hechos"]["dominadas"]:  # quien supera es otra opción real, nunca ella misma
            assert d["nombre"] not in d["la_supera"] and set(d["la_supera"]) <= {*by.values(), "Plan base sin intervención"}
        assert (j["opcion_id"] is None) == (not j["hechos"]["hay_un_solo_ganador"])


def test_ganadora_declarada_por_texto_sin_ganador_se_rechaza(options):
    r = run(Model(ok(resumen="Más verde a Andrés Bello es la mejor opción.")), options)
    assert r.source == "plantilla"


def test_dominada_como_mejor_en_el_resumen_se_rechaza(options):
    options.update(weights={"mobility": 1.0}, ranking=["a", "b", "c", "base"])
    bad = ok(opcion_id="a", resumen="Con los pesos, la mejor opción es Opción mala.")
    assert run(Model(bad), options).source == "plantilla"


def test_nombre_de_dominada_dentro_del_de_la_ganadora_no_da_falso_positivo(options):
    options["candidates"][2]["label"] = "Más verde"  # dominada con nombre contenido en el de la ganadora
    options.update(weights={"mobility": 1.0}, ranking=["a", "b", "c", "base"])
    good = ok(opcion_id="a", titular="Con los pesos, la mejor es Más verde a Andrés Bello.")
    assert run(Model(good), options).source == "modelo"


def test_pesos_en_cero_no_inventan_ranking(options):
    options.update(weights={"mobility": 0}, ranking=["base", "a", "b", "c"])
    f = build_facts(options)
    assert f["orden_por_pesos"] is None and f["hay_un_solo_ganador"] is False


def test_ranking_parcial_no_rompe(options):
    options.update(weights={"mobility": 1.0}, ranking=["c"])
    r = run(Model(RuntimeError("x")), options)
    assert r.source == "plantilla" and r.opcion_id is None


@pytest.mark.parametrize("campo,valor", [
    ("dominated", {"a": ["zzz"]}), ("dominated", [1]), ("discarded", 3), ("axes_used", [[1]]),
    ("front", [["x"]]), ("candidates", 5), ("notes", 7),
])
def test_entradas_malformadas_dan_422_no_500(options, campo, valor):
    options[campo] = valor
    try:
        build_facts(options)
    except DomainValidationError:
        pass  # esperado; lo que no puede pasar es otra excepción


def test_sin_frente_no_se_inventa(options):
    options["front"] = []
    with pytest.raises(DomainValidationError):
        build_facts(options)


def test_etiqueta_con_aprobacion_o_gigante_se_sanea(options):
    options["candidates"][0]["label"] = "Aprobada por UOCT"
    options["candidates"][1]["label"] = "x" * 5000
    f = build_facts(options)
    names = [o["nombre"] for o in f["opciones_en_el_frente"]]
    assert names == ["a", "x" * 120]


def test_entrada_gigante_se_rechaza(options):
    options["notes"] = ["x" * 400_000]
    with pytest.raises(DomainValidationError):
        build_facts(options)


@pytest.mark.parametrize("frase", ["Es una aprobación del plan.", "La UOCT autoriza esto.", "Tiene luz verde."])
def test_sinonimos_de_aprobacion_se_rechazan(options, frase):
    assert run(Model(ok(que_hacer=frase)), options).source == "plantilla"
