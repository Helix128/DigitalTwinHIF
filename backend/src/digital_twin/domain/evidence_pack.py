"""Paquete de evidencia pública recopilado por la IA (dominio puro)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

PACK_STATUSES = ("publicado", "observado", "supuesto")


@dataclass(frozen=True)
class EvidenceItem:
    titulo: str
    organismo: str
    url: str
    fecha: str
    tipo: str
    status: str  # publicado | observado | supuesto
    extracto: str  # <= 400 caracteres
    doc_id: str | None = None


@dataclass(frozen=True)
class EvidencePack:
    id: str
    created_at: str
    project_id: str | None
    case_id: str | None
    items: tuple[EvidenceItem, ...] = ()
    no_encontrado: tuple[str, ...] = ()
    traza: tuple[dict[str, Any], ...] = ()
    pipeline: dict[str, Any] = field(default_factory=dict)
    resumen: str = ""
    advertencias: tuple[str, ...] = ()
