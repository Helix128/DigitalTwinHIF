#!/usr/bin/env python3
"""Audita estructura, procedencia y secretos en los datos de cases/."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
CASES = ROOT / "cases"
STATUSES = {"observado", "publicado", "estimado", "supuesto"}
# Caja de cobertura urbana de Santiago y comunas inmediatas, WGS84.
SANTIAGO = (-71.2, -70.1, -33.8, -33.0)
SECRET_PATTERNS = (
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b"),
    re.compile(r"\bBearer\s+[A-Za-z0-9._~+/-]{20,}", re.IGNORECASE),
    re.compile(r"(?i)\b(?:api[_-]?key|access[_-]?token|secret[_-]?key)\s*[:=]\s*[\"']?([A-Za-z0-9._~+/-]{16,})"),
)


def coordinate_pairs(value: Any):
    """Recorre solo posiciones dentro de un miembro GeoJSON `coordinates`."""
    if isinstance(value, list):
        if len(value) >= 2 and all(isinstance(n, (int, float)) for n in value[:2]):
            yield value[0], value[1]
        else:
            for item in value:
                yield from coordinate_pairs(item)


def points(value: Any):
    if isinstance(value, dict):
        if "lon" in value and "lat" in value:
            yield value["lon"], value["lat"]
        for key, item in value.items():
            if key == "coordinates":
                yield from coordinate_pairs(item)
            elif key not in {"lon", "lat"}:
                yield from points(item)
    elif isinstance(value, list):
        for item in value:
            yield from points(item)


def evidence_fields(value: Any, path: str = "$ "):
    if isinstance(value, dict):
        if {"metric", "unit", "source_name", "value"} <= value.keys():
            yield path, value
        for key, child in value.items():
            yield from evidence_fields(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from evidence_fields(child, f"{path}[{index}]")


def source_urls(value: Any, path: str = "$ "):
    if isinstance(value, dict):
        if "source_url" in value:
            yield path, value["source_url"]
        for key, child in value.items():
            yield from source_urls(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from source_urls(child, f"{path}[{index}]")


def main() -> int:
    errors: list[str] = []
    files = sorted(p for p in CASES.rglob("*") if p.is_file() and (p.suffix.lower() in {".json", ".geojson"}))
    if not files:
        print("ERROR: no se encontraron datos JSON/GeoJSON en cases/")
        return 1
    for file in files:
        rel = file.relative_to(ROOT)
        try:
            raw = file.read_text(encoding="utf-8")
            data = json.loads(raw)
        except (UnicodeError, json.JSONDecodeError) as exc:
            errors.append(f"{rel}: JSON inválido ({exc})")
            continue
        for match in SECRET_PATTERNS:
            if match.search(raw):
                errors.append(f"{rel}: posible secreto detectado ({match.pattern})")
        for path, url in source_urls(data):
            if not isinstance(url, str) or not url.startswith("https://"):
                errors.append(f"{rel}:{path}: source_url debe usar https://")
        for path, record in evidence_fields(data):
            if not isinstance(record.get("source_url"), str) or not record["source_url"].startswith("https://"):
                errors.append(f"{rel}:{path}: registro de evidencia requiere source_url https://")
            status = record.get("status")
            if status not in STATUSES:
                errors.append(f"{rel}:{path}: status inválido: {status!r}")
        for lon, lat in points(data):
            if not (SANTIAGO[0] <= lon <= SANTIAGO[1] and SANTIAGO[2] <= lat <= SANTIAGO[3]):
                errors.append(f"{rel}: coordenada fuera de Santiago: [{lon}, {lat}]")
    if errors:
        print("Auditoría fallida:")
        print("\n".join(f"- {item}" for item in errors))
        print(f"{len(errors)} problema(s) en {len(files)} archivo(s).")
        return 1
    print(f"Auditoría OK: {len(files)} archivos JSON/GeoJSON válidos; evidencia, coordenadas y secretos revisados.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
