"""Intención de proyecto: validación, respaldo local, caché y límite de uso. Sin red."""

from __future__ import annotations

import pytest

import asyncio
from typing import Any

from fastapi.testclient import TestClient

from digital_twin.application.intent import BASE_TIPOS, CATALOG, IntentUseCase, local_options, normalize
from digital_twin.interfaces.http import routes_documents as rd
from digital_twin.interfaces.http import routes_intent
from digital_twin.interfaces.http.app import create_app


class Fake:
    model_name = "inkling-fake"

    def __init__(self, out: Any = None, exc: Exception | None = None, delay: float = 0) -> None:
        self.out, self.exc, self.delay, self.calls = out, exc, delay, 0

    async def complete_json(self, system: str, user: str) -> dict[str, Any]:
        self.calls += 1
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.exc:
            raise self.exc
        return self.out


def _run(m: Fake, text: str = "acceso de un colegio en Ñuñoa", timeout: float = 6.0):
    return asyncio.run(IntentUseCase(m, "sys", timeout).execute(text))


def test_validates_and_clamps():
    out = {"opciones": [
        {"label": "x" * 80, "descripcion": "d" * 200, "base_tipo": "acceso", "tipo_catalogo_id": "colegio", "confianza": 3},
        {"label": "Sin tipo válido", "base_tipo": "mar", "tipo_catalogo_id": "no_existe"},
        {"label": "Por catálogo", "base_tipo": "??", "tipo_catalogo_id": "rotonda", "confianza": "x"},
    ]}
    opts, used = _run(Fake(out))
    assert used and len(opts) == 2
    assert len(opts[0].label) == 40 and len(opts[0].descripcion) == 90 and opts[0].confianza == 1.0
    assert opts[1].base_tipo == "cruce" and opts[1].tipo_catalogo_id == "rotonda" and opts[1].confianza == 0.5


def test_fallback_on_error_timeout_garbage():
    for m in (Fake(exc=RuntimeError("x")), Fake(delay=1), Fake(out={"opciones": "no"})):
        opts, used = _run(m, timeout=0.05)
        assert not used and opts and all(o.base_tipo in BASE_TIPOS for o in opts)
    assert local_options("hospital con urgencia")[0].tipo_catalogo_id == "hospital"
    assert local_options("zzzz")[0].tipo_catalogo_id is None


def test_cache_by_normalized_text():
    m = Fake({"opciones": [{"label": "Colegio", "base_tipo": "acceso", "tipo_catalogo_id": "colegio", "confianza": 0.9}]})
    uc = IntentUseCase(m, "sys")
    asyncio.run(uc.execute("Colegio  ÑUÑOA"))
    asyncio.run(uc.execute("colegio nunoa"))
    assert m.calls == 1 and normalize("Ñandú") == "nandu"


def test_catalog_ids_unique_and_valid():
    ids = [c[0] for c in CATALOG]
    assert len(ids) == len(set(ids)) and all(c[2] in BASE_TIPOS for c in CATALOG)


def test_route_and_rate_limit(monkeypatch):
    fake = Fake({"opciones": [{"label": "Rotonda", "base_tipo": "cruce", "tipo_catalogo_id": "rotonda", "confianza": 0.7}]})
    monkeypatch.setattr(rd, "get_text_model", lambda: fake)
    monkeypatch.setattr(routes_intent, "_use_case", None)
    routes_intent._hits.clear()
    c = TestClient(create_app())
    r = c.post("/api/ai/intent", json={"texto": "una rotonda complicada"})
    assert r.status_code == 200 and r.json()["opciones"][0]["tipo_catalogo_id"] == "rotonda" and r.json()["source"] in ("inkling", "mistral")
    assert c.post("/api/ai/intent", json={"texto": "a"}).status_code == 422
    monkeypatch.setattr(routes_intent, "RATE_LIMIT", 2)
    routes_intent._hits.clear()
    codes = [c.post("/api/ai/intent", json={"texto": "una rotonda complicada"}).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_ai_quota_blocks_after_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    from fastapi.testclient import TestClient

    from digital_twin.infrastructure.config.settings import Settings
    from digital_twin.interfaces.http import dependencies as deps
    from digital_twin.interfaces.http.app import create_app

    s = Settings(ai_rate_limit_per_min=2)
    monkeypatch.setattr(deps, "get_settings", lambda: s)
    c = TestClient(create_app())
    codes = [c.post("/api/ai/explain", json={"comparison": {}}).status_code for _ in range(3)]
    assert codes[:2] == [422, 422] and codes[2] == 429
