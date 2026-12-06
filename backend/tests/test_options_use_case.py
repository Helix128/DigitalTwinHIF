"""EvaluateOptionsUseCase con fakes de referencias (sin red ni LLM)."""

from __future__ import annotations

from dataclasses import replace

import pytest
from options_support import CASE_ID, build_use_case

from digital_twin.application.options import OptionsRequest
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.interventions import CATALOG, InterventionType
from digital_twin.infrastructure.simulation.discrete_queue_engine import (
    DiscreteQueueTrafficSimulator,
)


def run(uc=None, **kw):  # type: ignore[no-untyped-def]
    return (uc or build_use_case()).execute(OptionsRequest(case_id=CASE_ID, **kw))


def test_front_dominated_partition_is_complete_and_consistent() -> None:
    r = run(max_candidates=8)
    ids = {"base"} | {e.id for e in r.evaluated}
    assert set(r.front) | set(r.dominated) == ids and not (set(r.front) & set(r.dominated))
    for dominated, doms in r.dominated.items():
        assert doms and all(d in ids for d in doms)
    assert {"mobility", "mobility_pending", "hospital_access", "exposed_population"} <= set(r.axes_used)


def test_capex_without_comparables_retiming_is_assumed_zero_works_stay_out() -> None:
    class Empty:
        def list_comparables(self):  # type: ignore[no-untyped-def]
            return ()

    r = run(build_use_case(comparables=Empty()), max_candidates=40)
    retime, works = [], []
    for e in r.evaluated:
        cap = e.criteria["capex"]
        no_works = all(not CATALOG[InterventionType(i["type"])].requires_works
                       for i in e.interventions)
        (retime if no_works else works).append((e, cap))
    assert retime and works, "el pool debe tener reprogramaciones y obras"
    for e, cap in retime:  # supuesto 0, nunca inventa otra cifra
        assert cap.value == 0.0 and cap.status.value == "supuesto" and e.axes["capex"] == 0.0
        assert "Reprogramar no requiere obra; sin licitaciones comparables" in cap.notes
    for e, cap in works:  # obra sin comparables: nunca 0
        assert cap.value is None and cap.status.value == "supuesto" and e.axes["capex"] is None
    assert "capex" in r.axes_used and "capex" not in r.axes_dropped
    # Obra sin CAPEX es incomparable por CAPEX: ni domina ni es dominada por candidatos con CAPEX
    unknown = {e.id for e, _ in works}
    for k, doms in r.dominated.items():
        if k in unknown:
            assert set(doms) <= unknown
        else:
            assert not (set(doms) & unknown)
    assert any("sin licitaciones comparables y con obra" in n for n in r.notes)


def test_same_demand_and_trip_invariant_for_every_candidate() -> None:
    r = run(max_candidates=6)
    for e in (r.baseline, *r.evaluated):
        m = e.criteria["mobility"].detail
        assert m["completed_trips"] + m["pending_trips"] == m["requested_trips"]
        assert e.criteria["mobility"].status.value == "estimado"
    for e in r.evaluated:
        assert e.comparison is not None
        assert e.comparison.proposal.demand_fingerprint == r.demand_fingerprint
        assert e.comparison.base.demand_fingerprint == r.demand_fingerprint
        assert "queue_transfer" in e.criteria["mobility"].detail


def test_deterministic_with_seed_and_seed_changes_pool() -> None:
    a, b = run(max_candidates=5, seed=7), run(max_candidates=5, seed=7)
    assert [e.id for e in a.evaluated] == [e.id for e in b.evaluated]
    assert a.front == b.front and a.dominated == b.dominated
    c = run(max_candidates=5, seed=8)
    assert [e.id for e in a.evaluated] != [e.id for e in c.evaluated]


def test_criteria_statuses_and_hospital_context() -> None:
    r = run(max_candidates=3)
    crit = r.baseline.criteria
    assert crit["hospital_access"].status.value == "estimado"
    ctx = crit["hospital_access"].detail["context_observado"]
    assert ctx and ctx[0]["status"] == "observado" and ctx[0]["url"].startswith("https://")
    ex = crit["exposed_population"]
    assert ex.detail["buffer_m"] == 100.0 and ex.detail["buffer_status"] == "supuesto"
    assert ex.detail["conteos_status"] == "publicado" and ex.status.value == "estimado"
    # social: horas-persona × VST ficticio (3000 CLP/h)
    st = crit["social_time_cost"]
    assert st.value == pytest.approx(round(st.detail["person_delay_hours"] * 3000))
    reg = crit["social_regulatory_risk"]
    assert reg.value is None and reg.status.value == "publicado"  # sin índice escalar


def test_buffer_is_editable() -> None:
    small = run(max_candidates=1, buffer_m=0).baseline.criteria["exposed_population"].value
    big = run(max_candidates=1, buffer_m=400).baseline.criteria["exposed_population"].value
    assert big >= small


def test_regulatory_lists_counts_ordered_by_typology_then_distance() -> None:
    r = run(max_candidates=3)
    opt = next(e for e in r.evaluated if e.origin == "optimizer" or "timing" in e.id)
    cases = opt.criteria["social_regulatory_risk"].detail["cases"]
    order = [c["id"] for c in cases]
    assert order == ["fict-lejos", "fict-sin-coord", "fict-cerca"]  # tipología (semaforizacion) primero
    counts = opt.criteria["social_regulatory_risk"].detail["counts_by_kind"]
    assert counts["reclamacion"] == {"events": 2, "declared_count": 4}
    assert counts["participacion_ciudadana"]["events"] == 1
    assert all(e["url"] for c in cases for e in c["events"])


def test_weights_only_reorder_and_are_labeled_assumption() -> None:
    base = run(max_candidates=6)
    w = run(max_candidates=6, weights={"hospital_access": 1.0})
    assert w.weights_status == "supuesto" and w.ranking is not None
    assert w.front and set(w.front) == set(base.front)  # no oculta ni agrega
    assert w.dominated == base.dominated
    ids = [e.id for e in w.evaluated]
    assert set(w.ranking) == set(ids) | {"base"}
    hosp = {e.id: e.axes["hospital_access"] for e in (w.baseline, *w.evaluated)}
    assert hosp[w.ranking[0]] == min(hosp.values())
    with pytest.raises(DomainValidationError):
        run(weights={"inventado": 1.0})
    with pytest.raises(DomainValidationError):
        run(weights={"capex": -1})


def test_non_simulable_are_complements_without_road_metrics() -> None:
    r = run(max_candidates=2)
    types = {c.type for c in r.complements}
    assert types == {s.type.value for s in CATALOG.values() if not s.simulable}
    for c in r.complements:
        assert c.road_metrics is None
        assert c.capex_per_unit.key == "capex" and c.reason
        assert c.social_regulatory_risk.value is None
    assert all(e.interventions == () or all(i["simulable"] for i in e.interventions)
               for e in (r.baseline, *r.evaluated))


def test_candidate_cap_and_timeout_budget() -> None:
    r = run(max_candidates=3, use_optimizer=False)
    assert len(r.evaluated) + len(r.discarded) <= 3
    assert any("max_candidates" in n for n in r.notes)
    t = run(max_candidates=10, timeout_s=1e-9)
    assert t.truncated and any("Presupuesto de tiempo" in n for n in t.notes)
    with pytest.raises(DomainValidationError):
        run(max_candidates=0)


def test_invariant_violation_discards_candidate_with_reason() -> None:
    class Broken(DiscreteQueueTrafficSimulator):
        calls = 0

        def run(self, **kw):  # type: ignore[no-untyped-def]
            res = super().run(**kw)
            Broken.calls += 1
            if Broken.calls > 1 and "lane:" in kw["scenario_label"]:
                return replace(res, completed_trips=res.completed_trips + 1)
            return res

    r = run(build_use_case(simulator=Broken(), optimizer=None), max_candidates=12)
    assert r.discarded and all("Desbalance de viajes" in d.reason for d in r.discarded)
    assert all("lane:" in d.id for d in r.discarded)
    assert not any("lane:" in e.id and e.id in {d.id for d in r.discarded} for e in r.evaluated)


def test_optional_prioritizer_only_reorders() -> None:
    class Prio:
        def prioritize(self, cands):  # type: ignore[no-untyped-def]
            self.seen = [c for c, _ in cands]
            return ["lane:lk_ab_holanda_in:+1", "id-inventado"]

    p = Prio()
    r = run(build_use_case(prioritizer=p, optimizer=None), max_candidates=3)
    assert r.prioritizer_used and "lane:lk_ab_holanda_in:+1" in [e.id for e in r.evaluated]
    # mismo universo de candidatos; no cambia criterios (los calcula el simulador)
    plain = run(build_use_case(optimizer=None), max_candidates=40)
    pri = run(build_use_case(prioritizer=Prio(), optimizer=None), max_candidates=40)
    assert {e.id for e in plain.evaluated} == {e.id for e in pri.evaluated}
    a = {e.id: e.axes for e in plain.evaluated}
    assert all(a[e.id] == e.axes for e in pri.evaluated)


def test_case_without_sensitive_sites_marks_hospital_access_unavailable() -> None:
    uc = build_use_case(optimizer=None)
    r = uc.execute(OptionsRequest(case_id="costanera_nueva_tajamar", max_candidates=2))
    h = r.baseline.criteria["hospital_access"]
    assert h.value is None and h.status.value == "supuesto"
    assert "hospital_access" in r.axes_dropped
