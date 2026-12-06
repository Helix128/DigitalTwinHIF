"""Paquetes de evidencia en disco (backend/data/evidence_packs/, gitignored)."""

from __future__ import annotations

import json
import os
import re
import tempfile
from dataclasses import asdict
from pathlib import Path
from typing import Any

from digital_twin.domain.evidence_pack import EvidenceItem, EvidencePack

_ID = re.compile(r"^pack-[0-9a-f]{12}\Z")


def pack_from_dict(d: dict[str, Any]) -> EvidencePack:
    return EvidencePack(
        id=d["id"], created_at=d["created_at"], project_id=d.get("project_id"), case_id=d.get("case_id"),
        items=tuple(EvidenceItem(**i) for i in d.get("items", [])),
        no_encontrado=tuple(d.get("no_encontrado", [])), traza=tuple(d.get("traza", [])),
        pipeline=dict(d.get("pipeline", {})), resumen=d.get("resumen", ""),
        advertencias=tuple(d.get("advertencias", [])),
    )


class JsonEvidencePackStore:
    def __init__(self, root: Path) -> None:
        self._root = root

    def save(self, pack: EvidencePack) -> None:
        if not _ID.match(pack.id):
            raise ValueError("pack_id inválido")
        self._root.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self._root, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(asdict(pack), fh, ensure_ascii=False, indent=1)
            os.replace(tmp, self._root / f"{pack.id}.json")
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise

    def get(self, pack_id: str) -> EvidencePack | None:
        if not _ID.match(pack_id):
            return None
        try:
            return pack_from_dict(json.loads((self._root / f"{pack_id}.json").read_text(encoding="utf-8")))
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def latest_for(self, project_id: str) -> EvidencePack | None:
        best: EvidencePack | None = None
        for f in self._root.glob("pack-*.json") if self._root.is_dir() else ():
            pack = self.get(f.stem)
            if pack and pack.project_id == project_id and (best is None or pack.created_at >= best.created_at):
                best = pack
        return best
