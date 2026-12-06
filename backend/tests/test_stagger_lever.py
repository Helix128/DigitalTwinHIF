"""Paso 4 (M7) como palanca: escalonar salidas mueve personas de hora; segundo invariante y costo de desplazamiento."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest

from digital_twin.application.option_candidates import build_pool, merge, stagger_moves
from digital_twin.application.use_cases import CompareScenariosUseCase, proposal_demand
from digital_twin.domain.demand_ops import stagger_demand, verify_only_departures_moved
from digital_twin.domain.errors import DomainValidationError, InvariantViolationError
from digital_twin.domain.interventions import CATALOG, InterventionType
from digital_twin.domain.models import CaseStudy, ProposalPatch
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.persistence.json_project_repository import _patch_from_dict
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator

CASES = Path(__file__).resolve().parents[2] / "cases"


@pytest.fixture(scope="module")
def case() -> CaseStudy:
    return JsonCaseRepository(CASES).get_case("costanera_holanda_hospital")


def _origin(case: CaseStudy) -> str:
    return sorted({t.origin_link_id for t in case.demand_profiles[0].trips})[0]


def _patch(case: CaseStudy, minutes: float) -> ProposalPatch:
    return replace(case.default_proposal, id="stg", signal_overrides=(), lane_overrides=(), offset_overrides={},
                   stagger_overrides={_origin(case): minutes})


def test_la_intervencion_es_simulable_y_sin_obra() -> None:
    spec = CATALOG[InterventionType.STAGGERED_HOURS]
    assert spec.simulable and not spec.requires_works


def test_escalonar_mueve_solo_horas_y_cuesta_desplazamiento(case: CaseStudy) -> None:
    d = case.demand_profiles[0]
    moved, veh_min, person_h = stagger_demand(d, {_origin(case): 60})
    assert moved.trip_set_fingerprint() == d.trip_set_fingerprint()
    assert len(moved.trips) == len(d.trips)
    assert veh_min > 0 and person_h > 0
    verify_only_departures_moved(d, moved, frozenset({_origin(case)}))
    with pytest.raises(InvariantViolationError):
        verify_only_departures_moved(d, moved, frozenset({"otro_acceso"}))


def test_sin_escalonar_rige_la_huella_estricta(case: CaseStudy) -> None:
    assert proposal_demand(case.demand_profiles[0], case.default_proposal) is None


def test_comparacion_escalonada_marca_origen_y_suma_desplazamiento(case: CaseStudy) -> None:
    uc = CompareScenariosUseCase(JsonCaseRepository(CASES), DiscreteQueueTrafficSimulator())
    (c,) = uc.execute(case_id=case.id, proposal=_patch(case, 45), demand_id=case.demand_profiles[0].id,
                      record_timeline=False)
    assert c.staggered_origins == (_origin(case),)
    assert c.displacement_veh_min > 0
    assert c.base_trip_set and c.base_trip_set == c.proposal_trip_set
    assert c.base.demand_fingerprint != c.proposal.demand_fingerprint  # la hora cambió; los viajes no
    assert c.delta_delay_veh_min == round(
        c.proposal.total_delay_veh_min + c.displacement_veh_min - c.base.total_delay_veh_min, 2)


def test_el_segundo_invariante_rechaza_viajes_distintos(case: CaseStudy) -> None:
    uc = CompareScenariosUseCase(JsonCaseRepository(CASES), DiscreteQueueTrafficSimulator())
    (c,) = uc.execute(case_id=case.id, proposal=_patch(case, 45), demand_id=case.demand_profiles[0].id,
                      record_timeline=False)
    with pytest.raises(InvariantViolationError):
        replace(c, proposal_trip_set="otro").validate_invariants()


def test_acceso_inexistente_o_minutos_fuera_de_rango_se_rechazan(case: CaseStudy) -> None:
    from digital_twin.application.use_cases import apply_proposal_patch

    bad = replace(case.default_proposal, stagger_overrides={"no_existe": 30})
    with pytest.raises(DomainValidationError):
        apply_proposal_patch(case.network, case.base_plans, bad)
    with pytest.raises(DomainValidationError):
        apply_proposal_patch(case.network, case.base_plans, _patch(case, 9999))


def test_candidatos_de_escalonar_entran_al_pool_y_no_chocan(case: CaseStudy) -> None:
    moves = stagger_moves(case)
    assert moves and all(m.patch.stagger_overrides for m in moves)
    assert any(c.patch.stagger_overrides for c in build_pool(case, seed=1))
    same = [m for m in moves if _origin(case) in m.patch.stagger_overrides][:2]
    if len(same) == 2:
        assert merge(same[0], same[1]) is None


def test_el_patch_persiste_stagger() -> None:
    p = _patch_from_dict({"id": "x", "name": "x", "stagger_overrides": {"a": 30}})
    assert p.stagger_overrides == {"a": 30.0}


def test_movilidad_del_optimizador_incluye_el_desplazamiento(case: CaseStudy) -> None:
    from digital_twin.application.option_criteria import mobility_criterion

    uc = CompareScenariosUseCase(JsonCaseRepository(CASES), DiscreteQueueTrafficSimulator())
    (c,) = uc.execute(case_id=case.id, proposal=_patch(case, 45), demand_id=case.demand_profiles[0].id,
                      record_timeline=False)
    crit = mobility_criterion(c.proposal, c)
    assert crit.value == round(c.proposal.total_delay_veh_min + c.displacement_veh_min, 2)
    assert crit.detail["displacement_veh_min"] == c.displacement_veh_min > 0


def test_ningun_candidato_es_vacio_y_la_ventana_no_apila_viajes_al_final() -> None:
    repo = JsonCaseRepository(CASES)
    for cid in repo.list_case_ids():
        cs = repo.get_case(cid)
        for m in stagger_moves(cs):
            assert any(proposal_demand(d, m.patch) is not None for d in cs.demand_profiles), m.id
            for d in cs.demand_profiles:
                r = proposal_demand(d, m.patch)
                if r is not None:
                    assert sum(1 for t in r.demand.trips if t.depart_s == d.horizon_s - 1) <= 1


def test_los_candidatos_existentes_conservan_su_orden(case: CaseStudy) -> None:
    ids = [c.id for c in build_pool(case, seed=1)]
    first_stagger = next(k for k, i in enumerate(ids) if i.startswith("stagger:"))
    assert not any(not i.startswith("stagger:") for i in ids[first_stagger:])
