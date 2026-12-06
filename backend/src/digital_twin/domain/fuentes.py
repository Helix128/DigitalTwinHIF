"""Fuente web oficial que Firecrawl puede leer (catálogo de `backend/data/fuentes_firecrawl.json`). Puro, sin I/O."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Semilla:
    url: str
    descripcion: str


@dataclass(frozen=True)
class FuenteWeb:
    id: str
    necesidad: str  # transporte | normativa | censo | salud | educacion | aire
    organismo_id: str  # organismo verificado del registro que la publica
    nombre: str
    dominios: tuple[str, ...]
    datos: str
    semillas: tuple[Semilla, ...] = ()
    # Endpoints de Croma que cubren la necesidad. Vacío = Croma no la cubre y Firecrawl entra directo.
    croma_prefijos: tuple[str, ...] = ()
    estatus: str = "publicado"
