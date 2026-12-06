"""Paso 6: candidatos para accesos sin semáforo (más capacidad de servicio), sin inventar costo."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest

from digital_twin.application.assumptions import SAT_FLOW_PER_LANE
from digital_twin.application.option_candidates import build_pool, merge, service_moves, _signature
from digital_twin.application.option_criteria import capex_criterion
from digital_twin.application.use_cases import CompareScenariosUseCase, apply_proposal_patch
from digital_twin.domain.interventions import CATALOG, InterventionType
from digital_twin.domain.models import CaseStudy
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator

CASES = Path(__file__).resolve().parents[2] / "cases"


@pytest.fixture(scope="module")
def hospital() -> CaseStudy:
    return JsonCaseRepository(CASES).get_case("costanera_holanda_hospital")


@pytest.fixture(scope="module")
def sin_semaforos(hospital: CaseStudy) -> CaseStudy:
    return replace(hospital, base_plans=())


def test_un_acceso_sin_semaforo_obtiene_candidatos_de_servicio(sin_semaforos: CaseStudy) -> None:
    moves = service_moves(sin_semaforos)
    assert moves and all(m.id.startswith("service:") for m in moves)
    links = {lk.id: lk for lk in sin_semaforos.network.links}
    for m in moves:
        (ov,) = m.patch.lane_overrides
        lk = links[ov.link_id]
        assert lk.is_external_entry and ov.lanes == lk.lanes  # no cambia pistas
        assert lk.saturation_flow_vph < ov.saturation_flow_vph <= SAT_FLOW_PER_LANE[1] * lk.lanes  # respeta el límite del catálogo


def test_un_acceso_controlado_por_semaforo_no_recibe_candidatos_de_servicio(hospital: CaseStudy) -> None:
    controlled = {p.intersection_id for p in hospital.base_plans if p.phases}
    assert all(next(lk for lk in hospital.network.links if lk.id == m.patch.lane_overrides[0].link_id).to_node not in controlled
               for m in service_moves(hospital))


def test_firmas_distinguen_magnitudes_y_no_se_deduplican(sin_semaforos: CaseStudy) -> None:
    pool = build_pool(sin_semaforos, seed=1)
    ids = [c.id for c in pool if c.id.startswith("service:")]
    assert len(ids) == len(set(ids)) >= 2
    a, b = [c for c in pool if c.id.startswith("service:")][:2]
    assert _signature(a.patch) != _signature(b.patch)


def test_el_pool_de_un_caso_sin_semaforos_tiene_palancas_utiles(sin_semaforos: CaseStudy) -> None:
    kinds = {iv.type for c in build_pool(sin_semaforos, seed=1) for iv in c.interventions}
    assert InterventionType.ACCESS_SERVICE_CAPACITY in kinds and InterventionType.SIGNAL_TIMING not in kinds


def test_el_candidato_se_aplica_conserva_viajes_y_no_empeora_la_demora(sin_semaforos: CaseStudy) -> None:
    cand = service_moves(sin_semaforos)[-1]
    net, _ = apply_proposal_patch(sin_semaforos.network, sin_semaforos.base_plans, cand.patch)
    ov = cand.patch.lane_overrides[0]
    assert next(lk for lk in net.links if lk.id == ov.link_id).saturation_flow_vph == ov.saturation_flow_vph

    class Repo:
        def get_case(self, case_id: str) -> CaseStudy:
            return sin_semaforos

        def list_case_ids(self) -> list[str]:
            return [sin_semaforos.id]

    for comp in CompareScenariosUseCase(case_repo=Repo(), simulator=DiscreteQueueTrafficSimulator()).execute(
        case_id=sin_semaforos.id, proposal=cand.patch,
    ):
        comp.validate_invariants()
        assert comp.base.requested_trips == comp.proposal.requested_trips
        assert comp.proposal.total_delay_veh_min <= comp.base.total_delay_veh_min + 1e-6


def test_el_costo_no_tiene_comparables_y_sale_sin_valor_no_en_cero(sin_semaforos: CaseStudy) -> None:
    class Uf:
        def uf_clp(self, date: str):  # type: ignore[no-untyped-def]
            return None

    cand = service_moves(sin_semaforos)[0]
    assert CATALOG[InterventionType.ACCESS_SERVICE_CAPACITY].requires_works
    crit = capex_criterion(cand.interventions, [], Uf(), "2026-01-01")  # type: ignore[arg-type]
    assert crit.value is None and crit.status.value == "supuesto"


def test_combinar_servicio_con_otra_pista_en_el_mismo_tramo_colisiona(sin_semaforos: CaseStudy) -> None:
    a = service_moves(sin_semaforos)[0]
    lane = next(c for c in build_pool(sin_semaforos, seed=1) if c.id.startswith("lane:") and
                c.patch.lane_overrides[0].link_id == a.patch.lane_overrides[0].link_id)
    assert merge(a, lane) is None
