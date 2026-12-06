"""Registro de variables del modelo vial por familia de proyecto.

Fuente única de qué variables existen, para qué familias aplican, qué mecanismo del motor las lee y si
son calibración (cambian cómo es la demanda, igual en base y propuesta) o palanca (cambian cómo se
atiende la misma demanda, entran al optimizador).

Reglas de admisión (se verifican en tests/test_variable_registry.py):
- Nivel A («simulada»): el motor la lee, hay un `param_pattern` que casa con parámetros reales de
  `application.assumptions.catalog()` y un test de sensibilidad muestra que mover el valor cambia el resultado.
- Nivel B («registrada sin modelo»): se muestra como «no simulado» y nunca se puede activar.
- Todo parámetro de `catalog()` debe casar con exactamente una entrada de nivel A: nada llega al panel sin registrar.

La IA solo elige ids de este registro; nunca define variables nuevas. Puro: sin I/O.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

VariableRole = Literal["palanca", "calibracion"]
VariableLevel = Literal["A", "B"]

FAMILIES = ("cruce", "acceso", "corredor", "barrio")
_ALL = FAMILIES


@dataclass(frozen=True)
class VariableSpec:
    id: str
    label: str
    mechanism: str  # M1..M9 de docs/decisiones/variables-por-tipo.md
    role: VariableRole
    families: tuple[str, ...]
    unit: str
    level: VariableLevel
    # Estatus de evidencia del rango/valor por defecto del modelo (el valor del caso lleva el suyo).
    status: str = "supuesto"
    param_pattern: str | None = None  # regex sobre `parametro` del catálogo (solo nivel A)
    # Si no está vacío, aplica solo a estos ids de catálogo de la familia (p. ej. «hospital»).
    tipos: tuple[str, ...] = ()
    # Etiqueta propia por familia: lo que el usuario entiende en su tipo de proyecto.
    family_labels: tuple[tuple[str, str], ...] = ()
    # Solo tiene sentido si el caso tiene planes de semáforo.
    needs_signals: bool = False
    # ¿Puede cambiarla hoy una propuesta (`ProposalPatch`) o el optimizador? Si no, solo es un supuesto del caso.
    proposable: bool = False
    # Familias para las que viene activa por defecto (aplicable != activa): el resto se puede encender a mano.
    default_for: tuple[str, ...] = _ALL
    note: str = ""

    def __post_init__(self) -> None:
        if self.level == "A" and not self.param_pattern:
            raise ValueError(f"{self.id}: una variable simulada necesita param_pattern")
        if self.level == "B" and self.param_pattern:
            raise ValueError(f"{self.id}: una variable sin modelo no puede enlazar parámetros")
        if not set(self.families) <= set(FAMILIES) or not set(self.default_for) <= set(FAMILIES):
            raise ValueError(f"{self.id}: familia inválida")

    @property
    def activable(self) -> bool:
        return self.level == "A"

    def label_for(self, family: str) -> str:
        return dict(self.family_labels).get(family, self.label)

    def matches(self, parametro: str) -> bool:
        return self.param_pattern is not None and re.fullmatch(self.param_pattern, parametro) is not None


def _a(id: str, label: str, mech: str, role: VariableRole, unit: str, pattern: str, *,
       families: tuple[str, ...] = _ALL, **kw: object) -> VariableSpec:
    return VariableSpec(id=id, label=label, mechanism=mech, role=role, families=families, unit=unit,
                        level="A", param_pattern=pattern, **kw)  # type: ignore[arg-type]


def _b(id: str, label: str, mech: str, role: VariableRole, unit: str, note: str, *,
       families: tuple[str, ...] = _ALL) -> VariableSpec:
    return VariableSpec(id=id, label=label, mechanism=mech, role=role, families=families, unit=unit,
                        level="B", note=note)


REGISTRY: tuple[VariableSpec, ...] = (
    # --- Nivel A: lo que el motor lee hoy -------------------------------------------------------
    _a("signal.green", "Verde de la fase", "M3", "palanca", "s", r"signal_plans\.[^.]+\.phases\.[^.]+\.green_s",
       needs_signals=True, proposable=True),
    _a("signal.yellow", "Amarillo de la fase", "M3", "palanca", "s", r"signal_plans\.[^.]+\.phases\.[^.]+\.yellow_s",
       needs_signals=True),
    _a("signal.all_red", "Todo rojo de la fase", "M3", "palanca", "s", r"signal_plans\.[^.]+\.phases\.[^.]+\.all_red_s",
       needs_signals=True),
    _a("signal.lost_time", "Tiempo perdido al partir en la fase", "M6", "palanca", "s",
       r"signal_plans\.[^.]+\.phases\.[^.]+\.lost_time_s", needs_signals=True, default_for=("cruce", "corredor"),
       note="Segundos del inicio del verde en que la cola aún no descarga a flujo pleno. No suma al ciclo."),
    _a("signal.offset", "Desfase del plan", "M3", "palanca", "s", r"signal_plans\.[^.]+\.offset_s", needs_signals=True, proposable=True),
    _a("link.lanes", "Pistas del tramo", "M1", "palanca", "pistas", r"links\.[^.]+\.lanes",
       family_labels=(("acceso", "Pistas de ingreso o salida"), ("corredor", "Pistas del tramo")), proposable=True),
    _a("link.service_rate", "Capacidad de servicio del tramo", "M1", "palanca", "veh/h",
       r"links\.[^.]+\.saturation_flow_vph",
       family_labels=(
           ("acceso", "Capacidad de servicio del acceso (barrera, portería o rampa)"),
           ("cruce", "Flujo de saturación de la aproximación"),
           ("corredor", "Capacidad del tramo"),
           ("barrio", "Capacidad de cada acceso del sector"),
       ),
       note="Es el cuello de botella de un acceso sin semáforo: cuántos vehículos por hora se atienden.", proposable=True),
    _a("curb.window_capacity_loss", "Pérdida de capacidad en una ventana horaria (carga y descarga, buses, faena)", "M5",
       "palanca", "%", r"links\.[^.]+\.window_(?:loss_pct|start_s|end_s)", default_for=("acceso", "corredor"),
       note="La capacidad del tramo baja ese porcentaje entre el inicio y el fin de la ventana."),
    _a("link.free_speed", "Velocidad libre del tramo", "M1", "palanca", "km/h", r"links\.[^.]+\.free_flow_speed_kmh",
       default_for=("cruce", "corredor")),
    _a("demand.flow", "Flujo que entra por el acceso", "M8", "calibracion", "veh/h",
       r"demand\.[^.\[\]]+\.flows\[.+\]",
       note="Cambia cuántos viajes hay: se aplica igual a base y propuesta."),
    _a("demand.stagger", "Dispersión de las salidas por el acceso (escalonar horarios)", "M7", "palanca", "min",
       r"demand\.[^.\[\]]+\.stagger_min\[.+\]", default_for=("acceso", "barrio"), proposable=True,
       note="Reparte las salidas en al menos esos minutos, con los mismos viajes. Como supuesto del caso es igual en Base "
            "y Propuesta; como palanca de una propuesta mueve personas de hora y su desplazamiento suma a la demora."),
    _a("fleet.pce", "Peso de cada vehículo del modo (camión o bus pesan más que un auto)", "M4", "calibracion",
       "veh equiv.", r"pce\.[^.]+", default_for=("acceso", "corredor", "barrio"),
       note="Un vehículo pesado ocupa más cola y tarda más en salir. Se aplica igual a base y propuesta."),
    _a("demand.occupancy", "Personas por vehículo", "M9", "calibracion", "personas/veh", r"occupancy\.[^.]+"),
    # --- Nivel B: registradas, aún sin mecanismo en el motor ------------------------------------
    _b("fleet.heavy_share", "Proporción de camiones o buses en la demanda", "M4", "calibracion",
       "%", "El motor ya pesa cada vehículo (`fleet.pce`), pero la demanda aún no trae un modo de carga o bus separado."),
    _b("signal.cycle", "Largo de ciclo", "M6", "palanca", "s", "El ciclo es la suma de las fases: se cambia con sus verdes.",
       families=("cruce", "corredor")),
    _b("demand.trip_rate", "Viajes generados por unidad del proyecto (m², camas, matrícula, departamentos)", "M8",
       "calibracion", "viajes/unidad", "Falta fuente publicada por tipo; no se asume de memoria.",
       families=("acceso", "barrio")),
    # --- Nivel B: ideas que el motor no representa ---------------------------------------------
    _b("signal.pedestrian", "Fase peatonal", "M3", "palanca", "s", "El campo existe pero el motor no lo usa aún.",
       families=("cruce", "corredor")),
    _b("transit.priority", "Prioridad al bus", "M3+M5", "palanca", "s", "Sin modelo de carril o fase de bus."),
    _b("turn.ban", "Giros prohibidos", "M1", "palanca", "—", "Cambia rutas; el motor no re-rutea."),
    _b("route.detour", "Desvío por cierre", "M1", "palanca", "—", "El motor no re-rutea."),
    _b("parking.search", "Búsqueda de estacionamiento y rotación", "—", "calibracion", "—",
       "Sin modelo de búsqueda de plaza.", families=("acceso", "barrio")),
    _b("mode.shift", "Cambio de modo de viaje", "M9", "calibracion", "%", "Cambia el número de vehículos; no hay modelo de elección.",
       families=("acceso", "barrio")),
    _b("env.signage", "Cartel o señalética", "—", "palanca", "—", "El motor no la representa."),
    _b("env.noise", "Ruido", "—", "calibracion", "dB", "El motor no la calcula."),
    _b("env.emissions", "Emisiones", "—", "calibracion", "g", "El motor no la calcula."),
)

_BY_ID = {v.id: v for v in REGISTRY}
if len(_BY_ID) != len(REGISTRY):  # pragma: no cover - guardia de importación
    raise ValueError("ids duplicados en el registro de variables")


def variable(var_id: str) -> VariableSpec | None:
    return _BY_ID.get(var_id)


def for_family(family: str, tipo: str = "") -> tuple[VariableSpec, ...]:
    """Variables aplicables a una familia (y tipo de catálogo), activables o no."""
    return tuple(v for v in REGISTRY if family in v.families and (not v.tipos or tipo in v.tipos))


def spec_for_param(parametro: str) -> VariableSpec | None:
    """Entrada de nivel A que cubre un parámetro del catálogo, o None si no está registrado."""
    return next((v for v in REGISTRY if v.matches(parametro)), None)


# Variables que ya existían antes de los mecanismos M4 a M7: un proyecto sin tipo (demos, proyectos antiguos) y sin
# selección guardada muestra exactamente este conjunto, como antes.
LEGACY_IDS = frozenset({
    "signal.green", "signal.yellow", "signal.all_red", "signal.offset", "link.lanes", "link.service_rate",
    "link.free_speed", "demand.flow", "demand.occupancy",
})


def default_active(candidates: Sequence[VariableSpec], family: str, typed: bool) -> list[VariableSpec]:
    """Selección por defecto (sin IA ni elección manual): la receta de la familia, o la histórica si no hay tipo.

    Si el filtro dejara el panel sin variables, se muestran todas las aplicables.
    """
    chosen = [v for v in candidates if (family in v.default_for if typed else v.id in LEGACY_IDS)]
    return chosen or list(candidates)
