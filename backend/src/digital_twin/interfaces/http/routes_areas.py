"""Rutas HTTP de zonas bajo demanda (/api/areas) y límite de Chile."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from digital_twin.interfaces.http.rate_limit import ai_quota

from digital_twin.application.areas import BuildAreaRequest
from digital_twin.domain.errors import (
    AreaNotFoundError,
    DomainValidationError,
    ExternalIntegrationError,
    RateLimitedError,
)
from digital_twin.interfaces.http.dependencies import (
    get_build_area_use_case,
    get_chile_boundary,
    get_get_area_use_case,
    get_list_areas_use_case,
    get_settings,
)

router = APIRouter(prefix="/api", tags=["areas"])


class BuildAreaDTO(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    tipo: str | None = Field(default=None, pattern="^(cruce|acceso|corredor|barrio)$")
    tamano: str | None = Field(default=None, pattern="^(inmediato|recomendado|amplio)$")
    radius_m: float | None = Field(default=None, ge=250, le=2000)  # avanzado
    name: str | None = Field(default=None, max_length=80)
    descripcion_proyecto: str | None = Field(default=None, max_length=2000)
    objetivo: str | None = Field(default=None, max_length=500)
    extractos_documentos: list[str] = Field(default_factory=list, max_length=10)


def _result(res: Any) -> dict:
    from datetime import datetime, timezone

    return {"area": res.area.to_dict(datetime.now(timezone.utc)), "cache_hit": res.cache_hit}


def _fail(exc: Exception):
    if isinstance(exc, AreaNotFoundError):
        return HTTPException(status_code=404, detail=str(exc))
    if isinstance(exc, DomainValidationError):
        return HTTPException(status_code=422, detail=str(exc))
    if isinstance(exc, RateLimitedError):
        return JSONResponse(
            status_code=429,
            content={"detail": str(exc)},
            headers={"Retry-After": str(max(1, round(exc.retry_after_s)))},
        )
    if isinstance(exc, ExternalIntegrationError):
        return HTTPException(status_code=502, detail=str(exc))
    raise exc


@router.get("/geo/chile")
def chile_boundary() -> JSONResponse:
    return JSONResponse(
        get_chile_boundary().geojson, headers={"Cache-Control": "public, max-age=86400"}
    )


@router.post("/areas/build", dependencies=[Depends(ai_quota)])
async def build_area(body: BuildAreaDTO):
    try:
        res = await get_build_area_use_case().execute(BuildAreaRequest(**body.model_dump()))
    except (DomainValidationError, ExternalIntegrationError) as exc:
        out = _fail(exc)
        if isinstance(out, HTTPException):
            raise out from exc
        return out
    return _result(res)


@router.get("/areas")
def list_areas() -> dict:
    return {"areas": get_list_areas_use_case().execute()}


@router.get("/areas/{area_id}")
def get_area(area_id: str) -> dict:
    try:
        return get_get_area_use_case().execute(area_id)
    except AreaNotFoundError as exc:
        raise _fail(exc) from exc


@router.post("/areas/{area_id}/refresh")
async def refresh_area(area_id: str):
    try:
        res = await get_build_area_use_case().refresh(area_id)
    except AreaNotFoundError as exc:
        raise _fail(exc) from exc
    except (DomainValidationError, ExternalIntegrationError) as exc:
        out = _fail(exc)
        if isinstance(out, HTTPException):
            raise out from exc
        return out
    return _result(res)
