"""Documentos fuente y borrador de proyecto con citas (dominio puro)."""

from __future__ import annotations

from dataclasses import dataclass

DOCUMENT_SOURCES = ("mop", "sea", "diario_oficial", "municipal", "croma", "upload", "organismo")
STATUS_PUBLICADO = "publicado"
STATUS_SUPUESTO = "supuesto"


@dataclass(frozen=True)
class SourceDocument:
    id: str
    title: str
    url: str
    organismo: str
    source: str  # mop | sea | diario_oficial | municipal | croma | upload
    fetched_at: str  # ISO 8601 UTC
    status: str  # publicado | supuesto
    sha256: str
    pages: int = 0
    content_type: str = ""


@dataclass(frozen=True)
class DocumentExtract:
    """Texto OCR por página (página 1 = índice 0)."""

    doc_id: str
    pages: tuple[str, ...]
    ocr_model: str = ""


@dataclass(frozen=True)
class Citation:
    doc_id: str
    page: int  # 1-based


@dataclass(frozen=True)
class CitedValue:
    value: str
    citation: Citation | None
    status: str  # publicado (citado y verificado) | supuesto


@dataclass(frozen=True)
class ProjectDraft:
    nombre: CitedValue | None = None
    ubicacion: CitedValue | None = None
    comuna: CitedValue | None = None
    rango_horario: CitedValue | None = None
    horizonte: CitedValue | None = None
    accesos: tuple[CitedValue, ...] = ()  # accesos/intersecciones mencionadas
    pistas: tuple[CitedValue, ...] = ()
    fases_semaforo: tuple[CitedValue, ...] = ()
    demanda: tuple[CitedValue, ...] = ()
    mitigaciones: tuple[CitedValue, ...] = ()
    supuestos_clave: tuple[CitedValue, ...] = ()
    costos: tuple[CitedValue, ...] = ()
    confirmed_by_human: bool = False
