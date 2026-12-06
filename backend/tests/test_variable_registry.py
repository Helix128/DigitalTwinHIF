"""Compuerta de admisión del registro de variables (docs/decisiones/variables-por-tipo.md, paso 2)."""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict
from pathlib import Path

import pytest

from digital_twin.application.assumptions import ParamSpec, apply_overrides, catalog
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import CaseStudy
from digital_twin.domain.variables import FAMILIES, REGISTRY, VariableSpec, for_family, spec_for_param, variable
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"
CASE_IDS = ("costanera_nueva_tajamar", "costanera_holanda_hospital", "el_cortijo_patagonica")
LEVEL_A = [v for v in REGISTRY if v.level == "A"]


@pytest.fixture(scope="module")
def cases() -> dict[str, CaseStudy]:
    repo = JsonCaseRepository(CASES_DIR)
    return {cid: repo.get_case(cid) for cid in CASE_IDS}


def _run_sha(case: CaseStudy) -> str:
    demand = case.demand_profiles[0]
    res = DiscreteQueueTrafficSimulator().run(
        scenario_label="gate", network=case.network, signal_plans=case.base_plans, demand=demand, record_timeline=False,
    )
    return hashlib.sha256(json.dumps(asdict(res), sort_keys=True, default=str).encode()).hexdigest()


def test_ids_unicos_y_familias_validas() -> None:
    assert len({v.id for v in REGISTRY}) == len(REGISTRY)
    assert all(set(v.families) <= set(FAMILIES) for v in REGISTRY)


def test_nivel_a_exige_patron_y_nivel_b_no_enlaza() -> None:
    with pytest.raises(ValueError):
        VariableSpec(id="x", label="x", mechanism="M1", role="palanca", families=("acceso",), unit="s", level="A")
    with pytest.raises(ValueError):
        VariableSpec(id="x", label="x", mechanism="M1", role="palanca", families=("acceso",), unit="s", level="B",
                     param_pattern="a")
    assert not variable("env.noise").activable  # type: ignore[union-attr]


def test_todo_parametro_del_catalogo_esta_registrado_una_sola_vez(cases: dict[str, CaseStudy]) -> None:
    """Nada llega al panel sin registrar, y ningún parámetro cae en dos variables."""
    for cid, case in cases.items():
        for spec in catalog(case):
            hits = [v.id for v in LEVEL_A if v.matches(spec.parametro)]
            assert len(hits) == 1, f"{cid}: {spec.parametro} casa con {hits}"
            assert spec_for_param(spec.parametro) is not None


def test_toda_variable_simulada_tiene_parametros_reales(cases: dict[str, CaseStudy]) -> None:
    for v in LEVEL_A:
        found = [s for c in cases.values() for s in catalog(c) if v.matches(s.parametro)]
        if v.needs_signals:
            found = [s for s in found if s.parametro.startswith("signal_plans.")]
        assert found, f"{v.id}: ningún caso emite parámetros que casen con {v.param_pattern}"


def _targets(spec: ParamSpec) -> list[float]:
    lo, hi, cur = spec.minimo, spec.maximo, spec.valor_actual
    far = hi if (hi - cur) >= (cur - lo) else lo
    out = [far, cur + (far - cur) / 2, cur + (far - cur) / 4]
    if spec.entero:
        out = [float(round(x)) for x in out]
    return [x for x in out if x != cur]


@pytest.mark.parametrize("var", LEVEL_A, ids=lambda v: v.id)
def test_sensibilidad_mover_la_variable_cambia_el_resultado(var: VariableSpec, cases: dict[str, CaseStudy]) -> None:
    """Criterio de admisión: si mover el valor no cambia nada medible, no entra al panel."""
    changed = False
    for case in cases.values():
        base_sha = None
        for spec in [s for s in catalog(case) if var.matches(s.parametro)]:
            for target in _targets(spec):
                try:
                    moved = apply_overrides(case, [(spec.parametro, target)])
                except DomainValidationError:
                    continue
                base_sha = base_sha or _run_sha(case)
                if _run_sha(moved) != base_sha:
                    changed = True
                    break
            if changed:
                break
        if changed:
            break
    assert changed, f"{var.id}: moverla no cambia el resultado simulado en ningún caso; no se admite"


def test_para_familia_filtra_y_marca_no_activables() -> None:
    acceso = for_family("acceso")
    assert any(v.id == "link.service_rate" for v in acceso)
    assert any(not v.activable for v in acceso)  # p. ej. cartel: visible como «no simulado»
    assert all("cruce" in v.families for v in for_family("cruce"))
    assert "signal.cycle" not in {v.id for v in for_family("acceso")}


def test_etiqueta_propia_por_familia() -> None:
    v = variable("link.service_rate")
    assert v is not None
    assert "barrera" in v.label_for("acceso") and v.label_for("cruce") != v.label_for("acceso")


def test_proposable_solo_las_palancas_que_el_proposal_patch_expresa() -> None:
    """ProposalPatch solo sabe cambiar verdes, desfases, pistas/capacidad y escalonar salidas: nada más es proposable."""
    assert {v.id for v in REGISTRY if v.proposable} == {
        "signal.green", "signal.offset", "link.lanes", "link.service_rate", "demand.stagger"}
    assert all(v.role == "palanca" and v.level == "A" for v in REGISTRY if v.proposable)
