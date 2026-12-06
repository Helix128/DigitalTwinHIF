"""Rutas de evaluación multicriterio y referencias (comparables, casos cercanos, precios)."""

from __future__ import annotations

from dataclasses import asdict
from enum import Enum
from typing import Any

from fastapi import APIRouter, HTTPException

from digital_twin.application.options import (
    CandidateEvaluation,
    EvaluateOptionsUseCase,
    OptionsRequest,
    OptionsResult,
)
from digital_twin.domain.criteria import Criterion
from digital_twin.domain.errors import (
    CaseNotFoundError,
    DomainValidationError,
    InvariantViolationError,
)
from digital_twin.interfaces.http import dependencies
from digital_twin.interfaces.http.schemas import (
    OptionsEvaluateRequestDTO,
    OptionsEvaluateResponseDTO,
)

router = APIRouter(tags=["options"])


def _plain(obj: Any) -> Any:
    if isinstance(obj, Enum):
        return obj.value
    if isinstance(obj, dict):
        return {k: _plain(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_plain(v) for v in obj]
    return obj


def _criterion(c: Criterion) -> dict[str, Any]:
    return _plain(asdict(c))


def _candidate(e: CandidateEvaluation) -> dict[str, Any]:
    return {
        "id": e.id, "label": e.label, "origin": e.origin, "interventions": list(e.interventions),
        "proposal_patch": _plain(asdict(e.patch)),
        "criteria": {k: _criterion(v) for k, v in e.criteria.items()},
        "axes": dict(e.axes),
        "recommendation": e.comparison.recommendation if e.comparison else None,
    }


def to_response(r: OptionsResult) -> dict[str, Any]:
    return {
        "case_id": r.case_id, "demand_id": r.demand_id, "demand_fingerprint": r.demand_fingerprint,
        "reference_date": r.reference_date, "seed": r.seed, "buffer_m": r.buffer_m,
        "queue_share": r.queue_share, "baseline": _candidate(r.baseline),
        "candidates": [_candidate(e) for e in r.evaluated], "front": list(r.front),
        "dominated": {k: list(v) for k, v in r.dominated.items()},
        "axes_used": list(r.axes_used), "axes_dropped": dict(r.axes_dropped),
        "discarded": [asdict(d) for d in r.discarded],
        "complements": [
            {"type": c.type, "label": c.label, "kind": c.kind, "reason": c.reason,
             "capex_per_unit": _criterion(c.capex_per_unit),
             "social_regulatory_risk": _criterion(c.social_regulatory_risk), "road_metrics": None}
            for c in r.complements
        ],
        "ranking": list(r.ranking) if r.ranking else None,
        "weights": dict(r.weights) if r.weights else None, "weights_status": r.weights_status,
        "truncated": r.truncated, "sources": list(r.sources), "notes": list(r.notes),
        "prioritizer_used": r.prioritizer_used,
    }


def get_evaluate_options_use_case() -> EvaluateOptionsUseCase:
    return dependencies.get_evaluate_options_use_case()


@router.post("/options/evaluate", response_model=OptionsEvaluateResponseDTO)
def evaluate_options(body: OptionsEvaluateRequestDTO) -> dict[str, Any]:
    uc = get_evaluate_options_use_case()
    try:
        result = uc.execute(OptionsRequest(
            case_id=body.case_id, demand_id=body.demand_profile, weights=body.weights,
            buffer_m=body.buffer_m, queue_share=body.queue_share,
            max_candidates=body.max_candidates, timeout_s=body.timeout_s, seed=body.seed,
            reference_date=body.reference_date, use_optimizer=body.use_optimizer,
        ))
    except CaseNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (DomainValidationError, InvariantViolationError, ValueError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return to_response(result)


@router.get("/references/{kind}")
def get_references(kind: str) -> dict[str, Any]:
    if kind == "comparables":
        return {"kind": kind, "records": [_plain(asdict(c)) for c in
                dependencies.get_tender_source().list_comparables()]}
    if kind == "nearby":
        return {"kind": kind, "records": [_plain(asdict(c)) for c in
                dependencies.get_nearby_source().list_cases()]}
    if kind == "social-prices":
        return {"kind": kind, "records": [_plain(asdict(c)) for c in
                dependencies.get_prices_source().list_prices()]}
    raise HTTPException(status_code=404, detail=f"Referencia '{kind}' desconocida")
