"""Dominio del optimizador multicriterio: percentiles, Pareto, UF, exposición, geometría."""

from __future__ import annotations

import pytest
from options_support import FIX

from digital_twin.application.option_criteria import NO_WORKS_NOTE, capex_criterion, unit_costs_uf
from digital_twin.domain.criteria import dominates, pareto_partition, percentile, quartile_range
from digital_twin.domain.exposure import exposed_population
from digital_twin.domain.geometry import point_polygon_distance_m, point_segment_distance_m
from digital_twin.domain.interventions import CATALOG, Intervention, InterventionType
from digital_twin.domain.references import CensusBlock, UfValue
from digital_twin.infrastructure.references.json_references import (
    JsonTenderComparables,
    JsonUfSeries,
)


def test_percentile_linear_interpolation() -> None:
    xs = [1.0, 2.0, 3.0, 4.0]
    assert percentile(xs, 0) == 1.0
    assert percentile(xs, 50) == 2.5
    assert percentile(xs, 25) == pytest.approx(1.75)
    assert percentile([7.0], 75) == 7.0
    r = quartile_range([10, 20, 30])
    assert (r.low, r.mid, r.high) == (15.0, 20.0, 25.0)
    with pytest.raises(ValueError):
        percentile([], 50)


def test_pareto_dominance_is_deterministic_and_strict() -> None:
    assert dominates([1, 1], [2, 1])
    assert not dominates([1, 1], [1, 1])  # idénticos no se dominan
    assert not dominates([1, 3], [2, 1])
    front, dom = pareto_partition({"a": [1, 3], "b": [2, 1], "c": [2, 3], "d": [2, 3]})
    assert front == ["a", "b"]
    assert dom == {"c": ["a", "b"], "d": ["a", "b"]}
    assert pareto_partition({"a": [1, 3], "b": [2, 1], "c": [2, 3], "d": [2, 3]}) == (front, dom)


def test_catalog_marks_non_simulable_and_covers_all_types() -> None:
    assert set(CATALOG) == set(InterventionType)
    for spec in CATALOG.values():
        assert spec.cost_typology and spec.cost_unit
        assert bool(spec.patch_mapping) == spec.simulable
        assert spec.simulable or spec.not_simulable_reason
    assert not CATALOG[InterventionType.WORK_PHASING].simulable
    assert CATALOG[InterventionType.SIGNAL_TIMING].simulable


def test_geometry_distances() -> None:
    sq = [[(0.0, 0.0), (0.001, 0.0), (0.001, 0.001), (0.0, 0.001), (0.0, 0.0)]]
    assert point_polygon_distance_m(0.0005, 0.0005, sq) == 0.0
    d = point_polygon_distance_m(0.0005, 0.002, sq)  # ~0.001° al este del borde ≈ 111 m
    assert 105 < d < 118
    assert point_segment_distance_m(0.0, 0.0005, [0.0, -1.0], [0.0, 1.0]) == pytest.approx(55.7, abs=1)


def _block(bid: str, x0: float, personas: int, viviendas: int) -> CensusBlock:
    ring = ((x0, 0.0), (x0 + 0.0005, 0.0), (x0 + 0.0005, 0.0005), (x0, 0.0005), (x0, 0.0))
    return CensusBlock(bid, personas, viviendas, polygons=((ring,),))


def test_exposure_with_simple_polygons_buffer_and_no_double_count() -> None:
    blocks = [_block("cerca", 0.0001, 100, 40), _block("lejos", 0.01, 500, 200)]
    links = {"l1": [(0.0, -0.0003), (0.0, 0.0008)], "l2": [(0.0003, -0.0002), (0.0003, 0.0008)]}
    res = exposed_population(links, blocks, buffer_m=100)
    assert res.block_ids == ("cerca",)
    assert (res.personas, res.viviendas) == (100, 40)  # única aunque ambos tramos la tocan
    assert res.by_link == {"l1": 100, "l2": 100}
    assert exposed_population(links, blocks, buffer_m=0).block_ids == ("cerca",)  # l2 la cruza
    far = {"l3": [(0.005, 0.0), (0.005, 0.001)]}
    assert exposed_population(far, blocks, buffer_m=100).personas == 0
    assert exposed_population(far, blocks, buffer_m=100000).personas == 600


def test_uf_normalization_and_n_rules() -> None:
    uf = JsonUfSeries(FIX / "uf_series.json")
    assert uf.uf_clp("2025-02-15").clp == 40000.0  # valor vigente anterior
    assert uf.uf_clp("2024-01-01") is None  # no inventa
    comps = JsonTenderComparables(FIX / "tender_comparables.json").list_comparables()
    vals, used, excluded = unit_costs_uf("semaforizacion", "interseccion", comps, uf)
    # fict-1: 20e6/40000/2 = 250 ; fict-2: 600/4 = 150 ; fict-3: 30e6/40500/1 = 740.74
    assert sorted(round(v, 2) for v in vals) == [150.0, 250.0, 740.74]
    assert excluded == {"sin cantidad": 1}
    ref = "2026-01-15"
    # Reprogramar no requiere obra: ≈ 0, supuesto, con nota (aunque existan comparables)
    ivs = (Intervention(InterventionType.SIGNAL_TIMING, "t", quantity=2),)
    c = capex_criterion(ivs, comps, uf, ref)
    assert c.value == 0.0 and c.status.value == "supuesto" and c.range is not None
    assert c.range.low == c.range.mid == c.range.high == 0.0
    assert "Reprogramar no requiere obra; sin licitaciones comparables" in c.notes
    assert c.detail["no_works_assumed"] is True
    # Con obra y comparables: estimado desde licitaciones (semaforizacion tipifica la unidad, test directo)
    mixed = capex_criterion(
        (Intervention(InterventionType.SIGNAL_TIMING, "t"),
         Intervention(InterventionType.ADD_LANE, "l", quantity=1.0)), comps, uf, ref)
    assert mixed.status.value == "estimado" and mixed.value is not None and mixed.value > 0
    assert NO_WORKS_NOTE in mixed.notes
    # N<3 → rango ampliado con aviso
    lane = capex_criterion((Intervention(InterventionType.ADD_LANE, "l", quantity=1.0),), comps, uf, ref)
    assert lane.detail["n"] == 1 and any("Solo 1 comparable" in n for n in lane.notes)
    assert lane.range.low < lane.range.mid < lane.range.high
    # N=0 → supuesto, sin valor
    none = capex_criterion((Intervention(InterventionType.BUS_LANE, "b"),), comps, uf, ref)
    assert none.value is None and none.status.value == "supuesto" and none.detail["n"] == 0


def test_uf_stub_can_replace_series() -> None:
    class Stub:
        def uf_clp(self, d: str) -> UfValue | None:
            return UfValue(d, 1000.0, "https://example.test")

    comps = JsonTenderComparables(FIX / "tender_comparables.json").list_comparables()
    vals, _, _ = unit_costs_uf("semaforizacion", "interseccion", comps, Stub())
    assert round(max(vals), 2) == 30000000 / 1000.0
