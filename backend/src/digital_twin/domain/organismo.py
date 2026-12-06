"""Organismo público chileno (registro de fuentes descargables). Puro, sin I/O."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Organismo:
    id: str
    nombre: str
    sigla: str
    ministerio: str
    dominios: tuple[str, ...]
    tipos: tuple[str, ...]
    api_url: str | None = None
    verificado: bool = False
    notas: str = ""
