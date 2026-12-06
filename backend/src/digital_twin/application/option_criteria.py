"""Cálculo puro de cada criterio (sin I/O). Los datos de referencia llegan ya cargados."""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Sequence
from typing import Any

from digital_twin.application.option_ports import UfSeriesPort
from digital_twin.domain.criteria import Criterion, RangeValue, percentile, quartile_range
from digital_twin.domain.exposure import exposed_population
from digital_twin.domain.geometry import haversine_m
from digital_twin.domain.interventions import CATALOG, Intervention
from digital_twin.domain.models import (
    CaseStudy,
    ComparisonResult,
    EvidenceStatus,
    SimulationRunResult,
)
from digital_twin.domain.references import (
    CensusLayer,
    NearbyCase,
    SocialPrice,
    TenderComparable,
)

MIN_COMPARABLES = 3
NO_WORKS_NOTE = "Reprogramar no requiere obra; sin licitaciones comparables"


def norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", t.lower()).strip("_")


def _uniq(urls: Sequence[str]) -> tuple[str, ...]:
    return tuple(dict.fromkeys(u for u in urls if u))


# 1. Movilidad ---------------------------------------------------------------------------------
def mobility_criterion(res: SimulationRunResult, comparison: ComparisonResult | None) -> Criterion:
    # Escalonar mueve personas de hora: ese desplazamiento cuenta como demora (supuesto: 1 min movido = 1 min de demora).
    displaced = comparison.displacement_veh_min if comparison is not None else 0.0
    detail: dict[str, Any] = {
        "total_delay_veh_min": round(res.total_delay_veh_min + displaced, 2),
        "queue_delay_veh_min": res.total_delay_veh_min,
        "displacement_veh_min": displaced,
        "external_wait_veh_min": res.external_wait_veh_min,
        "person_delay_hours": res.total_person_delay_hours,
        "requested_trips": res.requested_trips,
        "completed_trips": res.completed_trips,
        "pending_trips": res.pending_trips,
        "max_queue_by_link": {m.link_id: m.max_queue_veh for m in res.link_metrics},
        "queue_transfer": False,
        "spillover_alerts": [],
    }
    if comparison is not None:
        alerts = comparison.spillover_alerts
        detail["queue_transfer"] = any(a.spillback_worsened or a.is_transversal for a in alerts)
        detail["spillover_alerts"] = [
            {"link_id": a.link_id, "link_name": a.link_name, "reason": a.reason,
             "delta_queue": a.delta_queue}
            for a in alerts
        ]
        detail["delta_delay_veh_min"] = comparison.delta_delay_veh_min
        detail["delta_completed_trips"] = comparison.delta_completed_trips
    return Criterion(
        key="mobility", label="Movilidad (demora total, colas, viajes)",
        value=round(res.total_delay_veh_min + displaced, 2), unit="veh·min", status=EvidenceStatus.ESTIMADO,
        method="Simulación de colas discretas con la misma demanda (supuesta) que la base."
        + (" Incluye el desplazamiento de quienes cambian de hora (supuesto: 1 min movido = 1 min de demora)."
           if displaced else ""),
        detail=detail,
    )


# 2. Acceso hospitalario -------------------------------------------------------------------------
def hospital_access_criterion(
    case: CaseStudy, res: SimulationRunResult, base: SimulationRunResult
) -> Criterion:
    method = (
        "Cola media simulada en los tramos de acceso de `case.sensitive_sites` × horizonte "
        "(ley de Little: veh·min acumulados en cola). Estimado."
    )
    if not case.sensitive_sites:
        return Criterion(
            key="hospital_access", label="Acceso asistencial", value=None, unit="veh·min",
            status=EvidenceStatus.SUPUESTO, method=method,
            notes=("El caso no declara `sensitive_sites`; no se calcula acceso asistencial.",),
        )
    by_link = {m.link_id: m for m in res.link_metrics}
    base_by_link = {m.link_id: m for m in base.link_metrics}
    link_ids = tuple(dict.fromkeys(l for s in case.sensitive_sites for l in s.link_ids))
    unknown = [l for l in link_ids if l not in by_link]
    use = [l for l in link_ids if l in by_link]
    horizon_min = res.horizon_s / 60.0
    delay = sum(by_link[l].avg_queue_veh for l in use) * horizon_min
    base_delay = sum(base_by_link[l].avg_queue_veh for l in use if l in base_by_link) * horizon_min
    context = [dict(c) for s in case.sensitive_sites for c in s.context]
    return Criterion(
        key="hospital_access", label="Acceso asistencial", value=round(delay, 2), unit="veh·min",
        status=EvidenceStatus.ESTIMADO, method=method,
        sources=_uniq([c.get("url", "") for c in context]),
        notes=(
            "El contexto observado (p. ej. REM-20) no se atribuye a la obra ni al candidato.",
            *((f"Tramos sensibles ausentes de la red: {unknown}",) if unknown else ()),
        ),
        detail={
            "sites": [{"id": s.id, "name": s.name, "link_ids": list(s.link_ids)}
                      for s in case.sensitive_sites],
            "base_delay_veh_min": round(base_delay, 2),
            "max_queue_veh": {l: by_link[l].max_queue_veh for l in use},
            "spillback_steps": {l: by_link[l].spillback_steps for l in use},
            "context_observado": context,
        },
    )


# 3. Población expuesta -----------------------------------------------------------------------
def affected_link_ids(res: SimulationRunResult, queue_share: float) -> list[str]:
    return [
        m.link_id
        for m in res.link_metrics
        if m.spillback_steps > 0 or m.max_queue_veh >= queue_share * m.storage_capacity_veh
    ]


def _covers(census: CensusLayer, lon: float, lat: float, margin_deg: float = 0.01) -> bool:
    pts = [p for b in census.blocks for poly in b.polygons for ring in poly for p in ring]
    if not pts:
        return False
    return (
        min(p[0] for p in pts) - margin_deg <= lon <= max(p[0] for p in pts) + margin_deg
        and min(p[1] for p in pts) - margin_deg <= lat <= max(p[1] for p in pts) + margin_deg
    )


def exposed_population_criterion(
    case: CaseStudy, res: SimulationRunResult, census: CensusLayer,
    buffer_m: float, queue_share: float,
) -> Criterion:
    links = case.network.link_map()
    affected = affected_link_ids(res, queue_share)
    polylines = {l: [(p.lon, p.lat) for p in links[l].coordinates] for l in affected if l in links}
    covered = _covers(census, case.network.center.lon, case.network.center.lat)
    if not covered:
        return Criterion(
            key="exposed_population", label="Población expuesta a cola o derrame", value=None,
            unit="personas", status=EvidenceStatus.SUPUESTO,
            method="Sin capa censal que cubra el caso; no se calcula exposición.",
            sources=(census.source_url,) if census.source_url else (),
            notes=("La capa censal cargada no cubre el centro de la red del caso.",),
        )
    exp = exposed_population(polylines, census.blocks, buffer_m)
    return Criterion(
        key="exposed_population", label="Población expuesta a cola o derrame",
        value=float(exp.personas), unit="personas", status=EvidenceStatus.ESTIMADO,
        method=(
            f"Personas de manzanas censales a <= {buffer_m:g} m (supuesto) de tramos con derrame "
            f"o cola máxima >= {queue_share:.0%} del almacenamiento (supuesto). "
            "Conteos publicados; la exposición es estimada."
        ),
        sources=(census.source_url,) if census.source_url else (),
        notes=(census.limit,) if census.limit else (),
        detail={
            "viviendas": exp.viviendas,
            "manzanas": list(exp.block_ids),
            "affected_links": affected,
            "personas_by_link": dict(exp.by_link),
            "buffer_m": buffer_m,
            "buffer_status": "supuesto",
            "conteos_status": census.status.value,
            "censo_period": census.period,
        },
    )


# 4. CAPEX --------------------------------------------------------------------------------------
def unit_costs_uf(
    typology: str, unit: str, comparables: Sequence[TenderComparable], uf: UfSeriesPort
) -> tuple[list[float], list[TenderComparable], dict[str, int]]:
    """Costo unitario en UF (de la fecha del monto) para comparables de la tipología y unidad."""
    values: list[float] = []
    used: list[TenderComparable] = []
    excluded: Counter[str] = Counter()
    for c in comparables:
        if norm(c.typology) != norm(typology):
            continue
        if norm(c.unit) != norm(unit):
            excluded["unidad distinta"] += 1
            continue
        if not c.quantity or c.quantity <= 0:
            excluded["sin cantidad"] += 1
            continue
        if c.currency == "UF":
            total_uf = c.amount
        elif c.currency == "CLP":
            ufv = uf.uf_clp(c.amount_date)
            if ufv is None or ufv.clp <= 0:
                excluded["sin valor UF en la fecha del monto"] += 1
                continue
            total_uf = c.amount / ufv.clp
        else:
            excluded[f"moneda {c.currency} sin serie de conversión"] += 1
            continue
        values.append(total_uf / c.quantity)
        used.append(c)
    return values, used, dict(excluded)


def _capex_range(values: list[float]) -> tuple[RangeValue, tuple[str, ...]]:
    rng = quartile_range(values)
    if len(values) >= MIN_COMPARABLES:
        return rng, ()
    wide = RangeValue(min(values) * 0.5, rng.mid, max(values) * 2.0)
    return wide, (
        f"Solo {len(values)} comparable(s) (< {MIN_COMPARABLES}): rango ampliado ×0.5 a ×2.0; "
        "no es un percentil confiable.",
    )


def capex_criterion(
    interventions: Sequence[Intervention], comparables: Sequence[TenderComparable],
    uf: UfSeriesPort, reference_date: str, *, per_unit: bool = False,
) -> Criterion:
    """P25/P50/P75 (UF) de comparables de la misma tipología × cantidad por intervención.

    La suma de percentiles por ítem es una cota amplia (no el percentil de la suma).
    """
    method = (
        "P25/P50/P75 del costo unitario (UF de la fecha del monto) de licitaciones comparables de "
        "la misma tipología y unidad, × cantidad de la intervención; ítems se suman."
    )
    ref_uf = uf.uf_clp(reference_date)
    if not interventions:
        return Criterion(
            key="capex", label="CAPEX", value=0.0, unit="UF", status=EvidenceStatus.ESTIMADO,
            method="Sin intervención: costo incremental nulo.",
            range=RangeValue(0.0, 0.0, 0.0), detail={"n": 0, "items": []},
        )
    items: list[dict[str, Any]] = []
    lo = mid = hi = 0.0
    n_min: int | None = None
    sources: list[str] = []
    notes: list[str] = []
    missing = False
    zero_assumed = False
    for iv in interventions:
        spec = CATALOG[iv.type]
        if not spec.requires_works:
            # Reprogramación semafórica: sin obra → CAPEX de obra ≈ 0 (supuesto, sin inventar costo de gestión).
            zero_assumed = True
            items.append({
                "type": iv.type.value, "typology": spec.cost_typology, "unit": spec.cost_unit,
                "quantity": 1.0 if per_unit else iv.quantity, "n": 0, "urls": [], "excluded": {},
                "status": EvidenceStatus.SUPUESTO.value, "requires_works": False,
                "unit_cost_uf": {"low": 0.0, "mid": 0.0, "high": 0.0},
            })
            continue
        values, used, excluded = unit_costs_uf(spec.cost_typology, spec.cost_unit, comparables, uf)
        qty = 1.0 if per_unit else iv.quantity
        urls = _uniq([c.url for c in used])
        item: dict[str, Any] = {
            "type": iv.type.value, "typology": spec.cost_typology, "unit": spec.cost_unit,
            "quantity": qty, "n": len(values), "urls": list(urls), "excluded": excluded,
            "requires_works": True,
        }
        n_min = len(values) if n_min is None else min(n_min, len(values))
        if not values:
            missing = True
            item["status"] = EvidenceStatus.SUPUESTO.value
            notes.append(
                f"{iv.type.value}: N=0 comparables de tipología '{spec.cost_typology}' "
                f"({spec.cost_unit}); costo supuesto/no disponible."
            )
        else:
            rng, warn = _capex_range(values)
            item["status"] = EvidenceStatus.ESTIMADO.value
            item["unit_cost_uf"] = {"low": rng.low, "mid": rng.mid, "high": rng.high}
            lo, mid, hi = lo + rng.low * qty, mid + rng.mid * qty, hi + rng.high * qty
            sources.extend(urls)
            notes.extend(f"{iv.type.value}: {w}" for w in warn)
        items.append(item)
    unit = "UF/" + CATALOG[interventions[0].type].cost_unit if per_unit else "UF"
    if zero_assumed:
        notes.append(NO_WORKS_NOTE)
    detail: dict[str, Any] = {
        "n": n_min or 0, "no_works_assumed": zero_assumed, "items": items,
        "reference_date": reference_date,
        "uf_clp_at_reference": ref_uf.clp if ref_uf else None,
    }
    if ref_uf and not missing:
        detail["clp_equivalent"] = {
            "low": round(lo * ref_uf.clp), "mid": round(mid * ref_uf.clp),
            "high": round(hi * ref_uf.clp),
        }
        if ref_uf.source_url:
            sources.append(ref_uf.source_url)
    elif ref_uf is None:
        notes.append(f"Sin valor UF para {reference_date}: no se presenta equivalente en CLP.")
    if missing:
        return Criterion(
            key="capex", label="CAPEX", value=None, unit=unit, status=EvidenceStatus.SUPUESTO,
            method=method, sources=_uniq(sources), notes=tuple(notes), detail=detail,
        )
    only_zero = zero_assumed and all(not CATALOG[i.type].requires_works for i in interventions)
    return Criterion(
        key="capex", label="CAPEX", value=round(mid, 2), unit=unit,
        status=EvidenceStatus.SUPUESTO if only_zero else EvidenceStatus.ESTIMADO,
        method=method, range=RangeValue(round(lo, 2), round(mid, 2), round(hi, 2)),
        sources=_uniq(sources), notes=tuple(notes), detail=detail,
    )


# 5. Costo social del tiempo -------------------------------------------------------------------
def social_time_criterion(
    res: SimulationRunResult, prices: Sequence[SocialPrice], uf: UfSeriesPort, reference_date: str
) -> Criterion:
    hours = res.total_person_delay_hours
    method = (
        "Horas-persona de demora simuladas (horizonte de la demanda, sin anualizar) × valor social "
        "del tiempo (MDSF, publicado). Resultado estimado. El VST oficial rige para usuarios de "
        "transporte público; aplicarlo a todos los viajes es un supuesto."
    )
    clp_h: list[float] = []
    urls: list[str] = []
    notes: list[str] = []
    for p in prices:
        if "tiempo" not in norm(p.name):
            continue
        if not re.search(r"hora|/h\b|\bh\b", p.unit.lower()):
            notes.append(f"'{p.name}' omitido: unidad '{p.unit}' no es por hora.")
            continue
        u = p.unit.lower()
        if "usd" in u:
            notes.append(f"'{p.name}' omitido: USD sin serie de conversión.")
            continue
        if "uf" in u.split("/")[0].split():
            ufv = uf.uf_clp(reference_date)
            if ufv is None:
                notes.append(f"'{p.name}' omitido: sin UF para {reference_date}.")
                continue
            clp_h.append(p.value * ufv.clp)
        else:
            clp_h.append(p.value)
        urls.append(p.url)
    if not clp_h:
        return Criterion(
            key="social_time_cost", label="Costo social del tiempo", value=None, unit="CLP",
            status=EvidenceStatus.SUPUESTO, method=method,
            notes=("Sin precio social del tiempo cargado; valor no disponible.", *notes),
            detail={"person_delay_hours": hours},
        )
    rng = RangeValue(min(clp_h), percentile(clp_h, 50), max(clp_h))
    return Criterion(
        key="social_time_cost", label="Costo social del tiempo",
        value=round(hours * rng.mid), unit="CLP", status=EvidenceStatus.ESTIMADO, method=method,
        range=RangeValue(round(hours * rng.low), round(hours * rng.mid), round(hours * rng.high)),
        sources=_uniq(urls), notes=tuple(notes),
        detail={"person_delay_hours": hours, "clp_per_hour": {
            "low": rng.low, "mid": rng.mid, "high": rng.high}, "n_prices": len(clp_h)},
    )


# 6. Influencia social / regulatoria (conteos, sin índice) ----------------------------------
def regulatory_risk_criterion(
    case: CaseStudy, risk_typologies: Sequence[str], nearby: Sequence[NearbyCase], limit_cases: int
) -> Criterion:
    wanted = {norm(t) for t in risk_typologies}
    center = case.network.center

    def dist(c: NearbyCase) -> float | None:
        if c.lat is None or c.lon is None:
            return None
        return haversine_m(center.lat, center.lon, c.lat, c.lon)

    rows = []
    for c in nearby:
        d = dist(c)
        rows.append((norm(c.typology) not in wanted, d is None, d or 0.0, c.id, c, d))
    rows.sort(key=lambda r: r[:4])
    chosen = rows[:limit_cases]
    counts: dict[str, dict[str, Any]] = {}
    cases_out = []
    urls: list[str] = []
    for _, _, _, _, c, d in chosen:
        for e in c.events:
            slot = counts.setdefault(e.kind, {"events": 0, "declared_count": 0})
            slot["events"] += 1
            slot["declared_count"] += e.count or 0
            urls.append(e.url)
        urls.extend(r.url for r in c.reported_effects)
        cases_out.append({
            "id": c.id, "name": c.name, "comuna": c.comuna, "typology": c.typology,
            "typology_match": norm(c.typology) in wanted,
            "distance_m": None if d is None else round(d),
            "events": [
                {"date": e.date, "kind": e.kind, "description": e.description,
                 "count": e.count, "url": e.url, "status": e.status.value}
                for e in sorted(c.events, key=lambda e: e.date)
            ],
            "reported_effects": [
                {"description": r.description, "url": r.url, "status": r.status.value}
                for r in c.reported_effects
            ],
        })
    return Criterion(
        key="social_regulatory_risk", label="Influencia social/regulatoria (casos cercanos)",
        value=None, unit="eventos publicados (conteos por tipo)",
        status=EvidenceStatus.PUBLICADO,
        method=(
            "Conteos y eventos publicados de casos cercanos o de la misma tipología, ordenados por "
            "tipología y cercanía. No hay índice escalar ni puntaje; no predice resultados."
        ),
        sources=_uniq(urls),
        notes=("Sin casos cercanos cargados.",) if not nearby else (),
        detail={"counts_by_kind": counts, "cases": cases_out, "total_cases": len(nearby)},
    )
