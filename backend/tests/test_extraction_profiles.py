"""Perfiles de extracción por tipo de proyecto: clasificación, instrucciones y flujo con puertos falsos."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from digital_twin.application.documents import DraftProjectFromDocumentsUseCase, ReadDocumentUseCase
from digital_twin.application.extraction_profiles import (
    ORIGEN_HEURISTICA,
    ORIGEN_IA,
    ORIGEN_USUARIO,
    PROFILES,
    ExtractionPlan,
    build_instructions,
    classify_heuristic,
    clean_ai_classification,
    get_profile,
    profile_from_type,
)
from digital_twin.application.intent import CATALOG
from digital_twin.domain.errors import ExternalIntegrationError
from test_documents import FakeOcr, _fetch


def test_heuristic_covers_families() -> None:
    cases = {
        "Ampliación Aeropuerto Arturo Merino Benítez, terminal de pasajeros y vuelos": "aeropuerto",
        "Hospital Metropolitano: urgencia y ambulancias": "salud",
        "Ampliación del puerto de San Antonio, muelle y contenedores": "puerto",
        "Extensión Línea de Metro con nuevas estaciones": "ferroviario",
        "EISTU Mall y edificio de oficinas con estacionamientos": "inmobiliario_comercial",
        "Concesión autopista, peaje y enlace": "autopista",
        "Corredor de buses con paraderos Red Movilidad": "transporte_publico",
        "Semáforo en intersección con ciclovía": "vial_urbano",
    }
    for text, expected in cases.items():
        assert classify_heuristic(text).id == expected, text
    assert classify_heuristic("texto sin relacion alguna").id == "generico"


def test_every_catalog_type_with_profile_exists_and_profiles_are_complete() -> None:
    ids = {c[0] for c in CATALOG}
    for p in PROFILES:
        assert set(p.catalog_ids) <= ids, p.id
        assert p.punta and p.horizonte and p.demanda
    assert profile_from_type("aeropuerto").id == "aeropuerto"
    assert profile_from_type("hospital").id == "salud"
    assert profile_from_type("Terminal portuario").id == "puerto"
    assert profile_from_type("") is None


def test_ai_classification_is_validated() -> None:
    assert clean_ai_classification({"perfil": "inventado"}) is None
    assert clean_ai_classification("x") is None
    prof, tipo, focos = clean_ai_classification(
        {"perfil": "aeropuerto", "tipo": " Aeropuerto  internacional ", "focos": ["curb de embarque", "", 3, "curb de embarque"] + [f"f{i}" for i in range(9)]}
    )
    assert prof.id == "aeropuerto" and tipo == "Aeropuerto internacional"
    assert focos[0] == "curb de embarque" and len(focos) == 5


def test_instructions_built_by_system_include_profile_and_never_calculate() -> None:
    plan = ExtractionPlan(get_profile("aeropuerto"), "Aeropuerto", ORIGEN_IA, ("curb de embarque",))
    text = build_instructions(plan)
    assert "picos por bloques de vuelos" in text and "curb de embarque" in text
    assert "No calcules" in text and "supuesto" in text
    assert "nota extra" in build_instructions(plan, "nota extra")
    assert any(r.startswith("Punta:") for r in plan.reglas)


class RecordingText:
    model_name = "text-fake"

    def __init__(self, classify: dict[str, Any] | Exception, draft: dict[str, Any]) -> None:
        self.classify, self.draft, self.users = classify, draft, []

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        self.users.append(user)
        if "Clasificas" in system:
            if isinstance(self.classify, Exception):
                raise self.classify
            return self.classify
        return self.draft


def _run(tmp_path: Path, text: RecordingText, pages: list[str], tipo: str = ""):
    store, doc = _fetch(tmp_path)
    uc = DraftProjectFromDocumentsUseCase(ReadDocumentUseCase(store, FakeOcr(pages)), text)
    return asyncio.run(uc.execute_detailed([doc.id], tipo=tipo)), text


def test_flow_ai_classifies_and_instructions_reach_extractor(tmp_path: Path) -> None:
    text = RecordingText({"perfil": "aeropuerto", "tipo": "Aeropuerto", "focos": ["curb de embarque"]}, {})
    (draft, _, plan), text = _run(tmp_path, text, ["Plan de ampliación."])
    assert plan.origen == ORIGEN_IA and plan.profile.id == "aeropuerto" and plan.tipo_label == "Aeropuerto"
    assert "picos por bloques de vuelos" in text.users[-1] and "curb de embarque" in text.users[-1]
    assert draft.nombre is None


def test_flow_without_ai_falls_back_to_heuristic(tmp_path: Path) -> None:
    text = RecordingText(ExternalIntegrationError("sin clave"), {})
    (_, _, plan), _ = _run(tmp_path, text, ["Hospital con urgencia y ambulancias."])
    assert plan.origen == ORIGEN_HEURISTICA and plan.profile.id == "salud"


def test_flow_user_type_wins_over_ai(tmp_path: Path) -> None:
    text = RecordingText({"perfil": "salud", "tipo": "Hospital", "focos": ["x"]}, {})
    (_, _, plan), _ = _run(tmp_path, text, ["Texto."], tipo="puerto")
    assert plan.origen == ORIGEN_USUARIO and plan.profile.id == "puerto" and plan.focos_ia == ("x",)


def test_execute_keeps_two_tuple_contract(tmp_path: Path) -> None:
    store, doc = _fetch(tmp_path)
    uc = DraftProjectFromDocumentsUseCase(ReadDocumentUseCase(store, FakeOcr(["x"])), RecordingText({}, {}))
    res = asyncio.run(uc.execute([doc.id]))
    assert len(res) == 2
