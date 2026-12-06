"""Tests unitarios con mocks para rotación de espejos Overpass y respaldo geográfico (sin red)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.infrastructure.areas.overpass_area_source import OverpassAreaSource
from digital_twin.infrastructure.areas.overpass_client import (
    OVERPASS_MIRRORS,
    OverpassClient,
)
from digital_twin.infrastructure.areas.supplemental_geo import (
    ArcGisSupplementalGeoSource,
    SupplementalGeoSource,
    deduplicate_elements,
    enrich_sparse_elements,
)
from digital_twin.infrastructure.persistence.json_case_repository import parse_case

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "overpass_small.json").read_text())
LAT, LON = -20.2133, -70.1522


def _way(
    wid: int,
    coords: list[tuple[float, float]],
    *,
    hw: str = "secondary",
    name: str = "Av. Prueba",
    nodes: list[int] | None = None,
) -> dict[str, Any]:
    return {
        "type": "way",
        "id": wid,
        "nodes": nodes or [wid * 100 + i for i in range(len(coords))],
        "geometry": [{"lon": x, "lat": y} for x, y in coords],
        "tags": {"highway": hw, "name": name},
    }


def test_overpass_mirrors_include_expected_endpoints() -> None:
    joined = " ".join(OVERPASS_MIRRORS)
    assert "overpass-api.de" in joined
    assert "overpass.kumi.systems" in joined
    assert "maps.mail.ru/osm/tools/overpass" in joined


def test_overpass_client_failover_and_health_cooldown() -> None:
    calls: list[str] = []
    now = [100.0]

    def handler(req: httpx.Request) -> httpx.Response:
        url = str(req.url)
        calls.append(url)
        if "mirror-a" in url:
            raise httpx.ConnectTimeout("timeout", request=req)
        if "mirror-b" in url:
            return httpx.Response(429, text="rate limited")
        if "mirror-c" in url:
            return httpx.Response(200, json={"remark": "runtime error: timed out", "elements": []})
        return httpx.Response(200, json={"elements": [{"type": "node", "id": 1, "lat": LAT, "lon": LON}]})

    client = OverpassClient(
        url=[
            "https://mirror-a.test/api",
            "https://mirror-b.test/api",
            "https://mirror-c.test/api",
            "https://mirror-d.test/api",
        ],
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        cooldown_s=30.0,
        clock=lambda: now[0],
    )

    els = client.query("[out:json];node(1);out;")
    assert len(els) == 1
    assert client.last_mirror_used == "https://mirror-d.test/api"
    assert len(calls) == 4

    # Subsequent call during cooldown skips mirror-a/b/c and goes straight to healthy mirror-d
    calls.clear()
    els2 = client.query("[out:json];node(1);out;")
    assert len(els2) == 1
    assert calls == ["https://mirror-d.test/api"]

    # After cooldown expires, mirrors become eligible again
    now[0] += 120.0
    calls.clear()
    client.query("[out:json];node(1);out;")
    assert "https://mirror-a.test/api" in calls


def test_overpass_client_raises_when_all_mirrors_fail() -> None:
    def handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="unavailable")

    client = OverpassClient(
        url=["https://m1.test/api", "https://m2.test/api"],
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    with pytest.raises(ExternalIntegrationError):
        client.query("[out:json];out;")


def test_deduplicate_elements_by_centroid_radius() -> None:
    primary = [
        _way(1, [(LON - 0.001, LAT), (LON + 0.001, LAT)]),  # midpoint ~(LON, LAT)
    ]
    supp = [
        # ~2m offset from primary midpoint -> deduplicated
        _way(2, [(LON - 0.001, LAT + 0.00002), (LON + 0.001, LAT + 0.00002)]),
        # ~110m north -> kept
        _way(3, [(LON - 0.001, LAT + 0.001), (LON + 0.001, LAT + 0.001)]),
    ]
    kept, skipped = deduplicate_elements(primary, supp, radius_m=6.0)
    assert skipped == 1
    assert [w["id"] for w in kept] == [3]


def test_arcgis_supplemental_source_parses_provenance_and_fails_gracefully() -> None:
    def ok_handler(req: httpx.Request) -> httpx.Response:
        assert "geometryType=esriGeometryEnvelope" in str(req.url)
        return httpx.Response(
            200,
            json={
                "type": "FeatureCollection",
                "features": [
                    {
                        "id": 10,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[LON - 0.002, LAT], [LON, LAT], [LON + 0.002, LAT]],
                        },
                        "properties": {"clase": "primaria", "nombre": "Av. Arturo Prat"},
                    },
                    {
                        "id": 11,
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[LON, LAT - 0.002], [LON, LAT], [LON, LAT + 0.002]],
                        },
                        "properties": {"nombre": "Pasaje Sin Clase"},
                    },
                ],
            },
        )

    src = ArcGisSupplementalGeoSource(
        "https://ide.example.cl/arcgis/rest/services/Vial/MapServer/0",
        client=httpx.Client(transport=httpx.MockTransport(ok_handler)),
        timeout_s=4.0,
    )
    assert isinstance(src, SupplementalGeoSource)
    els = src.fetch_elements(LAT, LON, 500)
    assert len(els) == 2
    assert els[0]["tags"]["highway"] == "primary"
    assert els[0]["tags"]["provenance"] == "publicado"
    assert els[1]["tags"]["highway"] == "unclassified"
    assert els[1]["tags"]["provenance"] == "supuesto"
    # Shared intersection coordinate (LON, LAT) gets identical deterministic node ID
    assert els[0]["nodes"][1] == els[1]["nodes"][1]

    # Timeout / error returns [] without raising
    def timeout_handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("timed out", request=req)

    failing = ArcGisSupplementalGeoSource(
        "https://ide.example.cl/slow/query",
        client=httpx.Client(transport=httpx.MockTransport(timeout_handler)),
    )
    assert failing.fetch_elements(LAT, LON, 500) == []


def test_enrich_sparse_skips_dense_and_isolates_failing_sources() -> None:
    dense = [_way(i, [(LON, LAT + i * 0.0002), (LON + 0.001, LAT + i * 0.0002)]) for i in range(1, 9)]

    class BoomSource:
        source_id = "boom"
        provenance = "publicado"

        def fetch_elements(self, lat: float, lon: float, radius_m: float, *, summary: bool = False) -> list[dict[str, Any]]:
            raise RuntimeError("boom")

    res_dense = enrich_sparse_elements(dense, lat=LAT, lon=LON, radius_m=500, sources=[BoomSource()])
    assert res_dense.added_count == 0
    assert res_dense.sources_used == []

    # Sparse (< 8) isolates BoomSource and merges GoodSource
    class GoodSource:
        source_id = "good_cl"
        provenance = "publicado"

        def fetch_elements(self, lat: float, lon: float, radius_m: float, *, summary: bool = False) -> list[dict[str, Any]]:
            return [_way(99, [(LON - 0.001, LAT + 0.002), (LON + 0.001, LAT + 0.002)])]

    res_sparse = enrich_sparse_elements(
        dense[:2],
        lat=LAT,
        lon=LON,
        radius_m=500,
        sources=[BoomSource(), GoodSource()],
    )
    assert res_sparse.added_count == 1
    assert res_sparse.sources_used == ["good_cl"]
    assert res_sparse.provenance_counts["publicado"] >= 1


def test_overpass_area_source_enriches_sparse_and_falls_back_when_overpass_fails() -> None:
    class FixtureGeoSource:
        source_id = "chile_open_data"
        provenance = "publicado"

        def fetch_elements(self, lat: float, lon: float, radius_m: float, *, summary: bool = False) -> list[dict[str, Any]]:
            return [dict(e) for e in FIXTURE["elements"]]

    # 1) Overpass returns sparse (only 1 way), supplemental enriches into valid simulable network
    sparse_overpass = OverpassClient(
        url="https://overpass.test/api",
        client=httpx.Client(
            transport=httpx.MockTransport(
                lambda _req: httpx.Response(200, json={"elements": [FIXTURE["elements"][0]]})
            )
        ),
    )
    src = OverpassAreaSource(sparse_overpass, supplemental=[FixtureGeoSource()])
    built = src.build(area_id="zsparse", lat=LAT, lon=LON, radius_m=500, name="Zona Escasa")
    case = parse_case(built.case_raw)
    assert len(case.network.links) >= 6
    assert built.extra["supplemental_sources"] == ["chile_open_data"]
    assert built.extra["deduplicated_count"] >= 1
    assert built.extra["provenance_counts"]["publicado"] > 0

    # 2) Overpass fails completely (504), supplemental rescues build
    down_overpass = OverpassClient(
        url="https://overpass.test/api",
        client=httpx.Client(transport=httpx.MockTransport(lambda _req: httpx.Response(504))),
    )
    src_down = OverpassAreaSource(down_overpass, supplemental=[FixtureGeoSource()])
    built_down = src_down.build(area_id="zdown", lat=LAT, lon=LON, radius_m=500, name="Respaldo")
    assert len(parse_case(built_down.case_raw).network.links) >= 6
    assert built_down.extra["supplemental_sources"] == ["chile_open_data"]
