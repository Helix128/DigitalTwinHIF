"""Proyecto: caso base + propuestas guardadas + corridas + documentos. Puro, sin I/O."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Literal

from digital_twin.domain.errors import AssumptionOverrideNotFoundError, DomainValidationError
from digital_twin.domain.models import ProposalPatch

ProjectKind = Literal["template", "demo", "user"]
ProposalOrigin = Literal["manual", "ia", "caso", "optimizador"]

ProjectMode = Literal["existente", "planificar"]

PROJECT_KINDS = ("template", "demo", "user")
PROJECT_MODES = ("existente", "planificar")
# Familias de proyecto según el mecanismo vial dominante (cruce con semáforo, acceso a un recinto, tramo, barrio).
BASE_TIPOS = ("cruce", "acceso", "corredor", "barrio")
PROPOSAL_ORIGINS = ("manual", "ia", "caso", "optimizador")


@dataclass(frozen=True)
class Location:
    lat: float
    lon: float
    address: str = ""
    comuna: str = ""

    def __post_init__(self) -> None:
        if not (-90 <= self.lat <= 90 and -180 <= self.lon <= 180):
            raise DomainValidationError("Ubicación fuera de rango (lat/lon)")


@dataclass(frozen=True)
class SavedProposal:
    label: str
    created_at: str  # ISO-8601 UTC
    origin: ProposalOrigin
    patch: ProposalPatch


@dataclass(frozen=True)
class RunSummary:
    """Resumen de una comparación guardada (métricas clave, no la corrida completa)."""

    id: str
    created_at: str
    proposal_ref: str  # id del ProposalPatch comparado
    metrics: dict[str, float] = field(default_factory=dict)
    label: str = ""


@dataclass(frozen=True)
class DocumentRef:
    title: str
    url: str
    source: str
    fetched_at: str
    status: str = "publicado"


@dataclass(frozen=True)
class AssumptionOverride:
    """Valor de entrada del caso base reemplazado (p. ej. propuesto por IA y confirmado por un humano).

    `citas` usa cadenas canónicas: `doc:<doc_id>#p<N>`, `osm:<tag>`, `url:<url>`.
    """

    parametro: str
    valor: float
    unidad: str = ""
    status: str = "supuesto"  # publicado | supuesto
    razonamiento: str = ""
    citas: tuple[str, ...] = ()
    confianza: str = "baja"
    source: str = "ia"  # ia | manual
    confirmed_by: str = "humano"
    applied_at: str = ""


@dataclass(frozen=True)
class ActiveVariable:
    """Variable del registro (`domain.variables`) activa en el proyecto, con el porqué."""

    id: str
    reason: str = ""
    citas: tuple[str, ...] = ()


@dataclass(frozen=True)
class VariableSelection:
    """Conjunto de variables activas, guardado en el proyecto: base y propuesta usan el mismo y no se re-pregunta a la IA."""

    active: tuple[ActiveVariable, ...]
    source: str = "heuristica"  # heuristica | inkling | manual
    model: str = ""
    selected_at: str = ""

    @property
    def ids(self) -> frozenset[str]:
        return frozenset(a.id for a in self.active)


@dataclass(frozen=True)
class Project:
    id: str
    name: str
    kind: ProjectKind
    base_case_id: str
    created_at: str
    updated_at: str
    description: str = ""
    saved_proposals: tuple[SavedProposal, ...] = ()
    runs: tuple[RunSummary, ...] = ()
    documents: tuple[DocumentRef, ...] = ()
    notes: str = ""
    location: Location | None = None
    mode: ProjectMode = "existente"
    assumption_overrides: tuple[AssumptionOverride, ...] = ()
    # Tipo de proyecto: id del catálogo (o etiqueta libre) y su familia. Vacío = sin tipo declarado.
    tipo: str = ""
    base_tipo: str = ""
    # None = sin selección guardada: el panel muestra todas las variables aplicables (comportamiento previo).
    variable_selection: VariableSelection | None = None

    def __post_init__(self) -> None:
        if self.base_tipo and self.base_tipo not in BASE_TIPOS:
            raise DomainValidationError(f"base_tipo inválido: {self.base_tipo!r}")
        if self.mode not in PROJECT_MODES:
            raise DomainValidationError(f"mode inválido: {self.mode!r}")
        if self.kind not in PROJECT_KINDS:
            raise DomainValidationError(f"kind inválido: {self.kind!r}")
        if not self.name.strip():
            raise DomainValidationError("El nombre del proyecto no puede estar vacío")
        if not self.base_case_id:
            raise DomainValidationError("base_case_id es obligatorio")

    @property
    def editable(self) -> bool:
        return self.kind == "user"

    def _require_editable(self) -> None:
        if not self.editable:
            raise DomainValidationError(
                f"Proyecto '{self.id}' ({self.kind}) es de solo lectura; duplícalo para editar"
            )

    def renamed(self, name: str, now: str) -> Project:
        self._require_editable()
        if not name.strip():
            raise DomainValidationError("El nombre del proyecto no puede estar vacío")
        return replace(self, name=name.strip(), updated_at=now)

    def with_notes(self, notes: str, now: str) -> Project:
        self._require_editable()
        return replace(self, notes=notes, updated_at=now)

    def with_tipo(self, tipo: str, base_tipo: str, now: str) -> Project:
        self._require_editable()
        if base_tipo not in BASE_TIPOS:
            raise DomainValidationError(f"base_tipo inválido: {base_tipo!r}")
        return replace(self, tipo=tipo.strip()[:60], base_tipo=base_tipo, updated_at=now)

    def with_variable_selection(self, selection: VariableSelection, now: str) -> Project:
        self._require_editable()
        return replace(self, variable_selection=selection, updated_at=now)

    def with_proposal(self, proposal: SavedProposal, now: str) -> Project:
        self._require_editable()
        if proposal.origin not in PROPOSAL_ORIGINS:
            raise DomainValidationError(f"origen inválido: {proposal.origin!r}")
        if not proposal.label.strip():
            raise DomainValidationError("La propuesta necesita una etiqueta")
        return replace(self, saved_proposals=(*self.saved_proposals, proposal), updated_at=now)

    def with_run(self, run: RunSummary, now: str) -> Project:
        self._require_editable()
        return replace(self, runs=(*self.runs, run), updated_at=now)

    def without_assumption_override(self, parametro: str, now: str) -> Project:
        """Quita el ajuste de `parametro`; el parámetro vuelve al valor del caso base. Falla si no estaba aplicado."""
        self._require_editable()
        kept = tuple(o for o in self.assumption_overrides if o.parametro != parametro)
        if len(kept) == len(self.assumption_overrides):
            raise AssumptionOverrideNotFoundError(f"El ajuste '{parametro}' no está aplicado en este proyecto")
        return replace(self, assumption_overrides=kept, updated_at=now)

    def with_assumption_overrides(
        self, overrides: tuple[AssumptionOverride, ...], now: str
    ) -> Project:
        """Fusiona por `parametro` (los nuevos reemplazan a los previos)."""
        self._require_editable()
        merged = {o.parametro: o for o in self.assumption_overrides}
        merged.update({o.parametro: o for o in overrides})
        return replace(self, assumption_overrides=tuple(merged.values()), updated_at=now)
