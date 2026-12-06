"""Regla determinista «¿avanzo, rediseño o pido un estudio?» para el desarrollador inmobiliario.

Prioridad: (a) ENCARGAR_ESTUDIO > (b) REDISENAR > (c) AVANZAR sujeto a condicionantes.
Todos los umbrales son supuestos editables. El resultado es una orientación según los supuestos,
nunca una medida aprobada ni una autorización.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass
from enum import StrEnum
from typing import Sequence

from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import EvidenceStatus, RegulatoryMilestone, VpnRangeComparison

DEFAULT_REDESIGN_LOSS_PCT = 10.0
DEFAULT_CRITICAL_GAP_KEYWORDS: tuple[str, ...] = ("aforo", "semaf")  # raíz: semáforo, semafórica; sin "vigencia" (coincide con fechas de caché)


class DeveloperDecision(StrEnum):
    AVANZAR = "avanzar"
    REDISENAR = "redisenar"
    ENCARGAR_ESTUDIO = "encargar_estudio"


@dataclass(frozen=True)
class DecisionThresholds:
    """Umbrales de la regla; todos de estatus `supuesto`."""

    redesign_loss_pct: float = DEFAULT_REDESIGN_LOSS_PCT
    critical_gap_keywords: tuple[str, ...] = DEFAULT_CRITICAL_GAP_KEYWORDS
    status: EvidenceStatus = EvidenceStatus.SUPUESTO

    def __post_init__(self) -> None:
        if self.redesign_loss_pct < 0:
            raise DomainValidationError("redesign_loss_pct debe ser >= 0")


@dataclass(frozen=True)
class Condicionante:
    id: str
    proyecto: str
    autoridad: str
    resolucion: str
    estado: str
    pendiente: str
    fuente_url: str


@dataclass(frozen=True)
class Brecha:
    texto: str
    cambia_decision: bool


@dataclass(frozen=True)
class DeveloperDecisionResult:
    decision: DeveloperDecision
    titular: str
    razones: tuple[tuple[str, EvidenceStatus], ...]
    brechas: tuple[Brecha, ...]
    condicionantes: tuple[Condicionante, ...]
    umbrales: DecisionThresholds


def _fold(text: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", text.casefold()) if unicodedata.category(c) != "Mn"
    )


def _is_critical(gap: str, keywords: Sequence[str]) -> bool:
    folded = _fold(gap)
    return any(k.strip() and _fold(k) in folded for k in keywords)


def worst_loss_musd(vpn: VpnRangeComparison) -> float:
    """Pérdida del peor caso de Δ VPN (>= 0); un Δ positivo no es pérdida."""
    return max(0.0, -min(vpn.delta_npv_low_musd, vpn.delta_npv_mid_musd, vpn.delta_npv_high_musd))


def _num(x: float) -> str:
    return f"{x:,.2f}".replace(",", " ")


def _condicionantes(milestones: Sequence[RegulatoryMilestone]) -> tuple[Condicionante, ...]:
    return tuple(
        Condicionante(
            id=m.id, proyecto=m.project_name, autoridad=m.authority, resolucion=m.resolution_ref,
            estado=m.status, pendiente=m.pending_condition, fuente_url=m.source_url,
        )
        for m in milestones
        if (m.pending_condition or "").strip()
    )


def decide(
    vpn: VpnRangeComparison | None,
    milestones: Sequence[RegulatoryMilestone],
    data_gaps: Sequence[str],
    spillover: bool | None,
    thresholds: DecisionThresholds | None = None,
) -> DeveloperDecisionResult:
    th = thresholds or DecisionThresholds()
    conds = _condicionantes(milestones)
    gap_flags = [(g, _is_critical(g, th.critical_gap_keywords)) for g in data_gaps]
    critical = [g for g, c in gap_flags if c]
    brechas: list[Brecha] = [Brecha(g, c) for g, c in gap_flags]
    if vpn is None:
        brechas.append(Brecha("No hay cálculo de VPN con los supuestos financieros.", True))
    if spillover is None:
        brechas.append(Brecha("No se ha indicado si la fila se traslada a otro tramo.", True))

    razones: list[tuple[str, EvidenceStatus]] = []
    if vpn is None or critical or spillover is None:
        decision = DeveloperDecision.ENCARGAR_ESTUDIO
        titular = "Según los supuestos, conviene encargar un estudio antes de decidir."
        if vpn is None:
            razones.append(("Falta el VPN: no se puede medir el costo del atraso.", EvidenceStatus.SUPUESTO))
        for g in critical:
            razones.append((f"Brecha crítica de datos: {g}", EvidenceStatus.SUPUESTO))
        if spillover is None:
            razones.append(("Falta saber si la fila se traslada a otro tramo.", EvidenceStatus.SUPUESTO))
    else:
        loss = worst_loss_musd(vpn)
        base = abs(vpn.base_npv_musd)
        limit = base * th.redesign_loss_pct / 100.0
        over = loss > limit
        pct = (loss / base * 100.0) if base > 0 else None
        loss_txt = (
            f"Peor caso de Δ VPN: pérdida de {_num(loss)} {vpn.currency}"
            + (f", {_num(pct)} % del VPN base" if pct is not None else "")
            + f"; umbral {_num(th.redesign_loss_pct)} %."
        )
        if spillover or over:
            decision = DeveloperDecision.REDISENAR
            titular = "Según los supuestos, conviene rediseñar antes de seguir."
            if spillover:
                razones.append(("La fila se traslada a otro tramo en la simulación.", EvidenceStatus.ESTIMADO))
            if over:
                razones.append((loss_txt, vpn.data_status))
        else:
            decision = DeveloperDecision.AVANZAR
            titular = "Según los supuestos, conviene avanzar, sujeto a condicionantes."
            razones.append(("La fila no se traslada a otro tramo en la simulación.", EvidenceStatus.ESTIMADO))
            razones.append((loss_txt, vpn.data_status))
            if conds:
                razones.append((f"Quedan {len(conds)} condicionantes pendientes.", EvidenceStatus.PUBLICADO))
    return DeveloperDecisionResult(
        decision=decision, titular=titular, razones=tuple(razones), brechas=tuple(brechas),
        condicionantes=conds, umbrales=th,
    )
