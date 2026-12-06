"""Registro de organismos desde `backend/data/organismos.json`."""

from __future__ import annotations

import json
from pathlib import Path

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.organismo import Organismo

DEFAULT_PATH = Path(__file__).resolve().parents[4] / "data" / "organismos.json"


class JsonOrganismRegistry:
    def __init__(self, path: Path = DEFAULT_PATH) -> None:
        self._path = path
        self._items: list[Organismo] | None = None

    def all(self) -> list[Organismo]:
        if self._items is None:
            try:
                raw = json.loads(self._path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                raise ExternalIntegrationError(f"Registro de organismos ilegible: {self._path}") from exc
            self._items = [
                Organismo(
                    id=str(r["id"]), nombre=str(r["nombre"]), sigla=str(r.get("sigla") or ""),
                    ministerio=str(r.get("ministerio") or ""),
                    dominios=tuple(str(d).lower() for d in r.get("dominios") or ()),
                    tipos=tuple(str(t) for t in r.get("tipos") or ()),
                    api_url=r.get("api_url"), verificado=bool(r.get("verificado")),
                    notas=str(r.get("notas") or ""),
                )
                for r in raw["organismos"]
            ]
        return self._items
