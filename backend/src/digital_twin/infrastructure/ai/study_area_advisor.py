"""Adaptador Inkling de StudyAreaAdvisorPort: radio y centro de la zona de estudio.

Valida la salida del modelo (radio 250-2500 m, centro a <1500 m del punto, números reales);
ante cualquier falla delega en la heurística (o en el radio nominal por tipo/tamaño).
"""

from __future__ import annotations

import asyncio
import json
import math
from typing import Any

from digital_twin.application.ai_calibration import PromptProviderPort
from digital_twin.application.areas import (
    StudyAreaAdvice,
    StudyAreaAdvisorPort,
    StudyAreaContext,
    nominal_radius,
)
from digital_twin.application.documents import TextModelPort
from digital_twin.domain.geometry import haversine_m

RADIUS_MIN_M, RADIUS_MAX_M = 250, 2500
MAX_CENTER_DISTANCE_M = 1500.0
MAX_DOC_EXTRACTS, MAX_EXTRACT_CHARS = 3, 1500
_CONF = ("alta", "media", "baja")


class NominalStudyAreaAdvisor:
    """Respaldo mínimo: radio nominal por tipo/tamaño y centro en el punto."""

    async def advise(self, ctx: StudyAreaContext) -> StudyAreaAdvice:
        return StudyAreaAdvice(
            radius_m=int(nominal_radius(ctx.tipo, ctx.tamano, None)),
            center_lat=ctx.lat, center_lon=ctx.lon,
            rationale="Radio de referencia según el tipo y tamaño de la zona.",
            source="heuristica", confidence="media",
        )


def _real(x: Any) -> float | None:
    if isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x):
        return None
    return float(x)


def parse_advice(raw: Any, ctx: StudyAreaContext) -> StudyAreaAdvice | None:
    """Valida y normaliza la respuesta del modelo; None si no es utilizable."""
    if not isinstance(raw, dict):
        return None
    radius, lat, lon = _real(raw.get("radius_m")), _real(raw.get("center_lat")), _real(raw.get("center_lon"))
    if radius is None or lat is None or lon is None:
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    if haversine_m(ctx.lat, ctx.lon, lat, lon) >= MAX_CENTER_DISTANCE_M:
        return None
    rationale = " ".join(str(raw.get("rationale") or "").split())
    if not rationale:
        return None
    conf = str(raw.get("confidence") or "").lower()
    return StudyAreaAdvice(
        radius_m=int(min(RADIUS_MAX_M, max(RADIUS_MIN_M, round(radius)))),
        center_lat=lat, center_lon=lon,
        rationale=rationale if len(rationale) <= 240 else rationale[:239].rstrip() + "…",
        source="inkling", confidence=conf if conf in _CONF else "baja",  # type: ignore[arg-type]
    )


class InklingStudyAreaAdvisor:
    def __init__(
        self,
        text_model: TextModelPort,
        prompts: PromptProviderPort,
        fallback: StudyAreaAdvisorPort | None = None,
        timeout_s: float = 25.0,
    ) -> None:
        self._model = text_model
        self._prompts = prompts
        self._fallback = fallback or NominalStudyAreaAdvisor()
        self._timeout = timeout_s

    async def advise(self, ctx: StudyAreaContext) -> StudyAreaAdvice:
        payload = {
            "tipo": ctx.tipo,
            "tamano": ctx.tamano,
            "punto": {"lat": ctx.lat, "lon": ctx.lon},
            "descripcion": ctx.descripcion_proyecto,
            "objetivo": ctx.objetivo,
            "documentos": [t[:MAX_EXTRACT_CHARS] for t in ctx.extractos_documentos[:MAX_DOC_EXTRACTS]],
            "osm": ctx.resumen_osm_preliminar,
            "radio_nominal_m": int(nominal_radius(ctx.tipo, ctx.tamano, None)),
        }
        try:
            raw = await asyncio.wait_for(
                self._model.complete_json(
                    self._prompts.get("study_area"),
                    json.dumps(payload, ensure_ascii=False, default=str),
                ),
                self._timeout,
            )
            advice = parse_advice(raw, ctx)
        except Exception:  # noqa: BLE001 - sin key, red, timeout o JSON inválido
            advice = None
        return advice or await self._fallback.advise(ctx)
