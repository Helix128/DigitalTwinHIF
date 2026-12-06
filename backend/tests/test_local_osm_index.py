"""Índice OSM local: misma red que Overpass, cobertura y caída a Overpass."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from digital_twin.infrastructure.areas.local_osm_index import LocalOsmIndex
from digital_twin.infrastructure.areas.osm_index_builder import SCHEMA, _is_amenity
from digital_twin.infrastructure.areas.overpass_area_source import OverpassAreaSource
from test_areas import FIXTURE, LAT, LON, _client


def _index_from_fixture(path: Path, complete: bool = True) -> LocalOsmIndex:
    db = sqlite3.connect(path)
    db.executescript(SCHEMA)
    for e in FIXTURE["elements"]:
        t = e.get("tags", {})
        if e["type"] == "way" and "geometry" in e:
            pts = [[p["lat"], p["lon"]] for p in e["geometry"]]
            la, lo = [p[0] for p in pts], [p[1] for p in pts]
            db.execute("INSERT INTO ways VALUES (?,?,?,?)", (e["id"], json.dumps(t), json.dumps(e["nodes"]), json.dumps(pts)))
            db.execute("INSERT INTO ways_rt VALUES (?,?,?,?,?)", (e["id"], min(la), max(la), min(lo), max(lo)))
            continue
        c = e.get("center") or {"lat": e.get("lat"), "lon": e.get("lon")}
        if t.get("highway") == "traffic_signals":
            kind = "signal"
        elif t.get("highway") == "bus_stop" or t.get("public_transport") == "platform":
            kind = "stop"
        elif _is_amenity(t):
            kind = "amenity"
        else:
            continue
        cur = db.execute("INSERT INTO pois(osm_type, osm_id, kind, tags, lat, lon) VALUES (?,?,?,?,?,?)",
                         (e["type"], e["id"], kind, json.dumps(t), c["lat"], c["lon"]))
        db.execute("INSERT INTO pois_rt VALUES (?,?,?,?,?)", (cur.lastrowid, c["lat"], c["lat"], c["lon"], c["lon"]))
    meta = {"minlat": -56, "maxlat": -17, "minlon": -110, "maxlon": -66,
            "data_timestamp": "2026-12-05T21:00:00Z", "complete": "1" if complete else "0"}
    db.executemany("INSERT INTO meta VALUES (?,?)", [(k, str(v)) for k, v in meta.items()])
    db.commit()
    db.close()
    return LocalOsmIndex(path)


def test_local_index_matches_overpass(tmp_path: Path) -> None:
    calls: list = []
    local = _index_from_fixture(tmp_path / "i.sqlite")
    a = OverpassAreaSource(_client(calls), local=local).build(area_id="z1", lat=LAT, lon=LON, radius_m=500, name=None)
    assert calls == []  # no tocó Overpass
    b = OverpassAreaSource(_client()).build(area_id="z1", lat=LAT, lon=LON, radius_m=500, name=None)
    assert a.stats["links"] == b.stats["links"] and a.stats["intersections"] == b.stats["intersections"]
    assert a.radius_m == b.radius_m
    src = json.dumps(a.case_raw)
    assert "2026-12-05" in src  # fecha del extracto, no la de hoy


def test_summary_local(tmp_path: Path) -> None:
    local = _index_from_fixture(tmp_path / "i.sqlite")
    s1 = OverpassAreaSource(_client(), local=local).summarize(LAT, LON, 500)
    s2 = OverpassAreaSource(_client()).summarize(LAT, LON, 500)
    assert s1["semaforos"] == s2["semaforos"] and s1["vias"] > 0


def test_falls_back_to_overpass(tmp_path: Path) -> None:
    calls: list = []
    incomplete = _index_from_fixture(tmp_path / "i.sqlite", complete=False)
    OverpassAreaSource(_client(calls), local=incomplete).build(area_id="z2", lat=LAT, lon=LON, radius_m=500, name=None)
    assert len(calls) == 1
    missing = LocalOsmIndex(tmp_path / "no.sqlite")
    assert not missing.available() and not missing.covers(LAT, LON)
    complete = _index_from_fixture(tmp_path / "j.sqlite")
    assert not complete.covers(40.4, -3.7)  # fuera de la cobertura del extracto
