"""Verifica paridad exacta del catálogo de tipos de proyecto entre backend y frontend.

Mantiene sincronizados:
- backend/src/digital_twin/application/intent.py (BASE_TIPOS y CATALOG)
- frontend/src/domain/types.ts (BaseTipo)
- frontend/src/application/projectTypes.ts (PROJECT_TYPES)
- backend/src/digital_twin/infrastructure/ai/prompts/intent.md (esquema base_tipo)
"""

from __future__ import annotations

import re
from pathlib import Path

from digital_twin.application.intent import BASE_TIPOS, CATALOG

REPO_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_PROJECT_TYPES = REPO_ROOT / "frontend" / "src" / "application" / "projectTypes.ts"
FRONTEND_DOMAIN_TYPES = REPO_ROOT / "frontend" / "src" / "domain" / "types.ts"
INTENT_PROMPT = (
    REPO_ROOT / "backend" / "src" / "digital_twin" / "infrastructure" / "ai" / "prompts" / "intent.md"
)

_BASE_TIPO_RE = re.compile(r'export\s+type\s+BaseTipo\s*=\s*([^;]+);')
_QUOTED_STR_RE = re.compile(r'"([^"]+)"')
_ENTRY_RE = re.compile(
    r'^\s*t\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,\s*"([^"]+)"\s*,',
    re.MULTILINE,
)
_PROMPT_BASE_TIPO_RE = re.compile(r'"base_tipo"\s*:\s*"([^"]+)"')


def _parse_frontend_base_tipos() -> tuple[str, ...]:
    src = FRONTEND_DOMAIN_TYPES.read_text(encoding="utf-8")
    match = _BASE_TIPO_RE.search(src)
    assert match is not None, f"No se encontró `export type BaseTipo` en {FRONTEND_DOMAIN_TYPES}"
    values = tuple(_QUOTED_STR_RE.findall(match.group(1)))
    assert values, f"`BaseTipo` vacío en {FRONTEND_DOMAIN_TYPES}"
    return values


def _parse_frontend_catalog() -> list[tuple[str, str, str]]:
    src = FRONTEND_PROJECT_TYPES.read_text(encoding="utf-8")
    entries = [(m.group(1), m.group(3), m.group(4)) for m in _ENTRY_RE.finditer(src)]
    assert entries, f"No se encontraron entradas `t(...)` en {FRONTEND_PROJECT_TYPES}"
    return entries


def test_base_tipos_parity_backend_frontend_and_prompt() -> None:
    frontend_base = _parse_frontend_base_tipos()
    assert frontend_base == BASE_TIPOS, (
        f"Deriva en BaseTipo: backend={BASE_TIPOS!r} vs frontend={frontend_base!r}"
    )

    prompt_src = INTENT_PROMPT.read_text(encoding="utf-8")
    prompt_match = _PROMPT_BASE_TIPO_RE.search(prompt_src)
    assert prompt_match is not None, f"No se encontró esquema base_tipo en {INTENT_PROMPT}"
    prompt_base = tuple(prompt_match.group(1).split("|"))
    assert prompt_base == BASE_TIPOS, (
        f"Deriva en prompt intent.md: backend={BASE_TIPOS!r} vs prompt={prompt_base!r}"
    )


def test_project_types_catalog_parity_ids_labels_base_and_order() -> None:
    backend_entries = [(cid, label, base_tipo) for cid, label, base_tipo, _ in CATALOG]
    frontend_entries = _parse_frontend_catalog()

    backend_ids = [e[0] for e in backend_entries]
    frontend_ids = [e[0] for e in frontend_entries]

    assert len(backend_ids) == len(set(backend_ids)), "IDs duplicados en backend CATALOG"
    assert len(frontend_ids) == len(set(frontend_ids)), "IDs duplicados en frontend PROJECT_TYPES"

    only_backend = sorted(set(backend_ids) - set(frontend_ids))
    only_frontend = sorted(set(frontend_ids) - set(backend_ids))
    assert not only_backend and not only_frontend, (
        f"Deriva de IDs entre backend y frontend: "
        f"solo_backend={only_backend}, solo_frontend={only_frontend}"
    )

    assert backend_entries == frontend_entries, (
        "Deriva en orden, label o base_tipo entre backend CATALOG y frontend PROJECT_TYPES"
    )
    assert all(base_tipo in BASE_TIPOS for _, _, base_tipo in frontend_entries)
