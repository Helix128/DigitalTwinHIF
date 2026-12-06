"""Construye el índice OSM local desde un extracto .osm.pbf (p. ej. Geofabrik Chile).

Uso (una vez, o al actualizar el extracto):
    uv sync --extra osm
    uv run python -m digital_twin.infrastructure.areas.osm_index_builder \
        data/osm/chile-latest.osm.pbf data/osm/chile.sqlite

Guarda solo lo que pide el constructor de zonas: vías vehiculares con geometría, semáforos,
paraderos y equipamientos grandes. Escribe en un archivo temporal y lo renombra al final, así el
backend nunca lee un índice a medias.
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from digital_twin.infrastructure.areas.overpass_client import AMENITY_RE, ROAD_RE

ROAD = re.compile(ROAD_RE)
AMENITY = re.compile(AMENITY_RE)
SCHEMA = """
CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE ways(id INTEGER PRIMARY KEY, tags TEXT NOT NULL, nodes TEXT NOT NULL, geom TEXT NOT NULL);
CREATE VIRTUAL TABLE ways_rt USING rtree(id, minlat, maxlat, minlon, maxlon);
CREATE TABLE pois(rowid INTEGER PRIMARY KEY, osm_type TEXT, osm_id INTEGER, kind TEXT,
                  tags TEXT, lat REAL, lon REAL);
CREATE VIRTUAL TABLE pois_rt USING rtree(id, minlat, maxlat, minlon, maxlon);
"""


def _is_amenity(t: dict[str, str]) -> bool:
    return bool(AMENITY.match(t.get("amenity", ""))) or t.get("shop") == "mall"


def build(pbf: Path, out: Path) -> dict[str, int]:
    import osmium  # dependencia opcional: uv sync --extra osm

    tmp = out.with_suffix(out.suffix + ".tmp")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;" + SCHEMA)
    fp = (
        osmium.FileProcessor(str(pbf))
        .with_locations()
        .with_filter(osmium.filter.KeyFilter("highway", "amenity", "shop", "public_transport"))
    )
    stamp = fp.header.get("osmosis_replication_timestamp") or ""
    n = {"ways": 0, "signal": 0, "stop": 0, "amenity": 0, "skipped": 0}
    bounds = [90.0, -90.0, 180.0, -180.0]
    ways, pois = [], []

    def flush() -> None:
        db.executemany("INSERT INTO ways VALUES (?,?,?,?)", [w[:4] for w in ways])
        db.executemany("INSERT INTO ways_rt VALUES (?,?,?,?,?)", [(w[0], *w[4]) for w in ways])
        for p in pois:
            cur = db.execute("INSERT INTO pois(osm_type, osm_id, kind, tags, lat, lon) VALUES (?,?,?,?,?,?)", p)
            db.execute("INSERT INTO pois_rt VALUES (?,?,?,?,?)", (cur.lastrowid, p[4], p[4], p[5], p[5]))
        ways.clear()
        pois.clear()

    t0 = time.time()
    for obj in fp:
        t = {tag.k: tag.v for tag in obj.tags}
        if obj.is_node():
            if not obj.location.valid():
                continue
            lat, lon = obj.location.lat, obj.location.lon
            if t.get("highway") == "traffic_signals":
                kind = "signal"
            elif t.get("highway") == "bus_stop" or t.get("public_transport") == "platform":
                kind = "stop"
            elif _is_amenity(t):
                kind = "amenity"
            else:
                continue
            pois.append(("node", obj.id, kind, json.dumps(t, ensure_ascii=False), lat, lon))
            n[kind] += 1
        elif obj.is_way():
            road = bool(ROAD.match(t.get("highway", ""))) and t.get("area") != "yes"
            amen = _is_amenity(t)
            if not (road or amen):
                continue
            try:
                pts = [(nd.lat, nd.lon) for nd in obj.nodes]
                refs = [nd.ref for nd in obj.nodes]
            except osmium.InvalidLocationError:
                n["skipped"] += 1
                continue
            if len(pts) < 2:
                continue
            lats, lons = [p[0] for p in pts], [p[1] for p in pts]
            bb = (min(lats), max(lats), min(lons), max(lons))
            if road:
                geom = json.dumps([[round(a, 7), round(b, 7)] for a, b in pts])
                ways.append((obj.id, json.dumps(t, ensure_ascii=False), json.dumps(refs), geom, bb))
                n["ways"] += 1
                bounds = [min(bounds[0], bb[0]), max(bounds[1], bb[1]),
                          min(bounds[2], bb[2]), max(bounds[3], bb[3])]
            if amen:
                c = ((bb[0] + bb[1]) / 2, (bb[2] + bb[3]) / 2)  # como `out center` de Overpass
                pois.append(("way", obj.id, "amenity", json.dumps(t, ensure_ascii=False), *c))
                n["amenity"] += 1
        if len(ways) + len(pois) >= 20_000:
            flush()
    flush()
    meta = {
        "source": pbf.name,
        "data_timestamp": stamp,
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "minlat": bounds[0], "maxlat": bounds[1], "minlon": bounds[2], "maxlon": bounds[3],
        "counts": json.dumps(n),
        "complete": "1",
    }
    db.executemany("INSERT INTO meta VALUES (?,?)", [(k, str(v)) for k, v in meta.items()])
    db.commit()
    db.close()
    os.replace(tmp, out)
    n["seconds"] = round(time.time() - t0)
    return n


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("uso: osm_index_builder <entrada.osm.pbf> <salida.sqlite>")
    print(build(Path(sys.argv[1]), Path(sys.argv[2])))
