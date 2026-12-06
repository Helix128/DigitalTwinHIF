"""Entidades, objetos de valor e invariantes del dominio (puro Python)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from enum import StrEnum
from hashlib import sha256

from digital_twin.domain.errors import DomainValidationError, InvariantViolationError


class EvidenceStatus(StrEnum):
    OBSERVADO = "observado"
    PUBLICADO = "publicado"
    ESTIMADO = "estimado"
    SUPUESTO = "supuesto"


@dataclass(frozen=True)
class GeoPoint:
    lon: float
    lat: float


@dataclass(frozen=True)
class EvidenceRecord:
    id: str
    metric: str
    value: str
    unit: str
    period: str
    geography: str
    source_name: str
    source_url: str
    status: EvidenceStatus
    via: str = "direct"
    fetched_at: str = ""
    notes: str = ""
    cached: bool = False


@dataclass(frozen=True)
class Link:
    id: str
    name: str
    from_node: str
    to_node: str
    length_m: float
    lanes: int
    storage_capacity_veh: int
    saturation_flow_vph: float
    free_flow_speed_kmh: float
    allowed_turns: tuple[str, ...]
    coordinates: tuple[GeoPoint, ...]
    is_external_entry: bool = False
    is_transversal: bool = False
    data_status: EvidenceStatus = EvidenceStatus.SUPUESTO
    # Pérdida de capacidad en una ventana (carga y descarga, detención de buses, faena): la capacidad de servicio baja
    # `window_loss_pct` % entre `window_start_s` y `window_end_s`; si el fin no supera al inicio, rige todo el horizonte.
    # 0 % = sin pérdida (comportamiento previo).
    window_loss_pct: float = 0.0
    window_start_s: int = 0
    window_end_s: int = 0

    def effective_saturation_flow(self, time_s: int) -> float:
        """Capacidad de servicio vigente en `time_s`. Sin pérdida devuelve exactamente `saturation_flow_vph`."""
        if self.window_loss_pct <= 0.0:
            return self.saturation_flow_vph
        in_window = self.window_end_s <= self.window_start_s or self.window_start_s <= time_s < self.window_end_s
        return self.saturation_flow_vph * (1.0 - self.window_loss_pct / 100.0) if in_window else self.saturation_flow_vph

    def __post_init__(self) -> None:
        if not 0.0 <= self.window_loss_pct < 100.0:
            raise DomainValidationError(f"Link {self.id}: window_loss_pct debe estar en [0, 100)")
        if self.window_start_s < 0 or self.window_end_s < 0:
            raise DomainValidationError(f"Link {self.id}: la ventana no puede tener tiempos negativos")
        if self.length_m <= 0:
            raise DomainValidationError(f"Link {self.id}: length_m debe ser > 0")
        if self.lanes < 0:
            raise DomainValidationError(f"Link {self.id}: lanes debe ser >= 0")
        if self.storage_capacity_veh <= 0:
            raise DomainValidationError(f"Link {self.id}: storage_capacity_veh debe ser > 0")
        if self.saturation_flow_vph < 0:
            raise DomainValidationError(f"Link {self.id}: saturation_flow_vph debe ser >= 0")


@dataclass(frozen=True)
class Intersection:
    id: str
    name: str
    location: GeoPoint
    incoming_link_ids: tuple[str, ...]
    outgoing_link_ids: tuple[str, ...]


@dataclass(frozen=True)
class SignalPhase:
    id: str
    name: str
    green_s: int
    yellow_s: int
    all_red_s: int
    served_link_ids: tuple[str, ...]
    pedestrian_phase: bool = False
    # Tiempo perdido al partir: segundos del inicio del verde en que la cola aún no descarga a flujo de saturación.
    # No suma al ciclo ni a la duración de la fase. 0 = sin pérdida (comportamiento previo).
    lost_time_s: int = 0

    def __post_init__(self) -> None:
        if self.green_s < 0 or self.yellow_s < 0 or self.all_red_s < 0 or self.lost_time_s < 0:
            raise DomainValidationError(f"Fase {self.id}: tiempos deben ser >= 0")

    @property
    def duration_s(self) -> int:
        return self.green_s + self.yellow_s + self.all_red_s


@dataclass(frozen=True)
class SignalPlan:
    id: str
    name: str
    intersection_id: str
    offset_s: int
    phases: tuple[SignalPhase, ...]
    description: str = ""
    data_status: EvidenceStatus = EvidenceStatus.SUPUESTO

    def __post_init__(self) -> None:
        if not self.phases:
            raise DomainValidationError(f"Plan {self.id}: debe tener al menos una fase")
        if self.cycle_s <= 0:
            raise DomainValidationError(f"Plan {self.id}: cycle_s debe ser > 0")

    @property
    def cycle_s(self) -> int:
        return sum(phase.duration_s for phase in self.phases)


@dataclass(frozen=True)
class Trip:
    id: str
    depart_s: int
    origin_link_id: str
    path_link_ids: tuple[str, ...]
    mode: str = "auto"
    occupancy: float = 1.3
    # Equivalente en autos: cuánto espacio de cola y capacidad de descarga ocupa (bus, camión). 1.0 = un auto.
    pce: float = 1.0

    def __post_init__(self) -> None:
        if not self.pce > 0:
            raise DomainValidationError(f"Trip {self.id}: pce debe ser > 0")
        if self.depart_s < 0:
            raise DomainValidationError(f"Trip {self.id}: depart_s debe ser >= 0")
        if not self.path_link_ids or self.path_link_ids[0] != self.origin_link_id:
            raise DomainValidationError(
                f"Trip {self.id}: path_link_ids debe iniciar en origin_link_id"
            )


@dataclass(frozen=True)
class DemandSet:
    id: str
    label: str
    horizon_s: int
    seed: int
    scale_factor: float
    trips: tuple[Trip, ...]
    data_status: EvidenceStatus = EvidenceStatus.SUPUESTO
    notes: str = ""

    def fingerprint(self) -> str:
        """Hash determinista para probar que Base y Propuesta usan la misma demanda."""
        payload = {
            "horizon_s": self.horizon_s,
            "seed": self.seed,
            "trips": [
                (t.id, t.depart_s, t.origin_link_id, t.path_link_ids, t.mode, t.occupancy)
                + ((t.pce,) if t.pce != 1.0 else ())  # solo si cambia: la huella de los casos previos no se altera
                for t in self.trips
            ],
        }
        return sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()

    def trip_set_fingerprint(self) -> str:
        """Huella de QUIÉNES viajan (ids, orígenes, rutas, modos, ocupación, peso), sin la hora de salida."""
        payload = {
            "horizon_s": self.horizon_s,
            "seed": self.seed,
            "trips": sorted(
                (t.id, t.origin_link_id, t.path_link_ids, t.mode, t.occupancy) + ((t.pce,) if t.pce != 1.0 else ())
                for t in self.trips
            ),
        }
        return sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class SignalPhaseOverride:
    intersection_id: str
    phase_id: str
    green_s: int


@dataclass(frozen=True)
class LaneOverride:
    link_id: str
    lanes: int
    saturation_flow_vph: float | None = None


@dataclass(frozen=True)
class ProposalPatch:
    """Propuesta estructurada (manual o generada por Mistral) validable contra la red."""

    id: str
    name: str
    summary: str
    signal_overrides: tuple[SignalPhaseOverride, ...] = ()
    lane_overrides: tuple[LaneOverride, ...] = ()
    offset_overrides: dict[str, int] = field(default_factory=dict)
    # Escalonar salidas: {id del acceso: minutos mínimos en que se reparten}. Mueve a las personas de hora (mismos viajes).
    stagger_overrides: dict[str, float] = field(default_factory=dict)
    assumptions: tuple[str, ...] = ()
    data_gaps: tuple[str, ...] = ()
    source_pages: tuple[str, ...] = ()
    confirmed_by_human: bool = False


@dataclass(frozen=True)
class Network:
    id: str
    name: str
    city: str
    center: GeoPoint
    links: tuple[Link, ...]
    intersections: tuple[Intersection, ...]

    def link_map(self) -> dict[str, Link]:
        return {link.id: link for link in self.links}

    def intersection_map(self) -> dict[str, Intersection]:
        return {inter.id: inter for inter in self.intersections}

    def validate_proposal_patch(
        self,
        patch: ProposalPatch,
        base_plans: tuple[SignalPlan, ...],
    ) -> None:
        """Guardrail determinista: impide que una propuesta (o LLM) invente calles o fases."""
        links = self.link_map()
        intersections = self.intersection_map()
        plan_by_inter = {p.intersection_id: p for p in base_plans}

        for lane_ov in patch.lane_overrides:
            if lane_ov.link_id not in links:
                raise DomainValidationError(
                    f"Propuesta inválida: tramo '{lane_ov.link_id}' no existe en la red '{self.id}'"
                )
            if lane_ov.lanes < 0:
                raise DomainValidationError(
                    f"Propuesta inválida: pistas negativas en '{lane_ov.link_id}'"
                )

        for link_id, minutes in patch.stagger_overrides.items():
            if link_id not in links:
                raise DomainValidationError(f"Propuesta inválida: acceso '{link_id}' no existe en la red '{self.id}'")
            if not 0 <= minutes <= 360:
                raise DomainValidationError(f"Propuesta inválida: escalonar {minutes} min fuera de [0, 360]")

        for inter_id in patch.offset_overrides:
            if inter_id not in intersections:
                raise DomainValidationError(
                    f"Propuesta inválida: cruce '{inter_id}' no existe en la red '{self.id}'"
                )

        for sig_ov in patch.signal_overrides:
            plan = plan_by_inter.get(sig_ov.intersection_id)
            if plan is None:
                raise DomainValidationError(
                    f"Propuesta inválida: cruce '{sig_ov.intersection_id}' sin plan base"
                )
            phase_ids = {ph.id for ph in plan.phases}
            if sig_ov.phase_id not in phase_ids:
                raise DomainValidationError(
                    f"Propuesta inválida: fase '{sig_ov.phase_id}' no existe en '{sig_ov.intersection_id}'"
                )
            if sig_ov.green_s < 5 or sig_ov.green_s > 180:
                raise DomainValidationError(
                    f"Propuesta inválida: green_s={sig_ov.green_s} fuera de rango operativo [5, 180]"
                )


@dataclass(frozen=True)
class LinkMetrics:
    link_id: str
    link_name: str
    is_transversal: bool
    storage_capacity_veh: int
    max_queue_veh: int
    max_external_queue_veh: int
    spillback_steps: int
    avg_queue_veh: float
    throughput_veh: int


@dataclass(frozen=True)
class TimestepSnapshot:
    time_s: int
    link_queues: dict[str, int]
    external_queues: dict[str, int]
    spillback_links: tuple[str, ...]
    completed_so_far: int


@dataclass(frozen=True)
class SimulationRunResult:
    scenario_label: str
    demand_fingerprint: str
    horizon_s: int
    dt_s: int
    requested_trips: int
    completed_trips: int
    pending_in_network: int
    pending_external: int
    total_delay_veh_min: float
    external_wait_veh_min: float
    avg_delay_per_trip_min: float
    link_metrics: tuple[LinkMetrics, ...]
    timeline: tuple[TimestepSnapshot, ...] = ()
    total_person_delay_hours: float = 0.0
    occupancy_assumption_note: str = "Ocupación supuesta por modo (ej. auto 1.3, bus_red 32.0)"

    @property
    def pending_trips(self) -> int:
        return self.pending_in_network + self.pending_external

    def validate_invariants(self) -> None:
        if self.completed_trips + self.pending_trips != self.requested_trips:
            raise InvariantViolationError(
                f"Desbalance de viajes en '{self.scenario_label}': "
                f"completados({self.completed_trips}) + pendientes({self.pending_trips}) "
                f"!= solicitados({self.requested_trips})"
            )


@dataclass(frozen=True)
class QueueSpilloverAlert:
    link_id: str
    link_name: str
    base_max_queue: int
    proposal_max_queue: int
    delta_queue: int
    is_transversal: bool
    spillback_worsened: bool
    reason: str


@dataclass(frozen=True)
class ComparisonResult:
    case_id: str
    demand_label: str
    base: SimulationRunResult
    proposal: SimulationRunResult
    delta_delay_veh_min: float
    delta_delay_pct: float
    delta_completed_trips: int
    spillover_alerts: tuple[QueueSpilloverAlert, ...]
    recommendation: str
    proposal_rejected_for_spillover: bool
    delta_person_delay_hours: float = 0.0
    # Solo si la propuesta escalona salidas: accesos movidos, veh·min desplazados (ya sumados a la demora de la
    # propuesta) y la huella del conjunto de viajes de cada lado, que debe coincidir.
    staggered_origins: tuple[str, ...] = ()
    displacement_veh_min: float = 0.0
    base_trip_set: str = ""
    proposal_trip_set: str = ""

    def validate_invariants(self) -> None:
        self.base.validate_invariants()
        self.proposal.validate_invariants()
        if self.staggered_origins:
            # Segundo invariante: mismos viajes; solo cambia la hora de salida de los accesos nombrados.
            if not self.base_trip_set or self.base_trip_set != self.proposal_trip_set:
                raise InvariantViolationError(
                    "Comparación inválida: al escalonar salidas, Base y Propuesta deben tener exactamente los mismos viajes"
                )
        elif self.base.demand_fingerprint != self.proposal.demand_fingerprint:
            raise InvariantViolationError(
                "Comparación inválida: Base y Propuesta no usaron exactamente la misma demanda"
            )
        if self.base.horizon_s != self.proposal.horizon_s:
            raise InvariantViolationError(
                "Comparación inválida: Base y Propuesta tienen horizontes distintos"
            )


OPTIMIZATION_OBJECTIVES: frozenset[str] = frozenset({"veh_delay", "person_delay"})


@dataclass(frozen=True)
class OptimizationConstraints:
    """Restricciones del optimizador semafórico (búsqueda acotada sobre el simulador)."""

    max_transversal_saturation: float = 0.85
    min_green_s: int = 10
    max_green_s: int = 120
    objective: str = "veh_delay"  # "veh_delay" o "person_delay"
    preserve_cycle: bool = True
    green_step_s: int = 5
    offset_step_s: int = 5
    max_evaluations: int = 80

    def __post_init__(self) -> None:
        if not (0.0 < self.max_transversal_saturation <= 1.0):
            raise DomainValidationError("max_transversal_saturation debe estar en (0, 1]")
        if not (5 <= self.min_green_s <= self.max_green_s <= 180):
            raise DomainValidationError(
                "Se requiere 5 <= min_green_s <= max_green_s <= 180 "
                f"(recibido min={self.min_green_s}, max={self.max_green_s})"
            )
        if self.objective not in OPTIMIZATION_OBJECTIVES:
            raise DomainValidationError(
                f"objective '{self.objective}' inválido; use 'veh_delay' o 'person_delay'"
            )
        if self.green_step_s < 1:
            raise DomainValidationError("green_step_s debe ser >= 1")
        if self.offset_step_s < 1:
            raise DomainValidationError("offset_step_s debe ser >= 1")
        if self.max_evaluations < 1:
            raise DomainValidationError("max_evaluations debe ser >= 1")


@dataclass(frozen=True)
class OptimizationResult:
    case_id: str
    demand_id: str
    feasible: bool
    best_proposal: ProposalPatch
    comparison: ComparisonResult
    iterations_evaluated: int
    reason: str
    objective_used: str = "veh_delay"
    elapsed_ms: float = 0.0


@dataclass(frozen=True)
class RegulatoryMilestone:
    id: str
    project_name: str
    holder: str
    permit_type: str
    authority: str
    resolution_ref: str
    status: str
    expected_date: str
    observed_date: str
    delay_mechanism: str
    pending_condition: str
    source_url: str
    data_status: EvidenceStatus = EvidenceStatus.PUBLICADO


@dataclass(frozen=True)
class FinancialAssumptions:
    currency: str
    capex_musd: float
    annual_net_cashflow_musd: float
    operating_years: int
    discount_rate_annual: float
    delay_months: int
    monthly_holding_cost_musd: float = 0.0
    redesign_cost_musd: float = 0.0
    salvage_value_musd: float = 0.0
    is_cancelled: bool = False
    data_status: EvidenceStatus = EvidenceStatus.SUPUESTO
    notes: str = ""

    def __post_init__(self) -> None:
        if self.capex_musd < 0:
            raise DomainValidationError("capex_musd debe ser >= 0")
        if self.operating_years <= 0:
            raise DomainValidationError("operating_years debe ser > 0")
        if not (0.0 < self.discount_rate_annual < 1.0):
            raise DomainValidationError("discount_rate_annual debe estar en (0, 1)")
        if self.delay_months < 0:
            raise DomainValidationError("delay_months debe ser >= 0")


@dataclass(frozen=True)
class VpnRangeComparison:
    currency: str
    base_npv_musd: float
    delayed_npv_low_musd: float
    delayed_npv_mid_musd: float
    delayed_npv_high_musd: float
    delta_npv_low_musd: float
    delta_npv_mid_musd: float
    delta_npv_high_musd: float
    assumptions_summary: str
    data_status: EvidenceStatus = EvidenceStatus.SUPUESTO


@dataclass(frozen=True)
class SensitiveSite:
    """Sitio sensible (p. ej. hospital) cuyo acceso se protege; `link_ids` son los tramos de acceso."""

    id: str
    name: str
    kind: str  # hospital | clinica | otro
    link_ids: tuple[str, ...]
    context: tuple[dict[str, str], ...] = ()  # contexto observado (p. ej. REM-20), nunca efecto causal


@dataclass(frozen=True)
class CaseStudy:
    id: str
    name: str
    scenario_role: str
    summary: str
    network: Network
    base_plans: tuple[SignalPlan, ...]
    default_proposal: ProposalPatch
    demand_profiles: tuple[DemandSet, ...]
    regulatory_history: tuple[RegulatoryMilestone, ...]
    financial_defaults: FinancialAssumptions
    evidence: tuple[EvidenceRecord, ...]
    data_gaps: tuple[str, ...]
    croma_routes: tuple[str, ...] = ()
    sensitive_sites: tuple[SensitiveSite, ...] = ()
