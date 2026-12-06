"""Tests automáticos que hacen cumplir Clean Architecture (Regla de Dependencia)."""

from __future__ import annotations

import ast
from pathlib import Path

SRC_ROOT = Path(__file__).resolve().parents[1] / "src" / "digital_twin"

FORBIDDEN_IN_DOMAIN = {
    "fastapi",
    "starlette",
    "pydantic",
    "pydantic_settings",
    "httpx",
    "mistralai",
    "uvicorn",
    "digital_twin.application",
    "digital_twin.infrastructure",
    "digital_twin.interfaces",
}

FORBIDDEN_IN_APPLICATION = {
    "fastapi",
    "starlette",
    "pydantic",
    "pydantic_settings",
    "httpx",
    "mistralai",
    "uvicorn",
    "digital_twin.infrastructure",
    "digital_twin.interfaces",
}


def _extract_imports(py_file: Path) -> set[str]:
    tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                found.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            found.add(node.module)
    return found


def _assert_no_forbidden_imports(layer_dir: Path, forbidden: set[str]) -> None:
    for py_file in layer_dir.rglob("*.py"):
        imports = _extract_imports(py_file)
        for imp in imports:
            for bad in forbidden:
                assert imp != bad and not imp.startswith(f"{bad}."), (
                    f"Violación Clean Architecture en {py_file.relative_to(SRC_ROOT)}: "
                    f"import prohibido '{imp}'"
                )


def test_domain_has_zero_framework_or_outer_layer_dependencies() -> None:
    _assert_no_forbidden_imports(SRC_ROOT / "domain", FORBIDDEN_IN_DOMAIN)


def test_application_depends_only_on_domain_and_stdlib() -> None:
    _assert_no_forbidden_imports(SRC_ROOT / "application", FORBIDDEN_IN_APPLICATION)
