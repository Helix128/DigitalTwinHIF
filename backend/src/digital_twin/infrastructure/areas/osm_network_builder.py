"""Genera una red simulable borrador (JSON de caso) a partir de elementos OSM/Overpass.

Todo lo derivado (carriles por defecto, capacidades, semáforos de plantilla, demanda) es
`supuesto`; solo la geometría y etiquetas viales provienen de OpenStreetMap.
"""

from __future__ import annotations

import heapq
import math
import re
import zlib
from collections import defaultdict
from dataclasses import dataclass
from typing import Any

from digital_twin.domain.area import AREA_ATTRIBUTION
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.geometry import haversine_m

RANK = {"trunk": 5, "primary": 4, "secondary": 3, "tertiary": 2, "residential": 1, "unclassified": 1}
DEFAULT_LANES = {"trunk": 3, "primary": 2, "secondary": 2, "tertiary": 1, "residential": 1, "unclassified": 1}
DEFAULT_SPEED = {"trunk": 60, "primary": 50, "secondary": 50, "tertiary": 40, "residential": 30, "unclassified": 40}
MAX_LINKS = 40
MIN_LINKS = 6
MIN_USEFUL_INTERSECTIONS = 3
RANK_BONUS_M = 150.0
SAT_PER_LANE_VPH = 1600.0
CYCLE_GREEN_TOTAL_S = 80  # 2 fases x (verde + 3 s amarillo + 2 s todo rojo) = ciclo 90 s
INSUFFICIENT_MSG = "No encontré calles suficientes en esta zona; prueba con un radio mayor"
BIG_POI_KINDS = {
    "hospital": "hospital", "clinic": "hospital", "school": "colegio", "college": "colegio",
    "university": "universidad", "marketplace": "feria", "bus_station": "terminal",
    "mall": "mall",
}
ASSUMPTION_NOTE = (
    "Red borrador generada automáticamente desde OpenStreetMap: geometría y jerarquía vial "
    "reales; carriles por defecto, capacidades, semáforos de plantilla (ciclo 90 s) y demanda "
    "son supuestos, no observaciones."
)


def _tags(e: dict[str, Any]) -> dict[str, str]:
    return e.get("tags") or {}


def _int_prefix(v: str | None) -> int | None:
    m = re.match(r"\s*(\d+)", v or "")
    return int(m.group(1)) if m else None


def _speed(tags: dict[str, str], hw: str) -> float:
    ms = tags.get("maxspeed", "")
    n = _int_prefix(ms)
    if n:
        if "mph" in ms:
            n = round(n * 1.609)
        return float(max(10, min(n, 110)))
    return float(DEFAULT_SPEED[hw])


def _oneway(tags: dict[str, str]) -> int:
    """1 = solo adelante, -1 = solo atrás, 0 = doble sentido."""
    v = tags.get("oneway", "")
    if v in ("yes", "true", "1") or tags.get("junction") in ("roundabout", "circular"):
        return 1
    return -1 if v == "-1" else 0


def _lanes(tags: dict[str, str], hw: str, oneway: int) -> int:
    n = _int_prefix(tags.get("lanes"))
    if n and n > 0:
        return n if oneway else max(1, math.ceil(n / 2))
    return DEFAULT_LANES[hw]


def _bearing(a: tuple[float, float], b: tuple[float, float]) -> float:
    dx = (b[0] - a[0]) * math.cos(math.radians(a[1]))
    dy = b[1] - a[1]
    return math.degrees(math.atan2(dx, dy)) % 360


@dataclass
class _Edge:
    idx: int
    way: dict[str, Any]
    hw: str
    a: int
    b: int
    coords: list[tuple[float, float]]  # (lon, lat)
    length: float
    mid_dist: float = 0.0


def summarize_elements(elements: list[dict[str, Any]], lat: float, lon: float, radius_m: float) -> dict[str, Any]:
    """Resumen preliminar (conteos por jerarquía, semáforos, POIs grandes, densidad)."""
    jer: dict[str, int] = defaultdict(int)
    signals = 0
    pois: list[dict[str, Any]] = []
    for e in elements:
        t = _tags(e)
        if e["type"] == "way" and t.get("highway") in RANK:
            jer[t["highway"]] += 1
        elif e["type"] == "node" and t.get("highway") == "traffic_signals":
            signals += 1
        elif t.get("amenity") in BIG_POI_KINDS or t.get("shop") == "mall":
            c = e.get("center") or {"lat": e.get("lat"), "lon": e.get("lon")}
            if c.get("lat") is None:
                continue
            kind = "mall" if t.get("shop") == "mall" else BIG_POI_KINDS[t["amenity"]]
            pois.append({
                "kind": kind, "name": t.get("name", ""), "lat": c["lat"], "lon": c["lon"],
                "dist_m": round(haversine_m(lat, lon, c["lat"], c["lon"])),
            })
    pois.sort(key=lambda p: p["dist_m"])
    area_km2 = math.pi * (radius_m / 1000.0) ** 2
    n_ways = sum(jer.values())
    return {
        "jerarquia": dict(jer),
        "semaforos": signals,
        "pois_grandes": pois[:30],
        "densidad_vias_km_km2": round(n_ways * 0.12 / area_km2, 2),  # ~120 m medio por vía OSM
        "vias": n_ways,
        "radio_consultado_m": radius_m,
    }


def generate(
    elements: list[dict[str, Any]],
    *,
    area_id: str,
    name: str | None,
    lat: float,
    lon: float,
    radius_m: float,
    fetched_at: str,
) -> dict[str, Any]:
    """Devuelve {case_raw, layers, stats, useful_intersections, name}. Lanza si faltan calles."""
    ways = []
    signals: dict[int, dict[str, Any]] = {}
    stops: list[dict[str, Any]] = []
    pois: list[dict[str, Any]] = []
    for e in elements:
        t = _tags(e)
        if e["type"] == "way" and t.get("highway") in RANK and t.get("area") != "yes":
            g, nd = e.get("geometry"), e.get("nodes")
            if g and nd and len(g) == len(nd) >= 2:
                ways.append(e)
        elif e["type"] == "node" and t.get("highway") == "traffic_signals":
            signals[e["id"]] = e
        elif e["type"] == "node" and (t.get("highway") == "bus_stop" or t.get("public_transport") == "platform"):
            stops.append(e)
        elif t.get("amenity") in BIG_POI_KINDS or t.get("shop") == "mall":
            pois.append(e)

    xy: dict[int, tuple[float, float]] = {}
    degree: dict[int, int] = defaultdict(int)
    key: set[int] = set(signals)
    for w in ways:
        for nid, p in zip(w["nodes"], w["geometry"]):
            xy[nid] = (p["lon"], p["lat"])
        for a, b in zip(w["nodes"], w["nodes"][1:]):
            degree[a] += 1
            degree[b] += 1
        key.add(w["nodes"][0])
        key.add(w["nodes"][-1])
    key |= {n for n, d in degree.items() if d != 2}

    def d_center(p: tuple[float, float]) -> float:
        return haversine_m(lat, lon, p[1], p[0])

    edges: list[_Edge] = []
    for w in ways:
        nodes = w["nodes"]
        start = 0
        for i in range(1, len(nodes)):
            if nodes[i] in key or i == len(nodes) - 1:
                seg = nodes[start : i + 1]
                co = [xy[n] for n in seg]
                ln = sum(haversine_m(p[1], p[0], q[1], q[0]) for p, q in zip(co, co[1:]))
                if seg[0] != seg[-1] or len(seg) > 2:
                    e = _Edge(len(edges), w, _tags(w)["highway"], seg[0], seg[-1], co, max(ln, 2.0))
                    e.mid_dist = d_center(co[len(co) // 2])
                    edges.append(e)
                start = i
    adj: dict[int, list[_Edge]] = defaultdict(list)
    for e in edges:
        adj[e.a].append(e)
        if e.b != e.a:
            adj[e.b].append(e)

    def n_dirs(e: _Edge) -> int:
        return 1 if _oneway(_tags(e.way)) else 2

    # --- selección conectada por jerarquía y cercanía (tope MAX_LINKS) ---
    cands = [n for n in key if (degree[n] >= 3 or n in signals) and n in adj and d_center(xy[n]) <= radius_m]
    if not cands:
        cands = [n for n in key if n in adj and d_center(xy[n]) <= radius_m]
    if not cands:
        raise DomainValidationError(INSUFFICIENT_MSG)
    start_node = min(cands, key=lambda n: d_center(xy[n]) - (200.0 if n in signals else 0.0))
    chosen: dict[int, _Edge] = {}
    seen_nodes = {start_node}
    pq: list[tuple[float, int, _Edge]] = []

    def push(n: int) -> None:
        for e in adj[n]:
            if e.idx not in chosen and e.mid_dist <= radius_m:
                heapq.heappush(pq, (e.mid_dist - RANK_BONUS_M * RANK[e.hw], e.idx, e))

    push(start_node)
    total = 0
    while pq and total < MAX_LINKS:
        _, _, e = heapq.heappop(pq)
        if e.idx in chosen or total + n_dirs(e) > MAX_LINKS:
            continue
        chosen[e.idx] = e
        total += n_dirs(e)
        for n in (e.a, e.b):
            if n not in seen_nodes:
                seen_nodes.add(n)
                push(n)
    if total < MIN_LINKS:
        raise DomainValidationError(INSUFFICIENT_MSG)

    # --- enlaces dirigidos ---
    sel_deg: dict[int, int] = defaultdict(int)
    for e in chosen.values():
        sel_deg[e.a] += 1
        sel_deg[e.b] += 1
    max_rank = max(RANK[e.hw] for e in chosen.values())
    links: list[dict[str, Any]] = []
    link_meta: list[tuple[dict[str, Any], int, int, int, str]] = []  # (link, from, to, rank, wayname)
    for e in sorted(chosen.values(), key=lambda x: x.idx):
        t = _tags(e.way)
        ow = _oneway(t)
        lanes = _lanes(t, e.hw, ow)
        speed = _speed(t, e.hw)
        nm = t.get("name") or f"Vía sin nombre ({e.hw})"
        dirs = []
        if ow >= 0:
            dirs.append((e.a, e.b, e.coords))
        if ow <= 0:
            dirs.append((e.b, e.a, e.coords[::-1]))
        for fn, tn, co in dirs:
            link = {
                "id": f"lk_{len(links) + 1:03d}",
                "name": nm,
                "from_node": f"n_{fn}",
                "to_node": f"n_{tn}",
                "length_m": round(e.length, 1),
                "lanes": lanes,
                "storage_capacity_veh": max(2, round(e.length * lanes / 7)),
                "saturation_flow_vph": SAT_PER_LANE_VPH * lanes,
                "free_flow_speed_kmh": speed,
                "allowed_turns": ["straight", "left", "right"],
                "coordinates": [[round(x, 6), round(y, 6)] for x, y in co],
                "is_external_entry": False,
                "is_transversal": RANK[e.hw] < max_rank,
                "data_status": "supuesto",
            }
            links.append(link)
            link_meta.append((link, fn, tn, RANK[e.hw], nm))

    # --- intersecciones y nombres de nodo ---
    inc: dict[int, list[int]] = defaultdict(list)
    out: dict[int, list[int]] = defaultdict(list)
    for i, (_, fn, tn, _, _) in enumerate(link_meta):
        out[fn].append(i)
        inc[tn].append(i)
    used = set(inc) | set(out)
    # nodos de borde: callejón/corte de selección (entran/salen vehículos de la demanda)
    ext_nodes = {
        n for n in used
        if sel_deg[n] == 1
        or (len(adj[n]) > sel_deg[n] and sel_deg[n] <= 2 and n not in signals)
    }
    if not ext_nodes:  # red cerrada: los 4 nodos más lejanos del centro actúan de borde
        ext_nodes = set(sorted(used, key=lambda n: -d_center(xy[n]))[:4])
    inter_nodes = {
        n for n in used - ext_nodes if inc[n] and out[n] and (sel_deg[n] >= 3 or n in signals)
    }

    def node_name(n: int) -> str:
        if n in inter_nodes:
            return f"int_{n}"
        return f"ext_{n}" if n in ext_nodes else f"n_{n}"

    for link, fn, tn, _, _ in link_meta:
        link["from_node"], link["to_node"] = node_name(fn), node_name(tn)
        link["is_external_entry"] = link["from_node"].startswith("ext_")
    intersections = []
    for n in sorted(inter_nodes):
        names = []
        for i in inc[n] + out[n]:
            nm = link_meta[i][4]
            if not nm.startswith("Vía sin nombre") and nm not in names:
                names.append(nm)
        iname = " con ".join(names[:2]) if names else f"Intersección OSM {n}"
        intersections.append({
            "id": f"int_{n}",
            "name": iname,
            "location": [round(xy[n][0], 6), round(xy[n][1], 6)],
            "incoming_link_ids": [links[i]["id"] for i in inc[n]],
            "outgoing_link_ids": [links[i]["id"] for i in out[n]],
        })

    routes = _routes(links, link_meta, xy, lat, lon)
    if not routes:
        raise DomainValidationError(INSUFFICIENT_MSG)
    route_links = {lid for r in routes for lid in r}

    # --- planes semafóricos de plantilla (ciclo 90 s, 2 fases) en nodos con semáforo ---
    def _build_plan(n: int, *, fallback: bool = False) -> dict[str, Any] | None:
        ins = inc[n]
        if len(ins) < 2:
            return None

        def last_bearing(i: int) -> float:
            co = link_meta[i][0]["coordinates"]
            return _bearing(tuple(co[-2]), tuple(co[-1]))  # type: ignore[arg-type]

        ref_i = max(ins, key=lambda i: (link_meta[i][3], link_meta[i][0]["lanes"]))
        ref = last_bearing(ref_i) % 180
        ga, gb = [], []
        for i in ins:
            diff = abs((last_bearing(i) % 180) - ref)
            (ga if min(diff, 180 - diff) < 45 else gb).append(i)
        if not gb:  # un solo eje: repartir por turnos
            ga, gb = ins[::2], ins[1::2]
        la = sum(link_meta[i][0]["lanes"] for i in ga)
        lb = sum(link_meta[i][0]["lanes"] for i in gb)
        green_a = int(min(55, max(25, round(CYCLE_GREEN_TOTAL_S * la / (la + lb)))))
        green_b = CYCLE_GREEN_TOTAL_S - green_a
        iname = next(x["name"] for x in intersections if x["id"] == f"int_{n}")
        desc = (
            "Sin semáforo etiquetado en OSM: ciclo de plantilla de 90 s en 2 fases en la intersección principal (supuesto)."
            if fallback
            else "Ciclo de plantilla de 90 s repartido en 2 fases (supuesto: no hay programación real)."
        )
        return {
            "id": f"plan_int_{n}",
            "name": f"Plan de plantilla · {iname}",
            "intersection_id": f"int_{n}",
            "offset_s": 0,
            "description": desc,
            "data_status": "supuesto",
            "phases": [
                {"id": "ph_a", "name": "Verde eje principal", "green_s": green_a, "yellow_s": 3,
                 "all_red_s": 2, "served_link_ids": [links[i]["id"] for i in ga], "pedestrian_phase": False},
                {"id": "ph_b", "name": "Verde eje transversal", "green_s": green_b, "yellow_s": 3,
                 "all_red_s": 2, "served_link_ids": [links[i]["id"] for i in gb], "pedestrian_phase": False},
            ],
        }

    plans: list[dict[str, Any]] = []
    fallback_signal_gap: str | None = None
    for n in sorted(inter_nodes & set(signals)):
        plan = _build_plan(n)
        if plan is not None:
            plans.append(plan)

    if not plans:
        fallback_cands = [n for n in inter_nodes if len(inc[n]) >= 2]
        if fallback_cands:
            main_n = min(
                fallback_cands,
                key=lambda n: (
                    -sum(1 for i in inc[n] if links[i]["id"] in route_links),
                    -max(link_meta[i][3] for i in inc[n]),
                    -len(inc[n]),
                    d_center(xy[n]),
                    n,
                ),
            )
            plan = _build_plan(main_n, fallback=True)
            if plan is not None:
                plans.append(plan)
                iname = next(x["name"] for x in intersections if x["id"] == f"int_{main_n}")
                fallback_signal_gap = (
                    f"Sin semáforos etiquetados en OSM: se asumió plan semafórico de plantilla "
                    f"(ciclo 90 s) en la intersección principal '{iname}' (supuesto)."
                )

    # --- demanda de plantilla escalada por capacidad ---
    by_entry: dict[str, int] = defaultdict(int)
    for r in routes:
        by_entry[r[0]] += 1
    lmap = {l["id"]: l for l in links}
    demand = []
    for did, label, scale in (("dem_low", "Carga baja (supuesto 0.75x)", 0.75),
                              ("dem_mid", "Carga media (supuesto 1.0x)", 1.0),
                              ("dem_high", "Carga alta (supuesto 1.3x)", 1.3)):
        demand.append({
            "id": did, "label": label, "horizon_s": 1800,
            "seed": zlib.crc32(area_id.encode()) % 10**6,
            "scale_factor": scale, "data_status": "supuesto",
            "notes": "Demanda de plantilla proporcional a la capacidad de la vía de entrada "
                     "(supuesto, no es aforo observado).",
            "route_flows": [
                {"path_link_ids": list(r),
                 "vehicles_per_hour": round(min(700.0, 0.28 * lmap[r[0]]["saturation_flow_vph"] / by_entry[r[0]]), 1),
                 "mode": "auto", "occupancy": 1.3}
                for r in routes
            ],
        })

    # --- propuesta de ejemplo: +6 s al eje principal del semáforo más cercano al centro ---
    overrides = []
    if plans:
        def _plan_priority(p: dict[str, Any]) -> tuple[int, float]:
            inter = next(x for x in intersections if x["id"] == p["intersection_id"])
            served_active = any(
                lid in route_links for ph in p["phases"] for lid in ph["served_link_ids"]
            )
            return (0 if served_active else 1, haversine_m(lat, lon, inter["location"][1], inter["location"][0]))

        p0 = min(plans, key=_plan_priority)
        pa, pb = p0["phases"]
        if pb["green_s"] >= 21:
            overrides = [
                {"intersection_id": p0["intersection_id"], "phase_id": "ph_a", "green_s": pa["green_s"] + 6},
                {"intersection_id": p0["intersection_id"], "phase_id": "ph_b", "green_s": pb["green_s"] - 6},
            ]
        elif pa["green_s"] >= 21:
            overrides = [
                {"intersection_id": p0["intersection_id"], "phase_id": "ph_a", "green_s": pa["green_s"] - 6},
                {"intersection_id": p0["intersection_id"], "phase_id": "ph_b", "green_s": pb["green_s"] + 6},
            ]
        else:
            delta = min(6, max(1, pb["green_s"] - 5))
            overrides = [
                {"intersection_id": p0["intersection_id"], "phase_id": "ph_a", "green_s": pa["green_s"] + delta},
                {"intersection_id": p0["intersection_id"], "phase_id": "ph_b", "green_s": pb["green_s"] - delta},
            ]
    data_gaps = [
        "Sin aforos observados: la demanda es de plantilla (supuesto).",
        "Sin programación real de semáforos: ciclo de plantilla de 90 s (supuesto).",
        "Carriles y velocidades por defecto cuando OSM no los etiqueta (supuesto).",
    ]
    if fallback_signal_gap is not None:
        data_gaps.append(fallback_signal_gap)
    display_name = name or _auto_name(links, lat, lon)
    cid = f"area:{area_id}"
    case_raw = {
        "id": cid,
        "name": display_name,
        "scenario_role": "primary",
        "summary": f"Zona preparada bajo demanda desde OpenStreetMap. {ASSUMPTION_NOTE}",
        "croma_routes": [],
        "network": {
            "id": f"net_area_{area_id}", "name": display_name, "city": "Chile (zona preparada)",
            "center": [lon, lat], "links": links, "intersections": intersections,
        },
        "base_plans": plans,
        "default_proposal": {
            "id": "prop_area_ejemplo", "name": "Propuesta de ejemplo (supuesto)",
            "summary": "Mueve 6 s de verde al eje principal del semáforo más cercano al centro. "
                       "Es un borrador ilustrativo, no una medida aprobada.",
            "signal_overrides": overrides, "lane_overrides": [], "offset_overrides": {},
            "assumptions": [ASSUMPTION_NOTE], "data_gaps": [], "source_pages": [],
        },
        "demand_profiles": demand,
        "regulatory_history": [],
        "financial_defaults": {
            "currency": "MUSD", "capex_musd": 10.0, "annual_net_cashflow_musd": 1.5,
            "operating_years": 10, "discount_rate_annual": 0.09, "delay_months": 12,
            "monthly_holding_cost_musd": 0.05, "redesign_cost_musd": 1.0, "salvage_value_musd": 2.0,
            "is_cancelled": False, "data_status": "supuesto",
            "notes": "Parámetros ilustrativos de plantilla; no representan ningún proyecto real.",
        },
        "evidence": [{
            "id": f"ev_osm_{area_id}", "metric": "Red vial, semáforos y paraderos (OSM)",
            "value": f"{len(links)} tramos, {len(intersections)} intersecciones",
            "unit": "elementos", "period": fetched_at[:10], "geography": display_name,
            "source_name": AREA_ATTRIBUTION, "source_url": "https://www.openstreetmap.org/copyright",
            "status": "publicado", "via": "direct", "fetched_at": fetched_at,
            "notes": "Geometría real de OSM; todo lo derivado (capacidades, demanda, semáforos) es supuesto.",
        }],
        "data_gaps": data_gaps,
    }

    # --- capas GeoJSON ---
    in_net = {e.way["id"] for e in chosen.values()}
    via_feats = []
    for w in ways:
        co = [[round(p["lon"], 6), round(p["lat"], 6)] for p in w["geometry"]]
        if not any(d_center((c[0], c[1])) <= radius_m for c in co):
            continue
        t = _tags(w)
        via_feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": co},
                          "properties": {"name": t.get("name", ""), "highway": t["highway"],
                                         "in_network": w["id"] in in_net}})
    int_nums = {int(i["id"][4:]) for i in intersections}
    sem_feats = [
        _pt(s["lon"], s["lat"], {"in_network": nid in int_nums})
        for nid, s in signals.items() if d_center((s["lon"], s["lat"])) <= radius_m
    ]
    stop_feats = [
        _pt(s["lon"], s["lat"], {"name": _tags(s).get("name", "")})
        for s in stops if d_center((s["lon"], s["lat"])) <= radius_m
    ]
    poi_feats = []
    for p in pois:
        c = p.get("center") or {"lat": p.get("lat"), "lon": p.get("lon")}
        if c.get("lat") is None or d_center((c["lon"], c["lat"])) > radius_m:
            continue
        t = _tags(p)
        poi_feats.append(_pt(c["lon"], c["lat"], {
            "name": t.get("name", ""), "kind": "mall" if t.get("shop") == "mall" else BIG_POI_KINDS[t["amenity"]]}))
    layers = {
        k: {"type": "FeatureCollection", "attribution": AREA_ATTRIBUTION, "features": v}
        for k, v in (("vias", via_feats[:2500]), ("semaforos", sem_feats),
                     ("paraderos", stop_feats), ("equipamientos", poi_feats))
    }
    stats = {"links": len(links), "intersections": len(intersections), "signals": len(plans),
             "stops": len(stop_feats)}
    useful = sum(1 for n in inter_nodes if sel_deg[n] >= 3 or n in signals)
    return {"case_raw": case_raw, "layers": layers, "stats": stats,
            "useful_intersections": useful, "name": display_name}


def _pt(lon: float, lat: float, props: dict[str, Any]) -> dict[str, Any]:
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
            "properties": props}


def _auto_name(links: list[dict[str, Any]], lat: float, lon: float) -> str:
    counts: dict[str, int] = defaultdict(int)
    for l in links:
        if not l["name"].startswith("Vía sin nombre"):
            counts[l["name"]] += 1
    if counts:
        top = max(counts.items(), key=lambda kv: (kv[1], kv[0]))[0]
        return f"Zona {top}"
    return f"Zona {lat:.4f}, {lon:.4f}"


def _routes(links, link_meta, xy, lat, lon) -> list[tuple[str, ...]]:
    """Hasta 10 rutas entrada→salida (camino más corto por longitud, sin giros en U)."""
    by_from: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for l in links:
        by_from[l["from_node"]].append(l)
    rank = {l["id"]: m[3] for l, m in zip(links, link_meta)}
    entries = sorted((l for l in links if l["is_external_entry"]), key=lambda l: (-rank[l["id"]], l["id"]))
    routes: list[tuple[str, ...]] = []
    for ent in entries:
        dist = {ent["id"]: ent["length_m"]}
        prev: dict[str, str | None] = {ent["id"]: None}
        pq = [(ent["length_m"], ent["id"])]
        lm = {l["id"]: l for l in links}
        while pq:
            d, lid = heapq.heappop(pq)
            if d > dist[lid]:
                continue
            cur = lm[lid]
            for nx in by_from[cur["to_node"]]:
                if nx["to_node"] == cur["from_node"]:
                    continue
                nd = d + nx["length_m"]
                if nd < dist.get(nx["id"], 1e18):
                    dist[nx["id"]] = nd
                    prev[nx["id"]] = lid
                    heapq.heappush(pq, (nd, nx["id"]))
        exits = [lid for lid in dist if lid != ent["id"] and lm[lid]["to_node"].startswith("ext_")
                 and lm[lid]["to_node"] != ent["from_node"]]
        exits.sort(key=lambda lid: (-dist[lid], lid))
        for ex in exits[:2]:
            path = []
            c: str | None = ex
            while c is not None:
                path.append(c)
                c = prev[c]
            routes.append(tuple(reversed(path)))
        if len(routes) >= 10:
            break
    return routes[:10]
