"""Catálogo de intervenciones (viales y no viales) con unidad de costo y simulabilidad."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any


class InterventionType(StrEnum):
    # Viales
    SIGNAL_TIMING = "signal_timing"
    SIGNAL_COORDINATION = "signal_coordination"
    ADD_LANE = "add_lane"
    BUS_LANE = "bus_lane"
    TURN_RESTRICTION = "turn_restriction"
    ONE_WAY_CHANGE = "one_way_change"
    PEDESTRIAN_CROSSING = "pedestrian_crossing"
    # No viales / operativos
    WORK_PHASING = "work_phasing"
    LOADING_WINDOW = "loading_window"
    EMERGENCY_ACCESS_PRIORITY = "emergency_access_priority"
    STAGGERED_HOURS = "staggered_hours"
    ACCESS_SERVICE_CAPACITY = "access_service_capacity"


@dataclass(frozen=True)
class InterventionSpec:
    type: InterventionType
    label: str
    kind: str  # "vial" | "operativa"
    simulable: bool
    patch_mapping: str  # cómo se traduce a ProposalPatch ("" si no simulable)
    cost_typology: str  # tipología que conecta con los comparables
    cost_unit: str  # unidad en la que se normaliza el costo unitario
    risk_typologies: tuple[str, ...] = ()
    not_simulable_reason: str = ""
    # False: solo reprograma (semáforos); no requiere obra, su CAPEX de obra se supone ≈ 0.
    requires_works: bool = True


_S = InterventionType
_SPECS: tuple[InterventionSpec, ...] = (
    InterventionSpec(_S.SIGNAL_TIMING, "Reparto de verdes", "vial", True,
                     "signal_overrides (verdes por fase, ciclo preservado)",
                     "semaforizacion", "interseccion", ("semaforizacion",), requires_works=False),
    InterventionSpec(_S.SIGNAL_COORDINATION, "Coordinación de desfases", "vial", True,
                     "offset_overrides (desfase por cruce)",
                     "semaforizacion", "interseccion", ("semaforizacion",), requires_works=False),
    InterventionSpec(_S.ADD_LANE, "Pista adicional", "vial", True,
                     "lane_overrides (lanes +1 en un tramo)",
                     "ampliacion_vial", "km_pista", ("ampliacion_vial",)),
    InterventionSpec(_S.BUS_LANE, "Pista exclusiva de buses", "vial", False, "",
                     "pista_bus", "km_pista", ("pista_bus",),
                     "El motor no modela modos ni trasvase modal por pista exclusiva."),
    InterventionSpec(_S.TURN_RESTRICTION, "Restricción de viraje", "vial", False, "",
                     "senalizacion", "interseccion", ("senalizacion",),
                     "El motor no reasigna rutas ante viraje prohibido."),
    InterventionSpec(_S.ONE_WAY_CHANGE, "Cambio de sentido", "vial", False, "",
                     "senalizacion", "km_via", ("senalizacion",),
                     "El motor no reasigna rutas ante cambio de sentido."),
    InterventionSpec(_S.PEDESTRIAN_CROSSING, "Cruce peatonal", "vial", False, "",
                     "cruce_peatonal", "unidad", ("cruce_peatonal",),
                     "El motor no modela flujo peatonal."),
    InterventionSpec(_S.WORK_PHASING, "Fasificación u horario de faena", "operativa", False, "",
                     "gestion_obra", "mes", ("gestion_obra",),
                     "Requiere calendario de faena y demanda de obra, no modelados."),
    InterventionSpec(_S.LOADING_WINDOW, "Ventana de carga y descarga", "operativa", False, "",
                     "gestion_obra", "mes", ("gestion_obra",),
                     "El motor no modela vehículos de reparto ni su ocupación de calzada."),
    InterventionSpec(_S.EMERGENCY_ACCESS_PRIORITY, "Prioridad de acceso asistencial", "operativa",
                     True, "signal_overrides (verde extra a la fase que sirve el acceso sensible)",
                     "semaforizacion", "interseccion", ("semaforizacion", "gestion_obra"),
                     requires_works=False),
    InterventionSpec(_S.ACCESS_SERVICE_CAPACITY, "Más capacidad de servicio del acceso", "operativa", True,
                     "lane_overrides (misma cantidad de pistas, mayor capacidad de servicio del acceso)",
                     "control_de_acceso", "unidad"),
    InterventionSpec(_S.STAGGERED_HOURS, "Escalonar horarios del polo atractor", "operativa",
                     True, "stagger_overrides (reparte las salidas de un acceso en N min; mismos viajes)",
                     "gestion_demanda", "mes", ("gestion_demanda",), requires_works=False),
)
CATALOG: dict[InterventionType, InterventionSpec] = {s.type: s for s in _SPECS}


def spec_of(t: InterventionType) -> InterventionSpec:
    return CATALOG[t]


@dataclass(frozen=True)
class Intervention:
    """Instancia concreta de una intervención dentro de un candidato."""

    type: InterventionType
    description: str
    quantity: float = 1.0  # en cost_unit del catálogo
    params: dict[str, Any] = field(default_factory=dict)
