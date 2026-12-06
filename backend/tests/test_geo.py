"""Cobertura y geocodificación: sin red (httpx mockeado)."""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from digital_twin.application.geo import SearchPlaceUseCase, buffered_bbox, in_chile
from digital_twin.domain.errors import ExternalIntegrationError, RateLimitedError
from digital_twin.infrastructure.geocoding.nominatim_adapter import USER_AGENT, NominatimGeocoder
from digital_twin.interfaces.http import dependencies as deps
from digital_twin.interfaces.http import routes_geo
from digital_twin.interfaces.http.app import create_app

ITEM = {
    "lat": "-33.4154", "lon": "-70.6062", "display_name": "Costanera Center, Providencia, Chile",
    "boundingbox": ["-33.42", "-33.41", "-70.61", "-70.60"],
    "address": {"town": "Providencia", "state": "Región Metropolitana de Santiago"},
}
FAR = {"lat": "40.4", "lon": "-3.7", "display_name": "Madrid", "address": {}}


def _geocoder(handler, clock=None) -> tuple[NominatimGeocoder, list[httpx.Request]]:
    seen: list[httpx.Request] = []

    def h(req: httpx.Request) -> httpx.Response:
        seen.append(req)
        return handler(req)

    kw = {"clock": clock} if clock else {}
    return NominatimGeocoder(client=httpx.Client(transport=httpx.MockTransport(h)), **kw), seen


def test_buffer_and_chile_box() -> None:
    w, s, e, n = buffered_bbox([(-70.6, -33.4), (-70.59, -33.41)])
    assert w < -70.6 and e > -70.59 and s < -33.41 and n > -33.4
    assert 0.0025 < (n - (-33.4)) < 0.0030  # ~300 m
    assert in_chile(-33.4, -70.6) and not in_chile(40.4, -3.7)


def test_adapter_params_cache_and_filter() -> None:
    g, seen = _geocoder(lambda r: httpx.Response(200, json=[ITEM, FAR]))
    places = SearchPlaceUseCase(g).execute("Costanera Center")
    assert [p.comuna for p in places] == ["Providencia"]  # Madrid descartado
    assert places[0].bbox == (-70.61, -33.42, -70.60, -33.41)
    req = seen[0]
    assert req.headers["user-agent"] == USER_AGENT
    q = dict(req.url.params)
    assert q["countrycodes"] == "cl" and q["limit"] == "5" and q["format"] == "jsonv2"
    assert q["accept-language"] == "es"
    SearchPlaceUseCase(g).execute("costanera  center")  # caché (normaliza espacios y mayúsculas)
    assert len(seen) == 1


def test_rate_limit_and_errors() -> None:
    t = [100.0]
    g, seen = _geocoder(lambda r: httpx.Response(200, json=[]), clock=lambda: t[0])
    g.search("uno")
    with pytest.raises(RateLimitedError):
        g.search("dos")
    t[0] += 1.1
    g.search("dos")
    assert len(seen) == 2
    bad, _ = _geocoder(lambda r: httpx.Response(500))
    with pytest.raises(ExternalIntegrationError):
        bad.search("x")
    lim, _ = _geocoder(lambda r: httpx.Response(429))
    with pytest.raises(RateLimitedError):
        lim.search("x")


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(routes_geo, "get_geocoder", lambda: _geocoder(lambda r: httpx.Response(200, json=[ITEM, FAR]))[0])
    return TestClient(create_app())


def test_http_coverage(client: TestClient) -> None:
    fc = client.get("/api/coverage").json()
    assert fc["type"] == "FeatureCollection" and len(fc["features"]) >= 3
    f = next(x for x in fc["features"] if x["properties"]["base_case_id"] == "costanera_nueva_tajamar")
    assert f["properties"]["nivel"] == "red_simulable" and f["properties"]["project_id"] == "demo:costanera_nueva_tajamar"
    ring = f["geometry"]["coordinates"][0]
    assert ring[0] == ring[-1] and -70.607 > ring[0][0]  # buffer más allá del nodo más al oeste


def test_http_geocode(client: TestClient) -> None:
    r = client.get("/api/geocode", params={"q": "Costanera Center"})
    assert r.status_code == 200
    res = r.json()["results"]
    assert len(res) == 1 and res[0]["region"].startswith("Región") and res[0]["lat"] == pytest.approx(-33.4154)
    assert client.get("/api/geocode", params={"q": "ab"}).status_code == 422


def test_http_geocode_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(routes_geo, "get_geocoder", lambda: _geocoder(lambda r: httpx.Response(503))[0])
    assert TestClient(create_app()).get("/api/geocode", params={"q": "abc"}).status_code == 502
    monkeypatch.setattr(routes_geo, "get_geocoder", lambda: _geocoder(lambda r: httpx.Response(429))[0])
    r = TestClient(create_app()).get("/api/geocode", params={"q": "abc"})
    assert r.status_code == 429 and "Retry-After" in r.headers
