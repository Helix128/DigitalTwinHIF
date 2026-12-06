"""Rutas HTTP de cobertura y geocodificación."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse

from digital_twin.application.geo import CoverageUseCase, SearchPlaceUseCase
from digital_twin.domain.errors import DomainValidationError, ExternalIntegrationError, RateLimitedError
from digital_twin.interfaces.http.dependencies import (
    get_area_store,
    get_case_repository,
    get_chile_boundary,
    get_geocoder,
)

router = APIRouter(prefix="/api", tags=["geo"])


@router.get("/coverage")
def coverage() -> dict:
    return CoverageUseCase(get_case_repository(), get_area_store()).execute()


@router.get("/geocode")
def geocode(q: str = Query(min_length=1, max_length=200)):
    try:
        places = SearchPlaceUseCase(get_geocoder(), get_chile_boundary()).execute(q)
    except DomainValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RateLimitedError as exc:
        return JSONResponse(
            status_code=429,
            content={"detail": str(exc)},
            headers={"Retry-After": str(max(1, round(exc.retry_after_s)))},
        )
    except ExternalIntegrationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    results = []
    for p in places:
        item: dict = {"label": p.label, "lat": p.lat, "lon": p.lon}
        if p.comuna:
            item["comuna"] = p.comuna
        if p.region:
            item["region"] = p.region
        if p.bbox:
            item["bbox"] = list(p.bbox)
        results.append(item)
    return {"results": results}
