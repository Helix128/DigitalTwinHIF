"""Ruta de la decisión del desarrollador inmobiliario: ¿avanzo, rediseño o pido un estudio?"""

from __future__ import annotations

from dataclasses import asdict

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from digital_twin.application.developer_decision import DecideDeveloperUseCase
from digital_twin.application.use_cases import CalculateDelayVpnUseCase
from digital_twin.domain.developer_decision import DecisionThresholds
from digital_twin.domain.errors import CaseNotFoundError, DomainValidationError
from digital_twin.domain.models import FinancialAssumptions
from digital_twin.infrastructure.finance.vpn_calculator import DeterministicVpnCalculator
from digital_twin.interfaces.http import dependencies
from digital_twin.interfaces.http.schemas import DelayVpnRequestDTO

router = APIRouter(tags=["developer"])


class ThresholdsDTO(BaseModel):
    redesign_loss_pct: float = Field(ge=0)


class DeveloperDecisionRequestDTO(BaseModel):
    case_id: str
    vpn: DelayVpnRequestDTO | None = None
    spillover: bool | None = None
    umbrales: ThresholdsDTO | None = None


@router.post("/api/developer/decision")
def developer_decision(req: DeveloperDecisionRequestDTO) -> dict:
    uc = DecideDeveloperUseCase(
        case_repo=dependencies.get_case_repository(),
        vpn=CalculateDelayVpnUseCase(calculator=DeterministicVpnCalculator()),
    )
    try:
        assumptions = FinancialAssumptions(**req.vpn.model_dump()) if req.vpn else None
        thresholds = (
            DecisionThresholds(redesign_loss_pct=req.umbrales.redesign_loss_pct)
            if req.umbrales else None
        )
        out = uc.execute(req.case_id, assumptions, req.spillover, thresholds)
    except CaseNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except DomainValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    r = out.result
    return {
        "decision": r.decision.value,
        "titular": r.titular,
        "razones": [{"texto": t, "estatus": s.value} for t, s in r.razones],
        "condicionantes": [asdict(c) for c in r.condicionantes],
        "brechas": [asdict(b) for b in r.brechas],
        "umbrales": [
            {"nombre": "redesign_loss_pct", "valor": r.umbrales.redesign_loss_pct, "estatus": "supuesto"},
            {"nombre": "critical_gap_keywords", "valor": ", ".join(r.umbrales.critical_gap_keywords),
             "estatus": "supuesto"},
        ],
        "vpn": asdict(out.vpn),
    }
