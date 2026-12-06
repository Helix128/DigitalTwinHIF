"""Interpretación de intención del proyecto: opciones sugeridas a partir de texto libre.

La IA solo clasifica texto (nunca calcula métricas). Todo se valida contra el catálogo y
hay respaldo local por palabras clave si el modelo falla o se demora.
"""

from __future__ import annotations

import asyncio
import json
import unicodedata
from collections import OrderedDict
from dataclasses import dataclass
from typing import Any

from digital_twin.application.documents import TextModelPort
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.project import BASE_TIPOS

MAX_TEXT = 300
MIN_TEXT = 3

# (id, label, base_tipo, palabras clave). Contrato sincronizado con
# frontend/src/application/projectTypes.ts (verificado por backend/tests/test_project_types_parity.py).
CATALOG: tuple[tuple[str, str, str, tuple[str, ...]], ...] = (
    ("mall", "Mall o centro comercial", "acceso", ("mall", "centro comercial", "costanera", "tienda")),
    ("supermercado", "Supermercado", "acceso", ("supermercado", "lider", "jumbo", "unimarc")),
    ("strip_center", "Strip center", "acceso", ("strip", "galeria", "locales")),
    ("local_estacionamiento", "Local con estacionamiento", "acceso", ("local", "estacionamiento", "restaurante", "farmacia")),
    ("hospital", "Hospital", "acceso", ("hospital", "urgencia")),
    ("clinica", "Clínica", "acceso", ("clinica", "centro medico")),
    ("cesfam", "CESFAM o consultorio", "acceso", ("cesfam", "consultorio", "posta")),
    ("colegio", "Colegio", "acceso", ("colegio", "escuela", "liceo")),
    ("universidad", "Universidad o instituto", "barrio", ("universidad", "campus", "instituto")),
    ("jardin_infantil", "Jardín infantil", "acceso", ("jardin", "sala cuna")),
    ("condominio", "Condominio", "acceso", ("condominio", "parcela")),
    ("edificio_altura", "Edificio en altura", "acceso", ("edificio", "altura", "torre", "departamentos")),
    ("loteo", "Loteo o barrio nuevo", "barrio", ("loteo", "urbanizacion", "poblacion")),
    ("oficinas", "Edificio de oficinas", "acceso", ("oficina", "oficinas", "corporativo")),
    ("paradero", "Paradero de buses", "acceso", ("paradero", "parada", "bus")),
    ("corredor_buses", "Corredor de buses", "corredor", ("corredor", "pista solo bus", "transantiago", "red movilidad")),
    ("estacion_metro", "Estación de Metro o tren", "barrio", ("metro", "estacion", "tren", "efe")),
    ("terminal", "Terminal de buses", "acceso", ("terminal", "interurbano")),
    ("cruce_semaforizado", "Cruce con semáforo", "cruce", ("cruce", "semaforo", "interseccion", "esquina")),
    ("rotonda", "Rotonda", "cruce", ("rotonda", "rotatoria")),
    ("ciclovia", "Ciclovía", "corredor", ("ciclovia", "bicicleta", "ciclo")),
    ("cambio_sentido", "Cambio de sentido de calle", "corredor", ("sentido", "unidireccional", "doble via")),
    ("ensanche", "Ensanche de calzada", "corredor", ("ensanche", "pista adicional", "ampliacion")),
    ("paso_desnivel", "Puente o paso bajo nivel", "cruce", ("puente", "paso bajo", "desnivel", "viaducto")),
    ("cierre_obra", "Cierre temporal por obra", "corredor", ("cierre", "obra", "desvio")),
    ("estadio_evento", "Estadio o concierto", "barrio", ("estadio", "concierto", "partido", "evento")),
    ("feria", "Feria o mercado", "corredor", ("feria", "mercado", "vega")),
    ("bodega_logistica", "Bodega o logística", "acceso", ("bodega", "camiones", "carga")),
    ("centro_distribucion", "Centro de distribución", "acceso", ("distribucion", "cd ", "logistico")),
    ("parque", "Parque", "barrio", ("parque", "plaza")),
    ("recinto_deportivo", "Recinto deportivo", "acceso", ("gimnasio", "deportivo", "cancha")),
    ("aeropuerto", "Aeropuerto", "barrio", ("aeropuerto", "aerodromo", "terminal aereo", "vuelos")),
    ("puerto", "Puerto o terminal de carga", "acceso", ("puerto", "portuario", "muelle", "contenedores")),
    ("autopista", "Autopista o concesión vial", "corredor", ("autopista", "concesion", "peaje", "ruta")),
)
_BY_ID = {c[0]: c for c in CATALOG}


def base_tipo_of(tipo_id: str | None) -> str | None:
    """Familia del tipo de catálogo, o None si el id no es del catálogo."""
    c = _BY_ID.get((tipo_id or "").strip())
    return c[2] if c else None


def normalize(text: str) -> str:
    t = unicodedata.normalize("NFD", text.lower())
    return " ".join("".join(ch for ch in t if unicodedata.category(ch) != "Mn").split())


@dataclass(frozen=True)
class IntentOption:
    label: str
    descripcion: str
    base_tipo: str
    tipo_catalogo_id: str | None
    confianza: float


def local_options(text: str) -> list[IntentOption]:
    """Respaldo: puntaje por palabras clave del catálogo; siempre devuelve al menos una opción."""
    n = " " + normalize(text) + " "
    scored: list[tuple[int, tuple[str, str, str, tuple[str, ...]]]] = []
    for c in CATALOG:
        s = sum(len(normalize(k)) for k in (c[1], *c[3]) if normalize(k) in n)
        if s:
            scored.append((s, c))
    scored.sort(key=lambda x: -x[0])
    out = [
        IntentOption(c[1], f"Zona tipo {c[2]} para estudiar este lugar.", c[2], c[0], 0.4)
        for _, c in scored[:3]
    ]
    return out or [IntentOption("Proyecto personalizado", "Se usa tu descripción como está.", "acceso", None, 0.2)]


def validate_options(raw: Any) -> list[IntentOption]:
    items = raw.get("opciones") if isinstance(raw, dict) else None
    out: list[IntentOption] = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        cid = it.get("tipo_catalogo_id")
        cid = cid if isinstance(cid, str) and cid in _BY_ID else None
        bt = it.get("base_tipo")
        if bt not in BASE_TIPOS:
            bt = _BY_ID[cid][2] if cid else None
        label = " ".join(str(it.get("label") or "").split())[:40]
        if not bt or not label:
            continue
        desc = " ".join(str(it.get("descripcion") or "").split())[:90]
        try:
            conf = min(1.0, max(0.0, float(it.get("confianza"))))
        except (TypeError, ValueError):
            conf = 0.5
        out.append(IntentOption(label, desc, bt, cid, conf))
    return out[:3]


class IntentUseCase:
    def __init__(self, text_model: TextModelPort, system_prompt: str, timeout_s: float = 6.0, cache_size: int = 256) -> None:
        self._model, self._system, self._timeout = text_model, system_prompt, timeout_s
        self._cache: OrderedDict[str, tuple[list[IntentOption], bool]] = OrderedDict()
        self._size = cache_size

    async def execute(self, texto: str) -> tuple[list[IntentOption], bool]:
        """(opciones, usó_modelo). Cae al respaldo local si el modelo falla, tarda o devuelve basura."""
        t = " ".join(texto.split())
        if len(t) < MIN_TEXT:
            raise DomainValidationError("Escribe al menos 3 letras para sugerir tipos de proyecto.")
        t = t[:MAX_TEXT]
        key = normalize(t)
        if key in self._cache:
            self._cache.move_to_end(key)
            return self._cache[key]
        catalog = [{"id": c[0], "label": c[1], "base_tipo": c[2]} for c in CATALOG]
        user = json.dumps({"texto": t, "catalogo": catalog}, ensure_ascii=False)
        used, opts = True, []
        try:
            opts = validate_options(await asyncio.wait_for(self._model.complete_json(self._system, user), self._timeout))
        except Exception:  # noqa: BLE001
            used = False
        if not opts:
            opts, used = local_options(t), False
        self._cache[key] = (opts, used)
        while len(self._cache) > self._size:
            self._cache.popitem(last=False)
        return opts, used
