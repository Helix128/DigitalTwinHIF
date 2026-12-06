"""Perfiles de extracción por familia de proyecto.

El sistema (no el usuario) arma las instrucciones de extracción: clasifica el tipo de proyecto
(tipo elegido > IA > heurística por palabras clave), aplica el perfil de la familia y admite
focos extra que la IA detecta en el documento. Nada de esto calcula métricas: todo lo extraído
queda como `supuesto` hasta verificar contra el documento citado.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any

# Orígenes de la clasificación (se muestran al usuario).
ORIGEN_USUARIO = "usuario"
ORIGEN_IA = "ia"
ORIGEN_HEURISTICA = "heuristica"

MAX_FOCOS_IA = 5
MAX_FOCO_CHARS = 160
MAX_TIPO_CHARS = 80


@dataclass(frozen=True)
class ExtractionProfile:
    id: str
    label: str
    base_tipo: str  # cruce | acceso | corredor | barrio
    keywords: tuple[str, ...]
    catalog_ids: tuple[str, ...]  # tipos del catálogo del frontend que usan este perfil
    punta: str  # franja horaria / punta relevante del tipo
    horizonte: str
    demanda: str
    focos: tuple[str, ...]  # qué buscar además de lo común


COMMON_FOCOS = (
    "ubicación exacta (dirección o tramo) y comuna",
    "costo o inversión (UF, MUSD, presupuesto)",
    "accesos, pistas y semáforos descritos",
    "mitigaciones o medidas exigidas",
    "supuestos clave declarados por el estudio",
)

PROFILES: tuple[ExtractionProfile, ...] = (
    ExtractionProfile(
        "vial_urbano", "Vialidad urbana o intersección", "cruce",
        ("interseccion", "semaforo", "rotonda", "paso bajo", "paso desnivel", "ciclovia", "ensanche", "calzada",
         "pistas", "eistu", "cruce", "viaducto", "puente"),
        ("cruce_semaforizado", "rotonda", "ciclovia", "cambio_sentido", "ensanche", "paso_desnivel", "cierre_obra"),
        "hora punta mañana y tarde de día hábil",
        "año de puesta en servicio y año de evaluación",
        "flujos por movimiento (veh/h), reparto modal y velocidad",
        ("fases y tiempos de verde por semáforo", "nº de pistas por aproximación", "largos de cola y niveles de servicio",
         "tránsito de buses y ciclistas en el tramo"),
    ),
    ExtractionProfile(
        "autopista", "Autopista o concesión vial", "corredor",
        ("autopista", "concesion", "ruta ", "peaje", "enlace", "costanera norte", "vespucio", "autovia", "mop"),
        ("autopista",),
        "hora punta día hábil y flujo de fin de semana o temporada",
        "plazo de la concesión y año de evaluación",
        "tránsito medio diario (TMDA) y flujos punta por tramo",
        ("enlaces y puntos de entrada o salida", "tarifas o peajes", "capacidad por tramo (veh/h)",
         "niveles de servicio proyectados", "obras de ampliación comprometidas"),
    ),
    ExtractionProfile(
        "transporte_publico", "Corredor o infraestructura de buses", "corredor",
        ("corredor de buses", "paradero", "red movilidad", "transantiago", "solo bus", "pista solo bus",
         "terminal de buses", "transporte publico", "buses"),
        ("paradero", "corredor_buses", "terminal"),
        "hora punta mañana y tarde con máxima carga de pasajeros",
        "año de operación y año de evaluación",
        "frecuencia de buses, pasajeros por hora y sentido de mayor carga",
        ("servicios y recorridos que usan el tramo", "paradas y su capacidad", "prioridad al bus o pistas exclusivas",
         "tiempos de viaje antes y después"),
    ),
    ExtractionProfile(
        "ferroviario", "Metro, tren o estación", "barrio",
        ("metro", "ferroviario", "tren ", "efe ", "estacion", "intermodal", "linea de metro", "tranvia"),
        ("estacion_metro",),
        "hora punta de llegada y salida de pasajeros",
        "año de apertura y año de evaluación",
        "pasajeros por hora en estación, transbordos y buses alimentadores",
        ("accesos peatonales y vehiculares de la estación", "buses alimentadores y paraderos",
         "estacionamientos o bicicletas asociados", "frecuencia de trenes"),
    ),
    ExtractionProfile(
        "aeropuerto", "Aeropuerto", "barrio",
        ("aeropuerto", "aerodromo", "terminal aereo", "pista de aterrizaje", "vuelos", "pasajeros aereos", "aeroportuario"),
        ("aeropuerto",),
        "picos por bloques de vuelos (salidas y llegadas) y accesos o estacionamientos asociados",
        "año de ampliación y años de proyección de pasajeros",
        "pasajeros anuales, operaciones de vuelos y viajes generados a los accesos",
        ("accesos vial al terminal y su capacidad", "estacionamientos, curbs de embarque y taxis o buses",
         "carga y camiones de servicio", "proyección de pasajeros por etapa de ampliación"),
    ),
    ExtractionProfile(
        "puerto", "Puerto o terminal de carga", "acceso",
        ("puerto", "portuario", "muelle", "terminal maritimo", "contenedores", "camiones", "carga", "bodega", "logistic", "centro de distribucion"),
        ("puerto", "bodega_logistica", "centro_distribucion"),
        "ventanas de arribo de naves y peak de camiones",
        "etapas de ampliación y año de evaluación",
        "camiones por hora y por día, TEU o carga anual",
        ("accesos de camiones y zona de espera", "horarios de ingreso y salida de camiones",
         "rutas de conexión con autopistas", "porcentaje de vehículos pesados"),
    ),
    ExtractionProfile(
        "salud", "Hospital o equipamiento de salud", "acceso",
        ("hospital", "clinica", "cesfam", "urgencia", "ambulancia", "salud", "consultorio", "sapu"),
        ("hospital", "clinica", "cesfam"),
        "cambios de turno y pico de consultas ambulatorias; acceso de emergencias",
        "año de entrada en operación y etapas",
        "viajes de funcionarios, pacientes, visitas y ambulancias; camas o consultas",
        ("acceso de urgencias y ambulancias separado", "estacionamientos para funcionarios y visitas",
         "cambios de turno", "paraderos y accesos peatonales"),
    ),
    ExtractionProfile(
        "inmobiliario_comercial", "Proyecto inmobiliario o comercial (EISTU/IMIV)", "acceso",
        ("mall", "centro comercial", "supermercado", "edificio", "inmobiliari", "viviendas", "departamentos",
         "oficinas", "imiv", "eistu", "condominio", "loteo", "comercial", "estacionamientos", "torre", "strip center", "galeria", "local con estacionamiento"),
        ("mall", "supermercado", "strip_center", "local_estacionamiento", "condominio", "edificio_altura",
         "loteo", "oficinas"),
        "punta tarde de día hábil y punta de fin de semana (sábado o domingo)",
        "año de puesta en marcha y horizonte de evaluación (ej.: +5 años)",
        "viajes generados por m² o unidad, ocupación y distribución horaria",
        ("accesos y salidas de estacionamiento con su capacidad", "nº de estacionamientos", "tasa de generación de viajes",
         "supuestos de ocupación o fase de la obra", "mitigaciones viales comprometidas (pistas, semáforos)"),
    ),
    ExtractionProfile(
        "eventos_equipamiento", "Estadio, evento o equipamiento masivo", "barrio",
        ("estadio", "concierto", "evento", "feria", "parque", "colegio", "universidad", "recinto deportivo", "jardin infantil", "escuela", "liceo"),
        ("estadio_evento", "feria", "parque", "colegio", "universidad", "jardin_infantil", "recinto_deportivo"),
        "ventanas de entrada y salida masiva (inicio y término del evento o jornada)",
        "año de evaluación o temporada",
        "asistentes o usuarios y modo de llegada",
        ("plan de salida masiva", "estacionamientos y paraderos cercanos", "cortes de calle durante el evento"),
    ),
    ExtractionProfile(
        "generico", "Proyecto general", "acceso",
        (),
        (),
        "hora punta mañana y tarde relevante para el proyecto",
        "horizonte o plazo de evaluación",
        "flujos, generación de viajes o demanda declarada",
        (),
    ),
)

_BY_ID = {p.id: p for p in PROFILES}
_BY_CATALOG: dict[str, str] = {c: p.id for p in PROFILES for c in p.catalog_ids}
GENERIC = _BY_ID["generico"]


def profile_ids() -> tuple[str, ...]:
    return tuple(p.id for p in PROFILES)


def get_profile(profile_id: str | None) -> ExtractionProfile:
    return _BY_ID.get(profile_id or "", GENERIC)


def _norm(text: str) -> str:
    t = unicodedata.normalize("NFD", text or "")
    return re.sub(r"\s+", " ", "".join(c for c in t if not unicodedata.combining(c)).lower()).strip()


def classify_heuristic(text: str, *, title: str = "") -> ExtractionProfile:
    """Puntúa palabras clave; el título pesa el triple. Sin coincidencias → genérico."""
    body, head = _norm(text), _norm(title)
    best, best_score = GENERIC, 0
    for p in PROFILES:
        score = sum(3 * head.count(k) + min(body.count(k), 5) for k in p.keywords)
        if score > best_score:
            best, best_score = p, score
    return best


def profile_from_type(tipo: str) -> ExtractionProfile | None:
    """Perfil para un tipo ya elegido por el usuario (id de catálogo o etiqueta libre)."""
    key = (tipo or "").strip()
    if not key:
        return None
    if key in _BY_CATALOG:
        return _BY_ID[_BY_CATALOG[key]]
    found = classify_heuristic(key)
    return found if found is not GENERIC else GENERIC


@dataclass(frozen=True)
class ExtractionPlan:
    profile: ExtractionProfile
    tipo_label: str  # tipo mostrado al usuario (puede salir del catálogo, ej. «Aeropuerto»)
    origen: str
    focos_ia: tuple[str, ...] = ()

    @property
    def reglas(self) -> tuple[str, ...]:
        p = self.profile
        return (
            f"Punta: {p.punta}",
            f"Horizonte: {p.horizonte}",
            f"Demanda: {p.demanda}",
            *p.focos,
            *self.focos_ia,
        )


CLASSIFY_SYSTEM = (
    "Clasificas el tipo de un proyecto de infraestructura o desarrollo urbano chileno a partir de extractos de sus "
    "documentos. No calcules nada. Responde SOLO JSON: {\"perfil\": <id>, \"tipo\": <nombre corto libre, ej. Aeropuerto>, "
    "\"focos\": [<hasta 5 datos específicos que este documento parece contener y conviene extraer>]}. "
    f"`perfil` debe ser uno de: {', '.join(profile_ids())}."
)


def clean_ai_classification(raw: Any) -> tuple[ExtractionProfile, str, tuple[str, ...]] | None:
    """Valida la respuesta de la IA; descarta perfiles desconocidos. Nunca confía en el texto libre."""
    if not isinstance(raw, dict):
        return None
    pid = str(raw.get("perfil") or "").strip()
    if pid not in _BY_ID:
        return None
    tipo = re.sub(r"\s+", " ", str(raw.get("tipo") or "")).strip()[:MAX_TIPO_CHARS]
    focos_raw = raw.get("focos") if isinstance(raw.get("focos"), list) else []
    focos = tuple(
        dict.fromkeys(
            re.sub(r"\s+", " ", f).strip()[:MAX_FOCO_CHARS]
            for f in focos_raw
            if isinstance(f, str) and f.strip()
        )
    )[:MAX_FOCOS_IA]
    profile = _BY_ID[pid]
    return profile, tipo or profile.label, focos


def build_instructions(plan: ExtractionPlan, user_hint: str = "") -> str:
    """Instrucciones finales para el extractor: las arma el sistema."""
    p = plan.profile
    lines = [
        f"Tipo de proyecto: {plan.tipo_label} (perfil «{p.label}»).",
        f"Rango horario: busca la franja y la punta relevante de este tipo ({p.punta}); cita la página.",
        f"Horizonte: {p.horizonte}.",
        f"Demanda o generación de viajes: {p.demanda}.",
        "Además busca, con cita por página: " + "; ".join((*COMMON_FOCOS, *p.focos, *plan.focos_ia)) + ".",
        "No calcules ni estimes cifras: extrae solo lo que el documento dice. Todo dato queda como supuesto hasta verificarlo.",
    ]
    if user_hint.strip():
        lines.append(f"Nota adicional: {user_hint.strip()[:500]}")
    return "\n".join(lines)
