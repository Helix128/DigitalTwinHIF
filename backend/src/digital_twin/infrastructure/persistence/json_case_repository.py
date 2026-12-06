"""Repositorio JSON versionado de casos de estudio (sin base de datos externa)."""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
import random
from typing import Any

from digital_twin.domain.errors import CaseNotFoundError, DomainValidationError
from digital_twin.domain.models import (
    CaseStudy,
    DemandSet,
    EvidenceRecord,
    EvidenceStatus,
    FinancialAssumptions,
    GeoPoint,
    Intersection,
    LaneOverride,
    Link,
    Network,
    ProposalPatch,
    RegulatoryMilestone,
    SignalPhase,
    SignalPhaseOverride,
    SensitiveSite,
    SignalPlan,
    Trip,
)


_CASE_ID = re.compile(r"[A-Za-z0-9_-]{1,80}")  # sin rutas: evita leer JSON fuera de cases/


class JsonCaseRepository:
    def __init__(self, cases_dir: Path) -> None:
        self._cases_dir = cases_dir

    def list_case_ids(self) -> list[str]:
        if not self._cases_dir.exists():
            return []
        return sorted(
            p.stem for p in self._cases_dir.glob("*.json") if p.is_file()
        )

    def get_case(self, case_id: str) -> CaseStudy:
        path = self._cases_dir / f"{case_id}.json"
        if not _CASE_ID.fullmatch(case_id) or not path.exists():
            raise CaseNotFoundError(f"Caso '{case_id}' no encontrado en {self._cases_dir}")
        raw = json.loads(path.read_text(encoding="utf-8"))
        return self._parse_case(raw)

    def _parse_case(self, raw: dict[str, Any]) -> CaseStudy:
        return parse_case(raw)


def parse_case(raw: dict[str, Any]) -> CaseStudy:
    net_raw = raw["network"]
    links = tuple(
        Link(
            id=lk["id"],
            name=lk["name"],
            from_node=lk["from_node"],
            to_node=lk["to_node"],
            length_m=float(lk["length_m"]),
            lanes=int(lk["lanes"]),
            storage_capacity_veh=int(lk["storage_capacity_veh"]),
            saturation_flow_vph=float(lk["saturation_flow_vph"]),
            free_flow_speed_kmh=float(lk["free_flow_speed_kmh"]),
            allowed_turns=tuple(lk.get("allowed_turns", ())),
            coordinates=tuple(GeoPoint(lon=float(c[0]), lat=float(c[1])) for c in lk["coordinates"]),
            is_external_entry=bool(lk.get("is_external_entry", False)),
            is_transversal=bool(lk.get("is_transversal", False)),
            data_status=EvidenceStatus(lk.get("data_status", "supuesto")),
            window_loss_pct=float(lk.get("window_loss_pct", 0.0)),
            window_start_s=int(lk.get("window_start_s", 0)),
            window_end_s=int(lk.get("window_end_s", 0)),
        )
        for lk in net_raw["links"]
    )
    intersections = tuple(
        Intersection(
            id=inter["id"],
            name=inter["name"],
            location=GeoPoint(lon=float(inter["location"][0]), lat=float(inter["location"][1])),
            incoming_link_ids=tuple(inter["incoming_link_ids"]),
            outgoing_link_ids=tuple(inter["outgoing_link_ids"]),
        )
        for inter in net_raw["intersections"]
    )
    network = Network(
        id=net_raw["id"],
        name=net_raw["name"],
        city=net_raw["city"],
        center=GeoPoint(lon=float(net_raw["center"][0]), lat=float(net_raw["center"][1])),
        links=links,
        intersections=intersections,
    )

    base_plans = tuple(
        SignalPlan(
            id=sp["id"],
            name=sp["name"],
            intersection_id=sp["intersection_id"],
            offset_s=int(sp.get("offset_s", 0)),
            phases=tuple(
                SignalPhase(
                    id=ph["id"],
                    name=ph["name"],
                    green_s=int(ph["green_s"]),
                    yellow_s=int(ph.get("yellow_s", 3)),
                    all_red_s=int(ph.get("all_red_s", 2)),
                    served_link_ids=tuple(ph["served_link_ids"]),
                    pedestrian_phase=bool(ph.get("pedestrian_phase", False)),
                    lost_time_s=int(ph.get("lost_time_s", 0)),
                )
                for ph in sp["phases"]
            ),
            description=sp.get("description", ""),
            data_status=EvidenceStatus(sp.get("data_status", "supuesto")),
        )
        for sp in raw["base_plans"]
    )

    dp = raw["default_proposal"]
    default_proposal = ProposalPatch(
        id=dp["id"],
        name=dp["name"],
        summary=dp["summary"],
        signal_overrides=tuple(
            SignalPhaseOverride(
                intersection_id=ov["intersection_id"],
                phase_id=ov["phase_id"],
                green_s=int(ov["green_s"]),
            )
            for ov in dp.get("signal_overrides", ())
        ),
        lane_overrides=tuple(
            LaneOverride(
                link_id=ov["link_id"],
                lanes=int(ov["lanes"]),
                saturation_flow_vph=ov.get("saturation_flow_vph"),
            )
            for ov in dp.get("lane_overrides", ())
        ),
        offset_overrides={k: int(v) for k, v in dp.get("offset_overrides", {}).items()},
        stagger_overrides={k: float(v) for k, v in dp.get("stagger_overrides", {}).items()},
        assumptions=tuple(dp.get("assumptions", ())),
        data_gaps=tuple(dp.get("data_gaps", ())),
        source_pages=tuple(dp.get("source_pages", ())),
        confirmed_by_human=True,
    )

    demand_profiles = tuple(_build_demand_set(d) for d in raw["demand_profiles"])

    regulatory_history = tuple(
        RegulatoryMilestone(
            id=rm["id"],
            project_name=rm["project_name"],
            holder=rm["holder"],
            permit_type=rm["permit_type"],
            authority=rm["authority"],
            resolution_ref=rm["resolution_ref"],
            status=rm["status"],
            expected_date=rm["expected_date"],
            observed_date=rm["observed_date"],
            delay_mechanism=rm["delay_mechanism"],
            pending_condition=rm["pending_condition"],
            source_url=rm["source_url"],
            data_status=EvidenceStatus(rm.get("data_status", "publicado")),
        )
        for rm in raw.get("regulatory_history", ())
    )

    fin = raw["financial_defaults"]
    financial_defaults = FinancialAssumptions(
        currency=fin["currency"],
        capex_musd=float(fin["capex_musd"]),
        annual_net_cashflow_musd=float(fin["annual_net_cashflow_musd"]),
        operating_years=int(fin["operating_years"]),
        discount_rate_annual=float(fin["discount_rate_annual"]),
        delay_months=int(fin["delay_months"]),
        monthly_holding_cost_musd=float(fin.get("monthly_holding_cost_musd", 0.0)),
        redesign_cost_musd=float(fin.get("redesign_cost_musd", 0.0)),
        salvage_value_musd=float(fin.get("salvage_value_musd", 0.0)),
        is_cancelled=bool(fin.get("is_cancelled", False)),
        data_status=EvidenceStatus(fin.get("data_status", "supuesto")),
        notes=fin.get("notes", ""),
    )

    evidence = tuple(
        EvidenceRecord(
            id=ev["id"],
            metric=ev["metric"],
            value=str(ev["value"]),
            unit=ev["unit"],
            period=ev["period"],
            geography=ev["geography"],
            source_name=ev["source_name"],
            source_url=ev["source_url"],
            status=EvidenceStatus(ev["status"]),
            via=ev.get("via", "direct"),
            fetched_at=ev.get("fetched_at", ""),
            notes=ev.get("notes", ""),
            cached=bool(ev.get("cached", False)),
        )
        for ev in raw.get("evidence", ())
    )

    return CaseStudy(
        id=raw["id"],
        name=raw["name"],
        scenario_role=raw.get("scenario_role", "primary"),
        summary=raw["summary"],
        network=network,
        base_plans=base_plans,
        default_proposal=default_proposal,
        demand_profiles=demand_profiles,
        regulatory_history=regulatory_history,
        financial_defaults=financial_defaults,
        evidence=evidence,
        data_gaps=tuple(raw.get("data_gaps", ())),
        croma_routes=tuple(raw.get("croma_routes", ())),
        sensitive_sites=tuple(
            SensitiveSite(
                id=ss["id"],
                name=ss["name"],
                kind=ss.get("kind", "otro"),
                link_ids=tuple(ss["link_ids"]),
                context=tuple(dict(c) for c in ss.get("context", ())),
            )
            for ss in raw.get("sensitive_sites", ())
        ),
    )


def _read_pce(raw: dict[str, Any], where: str) -> float:
    """`pce` opcional: ausente = 1.0 (un auto); debe ser un número finito > 0."""
    if "pce" not in raw:
        return 1.0
    value = raw["pce"]
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
        raise DomainValidationError(f"{where}: pce debe ser un número mayor que 0 (recibido {value!r})")
    return float(value)


def _build_demand_set(raw_demand: dict[str, Any]) -> DemandSet:
    horizon_s = int(raw_demand["horizon_s"])
    seed = int(raw_demand["seed"])
    scale = float(raw_demand.get("scale_factor", 1.0))

    trips: list[Trip] = []
    if "trips" in raw_demand:
        for t in raw_demand["trips"]:
            trips.append(
                Trip(
                    id=t["id"],
                    depart_s=int(t["depart_s"]),
                    origin_link_id=t["origin_link_id"],
                    path_link_ids=tuple(t["path_link_ids"]),
                    mode=t.get("mode", "auto"),
                    occupancy=float(t.get("occupancy", 1.3)),
                    pce=_read_pce(t, f"Viaje {t.get('id', '?')}"),
                )
            )
    else:
        # Generación determinista reproducible por semilla fija y flujos por ruta
        rng = random.Random(seed)
        seq = 0
        for flow in raw_demand.get("route_flows", ()):
            path = tuple(flow["path_link_ids"])
            vph = float(flow["vehicles_per_hour"]) * scale
            count = max(1, int(round(vph * (horizon_s / 3600.0))))
            mode = flow.get("mode", "auto")
            occ = float(flow.get("occupancy", 1.3))
            pce = _read_pce(flow, f"Flujo de ruta {mode}")
            interval = horizon_s / count
            for i in range(count):
                jitter = rng.uniform(-0.35 * interval, 0.35 * interval)
                depart = int(max(0, min(horizon_s - 5, round((i + 0.5) * interval + jitter))))
                seq += 1
                trips.append(
                    Trip(
                        id=f"{raw_demand['id']}_t{seq:05d}",
                        depart_s=depart,
                        origin_link_id=path[0],
                        path_link_ids=path,
                        mode=mode,
                        occupancy=occ,
                        pce=pce,
                    )
                )
        trips.sort(key=lambda tr: (tr.depart_s, tr.id))

    return DemandSet(
        id=raw_demand["id"],
        label=raw_demand["label"],
        horizon_s=horizon_s,
        seed=seed,
        scale_factor=scale,
        trips=tuple(trips),
        data_status=EvidenceStatus(raw_demand.get("data_status", "supuesto")),
        notes=raw_demand.get("notes", ""),
    )
