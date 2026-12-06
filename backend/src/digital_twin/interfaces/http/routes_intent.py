"""POST /api/ai/intent: opciones de tipo de proyecto sugeridas desde texto libre."""

from __future__ import annotations

import time
from collections import defaultdict, deque

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from digital_twin.application.intent import IntentUseCase
from digital_twin.domain.errors import DomainValidationError
from digital_twin.infrastructure.ai.prompt_library import PromptLibrary
from digital_twin.interfaces.http import dependencies, routes_documents

router = APIRouter(prefix="/api/ai", tags=["ai"])
RATE_LIMIT = 20
RATE_WINDOW_S = 60.0
_hits: dict[str, deque[float]] = defaultdict(deque)
_use_case: IntentUseCase | None = None


class IntentRequest(BaseModel):
    texto: str = Field(min_length=1, max_length=2000)


def _get_use_case() -> IntentUseCase:
    global _use_case
    text = routes_documents.get_text_model()
    if _use_case is None or _use_case._model.model_name != text.model_name:  # noqa: SLF001
        _use_case = IntentUseCase(text, PromptLibrary().get("intent"))
    else:
        _use_case._model = text  # noqa: SLF001
    return _use_case


def _check_rate(ip: str) -> None:
    now = time.monotonic()
    q = _hits[ip]
    while q and now - q[0] > RATE_WINDOW_S:
        q.popleft()
    if len(q) >= RATE_LIMIT:
        wait = max(1, int(RATE_WINDOW_S - (now - q[0])) + 1)
        raise HTTPException(429, "Muchas sugerencias seguidas. Espera un momento.", headers={"Retry-After": str(wait)})
    q.append(now)


@router.post("/intent")
async def intent(req: IntentRequest, request: Request) -> dict:
    _check_rate(request.client.host if request.client else "?")
    try:
        uc = _get_use_case()
        opts, used = await uc.execute(req.texto)
    except DomainValidationError as exc:
        raise HTTPException(422, str(exc)) from exc
    provider = "inkling" if dependencies.get_settings().inkling_api_key else "mistral"
    return {
        "opciones": [
            {"label": o.label, "descripcion": o.descripcion, "base_tipo": o.base_tipo,
             "tipo_catalogo_id": o.tipo_catalogo_id, "confianza": o.confianza}
            for o in opts
        ],
        "source": provider if used else "local",
        "pipeline": {"text_model": uc._model.model_name if used else None, "ocr_model": None},  # noqa: SLF001
    }
