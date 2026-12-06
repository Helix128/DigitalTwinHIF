"""Caché en disco (backend/data/doc_cache/, gitignored): binario + metadatos JSON + extracto OCR."""

from __future__ import annotations

import json
import re
from dataclasses import asdict
from pathlib import Path

from digital_twin.domain.documents import DocumentExtract, SourceDocument

_ID = re.compile(r"^[0-9a-f]{16}\Z")


class FileDocumentStore:
    def __init__(self, root: Path) -> None:
        self._root = root

    def _paths(self, doc_id: str) -> tuple[Path, Path, Path]:
        if not _ID.match(doc_id):
            raise ValueError("doc_id inválido")
        return (
            self._root / f"{doc_id}.bin",
            self._root / f"{doc_id}.json",
            self._root / f"{doc_id}.extract.json",
        )

    def save(self, doc: SourceDocument, content: bytes) -> None:
        self._root.mkdir(parents=True, exist_ok=True)
        binp, meta, _ = self._paths(doc.id)
        binp.write_bytes(content)
        meta.write_text(json.dumps(asdict(doc), ensure_ascii=False, indent=2), encoding="utf-8")

    def get(self, doc_id: str) -> tuple[SourceDocument, bytes] | None:
        try:
            binp, meta, _ = self._paths(doc_id)
        except ValueError:
            return None
        if not (binp.is_file() and meta.is_file()):
            return None
        doc = SourceDocument(**json.loads(meta.read_text(encoding="utf-8")))
        return doc, binp.read_bytes()

    def list_recent(self, limit: int = 20) -> list[SourceDocument]:
        if not self._root.is_dir():
            return []
        docs: list[SourceDocument] = []
        for meta in self._root.glob("*.json"):
            if not _ID.fullmatch(meta.stem):
                continue
            if not (self._root / f"{meta.stem}.bin").is_file():
                continue
            try:
                docs.append(SourceDocument(**json.loads(meta.read_text(encoding="utf-8"))))
            except (OSError, json.JSONDecodeError, TypeError, KeyError, ValueError):
                continue
        docs.sort(key=lambda doc: doc.fetched_at, reverse=True)
        return docs[:max(1, min(limit, 50))]

    def save_extract(self, extract: DocumentExtract) -> None:
        self._root.mkdir(parents=True, exist_ok=True)
        _, _, ex = self._paths(extract.doc_id)
        ex.write_text(json.dumps(asdict(extract), ensure_ascii=False), encoding="utf-8")

    def get_extract(self, doc_id: str) -> DocumentExtract | None:
        try:
            _, _, ex = self._paths(doc_id)
        except ValueError:
            return None
        if not ex.is_file():
            return None
        data = json.loads(ex.read_text(encoding="utf-8"))
        return DocumentExtract(
            doc_id=data["doc_id"], pages=tuple(data["pages"]), ocr_model=data.get("ocr_model", "")
        )
