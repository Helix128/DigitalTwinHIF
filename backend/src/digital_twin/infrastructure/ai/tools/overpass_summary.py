"""Resumen Overpass para el agente: reusa OverpassAreaSource (espejos, resumen barato)."""

from __future__ import annotations

import asyncio
from typing import Any

from digital_twin.infrastructure.areas.overpass_area_source import OverpassAreaSource


class OverpassSummaryAdapter:
    def __init__(self, source: OverpassAreaSource) -> None:
        self._source = source

    async def summarize(self, lat: float, lon: float, radius_m: float) -> dict[str, Any]:
        return await asyncio.to_thread(self._source.summarize, lat, lon, radius_m)
