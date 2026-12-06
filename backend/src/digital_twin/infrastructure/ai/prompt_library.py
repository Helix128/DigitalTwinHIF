"""Carga de system prompts versionados desde `prompts/*.md` (con `{{include:archivo.md}}`)."""

from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

from digital_twin.domain.errors import DomainValidationError

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"
PROMPT_NAMES = (
    "study_area",
    "calibrate_assumptions",
    "suggestions",
    "project_draft",
    "plan_draft",
    "refine_proposal",
    "explain_result",
    "select_variables",
    "decision_brief",
    # data_agent.md existe aparte: prompt de bucle con herramientas (no JSON-only, no incluye _base)
)
_INCLUDE = re.compile(r"\{\{include:([A-Za-z0-9_.-]+)\}\}")
_FRONT = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.DOTALL)


class PromptLibrary:
    def __init__(self, directory: Path = PROMPTS_DIR) -> None:
        self._dir = directory
        self._cache: dict[str, tuple[str, str]] = {}

    def _load(self, name: str) -> tuple[str, str]:
        if name in self._cache:
            return self._cache[name]
        path = self._dir / f"{name}.md"
        if not path.is_file():
            raise DomainValidationError(f"Prompt '{name}' no encontrado en {self._dir}")
        raw = path.read_text(encoding="utf-8")
        version = "0"
        if m := _FRONT.match(raw):
            for line in m.group(1).splitlines():
                if line.strip().startswith("version:"):
                    version = line.split(":", 1)[1].strip()
            raw = raw[m.end():]

        def include(match: re.Match[str]) -> str:
            inc = self._dir / match.group(1)
            if not inc.is_file():
                raise DomainValidationError(f"Include '{match.group(1)}' no existe en {self._dir}")
            return inc.read_text(encoding="utf-8").strip()

        text = _INCLUDE.sub(include, raw).strip()
        self._cache[name] = (version, text)
        return self._cache[name]

    def get(self, name: str) -> str:
        return self._load(name)[1]

    def version(self, name: str) -> str:
        return self._load(name)[0]


@lru_cache(maxsize=1)
def default_library() -> PromptLibrary:
    return PromptLibrary()
