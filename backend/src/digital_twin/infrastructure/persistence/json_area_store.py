"""Caché compartida de zonas en disco: <id>.json (caso + capas) y <id>.meta.json (metadatos)."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from digital_twin.domain.area import AreaMeta
from digital_twin.domain.errors import AreaNotFoundError

_ID = re.compile(r"^[a-z0-9_-]{3,40}\Z")


def _meta_to_dict(m: AreaMeta) -> dict[str, Any]:
    return {
        "id": m.id, "name": m.name, "lat": m.lat, "lon": m.lon, "radius_m": m.radius_m,
        "bbox": list(m.bbox), "fetched_at": m.fetched_at, "expires_at": m.expires_at,
        "stats": m.stats, "requested_radius_m": m.requested_radius_m, "tipo": m.tipo,
        "tamano": m.tamano, "adapted_reason": m.adapted_reason, "advice": m.advice,
        "source": m.source, "attribution": m.attribution,
    }


def _meta_from_dict(d: dict[str, Any]) -> AreaMeta:
    d = dict(d)
    d["bbox"] = tuple(d["bbox"])
    return AreaMeta(**d)


class JsonAreaStore:
    def __init__(self, directory: Path) -> None:
        self._dir = directory

    def _path(self, area_id: str, suffix: str = ".json") -> Path:
        if not _ID.match(area_id):
            raise AreaNotFoundError(f"Zona '{area_id}' no encontrada")
        return self._dir / f"{area_id}{suffix}"

    def list_meta(self) -> list[AreaMeta]:
        if not self._dir.exists():
            return []
        out = []
        for p in sorted(self._dir.glob("*.meta.json")):
            try:
                out.append(_meta_from_dict(json.loads(p.read_text(encoding="utf-8"))))
            except (ValueError, KeyError, TypeError):
                continue  # archivo corrupto: se ignora
        return out

    def get_meta(self, area_id: str) -> AreaMeta:
        p = self._path(area_id, ".meta.json")
        if not p.is_file():
            raise AreaNotFoundError(f"Zona '{area_id}' no encontrada")
        return _meta_from_dict(json.loads(p.read_text(encoding="utf-8")))

    def _data(self, area_id: str) -> dict[str, Any]:
        p = self._path(area_id)
        if not p.is_file():
            raise AreaNotFoundError(f"Zona '{area_id}' no encontrada")
        return json.loads(p.read_text(encoding="utf-8"))

    def get_layers(self, area_id: str) -> dict[str, Any]:
        return self._data(area_id)["layers"]

    def get_case_raw(self, area_id: str) -> dict[str, Any]:
        return self._data(area_id)["case"]

    def save(self, meta: AreaMeta, case_raw: dict[str, Any], layers: dict[str, Any]) -> None:
        self._dir.mkdir(parents=True, exist_ok=True)
        self._atomic(self._path(meta.id), {"case": case_raw, "layers": layers})
        self._atomic(self._path(meta.id, ".meta.json"), _meta_to_dict(meta))  # meta al final

    def _atomic(self, target: Path, payload: dict[str, Any]) -> None:
        fd, tmp = tempfile.mkstemp(dir=self._dir, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
