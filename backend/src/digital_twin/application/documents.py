"""Puertos y casos de uso de documentos: descarga, OCR, borrador de proyecto y refinado."""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from typing import Any, Protocol
from urllib.parse import urlparse

from digital_twin.application.organismos import OrganismRegistryPort, allowed_domains, find_by_host, host_matches
from digital_twin.application.use_cases import DraftProposalUseCase
from digital_twin.domain.documents import (
    STATUS_PUBLICADO,
    STATUS_SUPUESTO,
    Citation,
    CitedValue,
    DocumentExtract,
    ProjectDraft,
    SourceDocument,
)
from digital_twin.domain.errors import DomainValidationError
from digital_twin.domain.models import ProposalPatch

# Base mínima siempre válida; el resto viene del registro de organismos (solo `verificado=true`).
BASELINE_DOMAINS = (
    "concesiones.mop.gob.cl",
    "vialidad.mop.gob.cl",
    "mop.gob.cl",  # incluye aulavirtual.mop.gob.cl
    "firma.sea.gob.cl",
    "seia.sea.gob.cl",
    "diariooficial.interior.gob.cl",
    "conchali.cl",  # Municipalidad de Conchalí (PRC, demo El Cortijo)
)
_registry: OrganismRegistryPort | None = None


def configure_registry(registry: OrganismRegistryPort | None) -> None:
    """Composition root inyecta el registro; sin él rige solo BASELINE_DOMAINS."""
    global _registry
    _registry = registry


def get_registry() -> OrganismRegistryPort | None:
    return _registry


def allowed_document_domains() -> tuple[str, ...]:
    extra = allowed_domains(_registry) if _registry is not None else ()
    return tuple(dict.fromkeys((*BASELINE_DOMAINS, *extra)))


ALLOWED_DOMAINS = BASELINE_DOMAINS  # compatibilidad: usar allowed_document_domains()
MAX_DOCUMENT_BYTES = 25 * 1024 * 1024
ALLOWED_CONTENT_TYPES = (
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/tiff",
)
MAX_CHARS_PER_DOC = 24000
MAX_TOTAL_CORPUS_CHARS = 120000


@dataclass(frozen=True)
class DownloadedFile:
    content: bytes
    content_type: str
    final_url: str


class DocumentFetcherPort(Protocol):
    async def download(self, url: str, *, max_bytes: int) -> DownloadedFile: ...


class DocumentStorePort(Protocol):
    def save(self, doc: SourceDocument, content: bytes) -> None: ...
    def get(self, doc_id: str) -> tuple[SourceDocument, bytes] | None: ...
    def save_extract(self, extract: DocumentExtract) -> None: ...
    def get_extract(self, doc_id: str) -> DocumentExtract | None: ...


class OcrPort(Protocol):
    model_name: str

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]: ...


class TextModelPort(Protocol):
    model_name: str

    async def complete_json(self, system: str, user: str) -> dict[str, Any]: ...


def validate_document_url(url: str) -> str:
    """https obligatorio y dominio en lista blanca (exacto o subdominio). Devuelve el host."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https":
        raise DomainValidationError("Solo se permiten URLs https para descargar documentos.")
    host = (parsed.hostname or "").lower()
    if not host or parsed.username or parsed.password:
        raise DomainValidationError("URL de documento inválida.")
    domains = allowed_document_domains()
    if not any(host_matches(host, d) for d in domains):
        raise DomainValidationError(
            f"Dominio '{host}' fuera de la lista blanca de organismos verificados ({len(domains)} dominios)."
        )
    return host


def validate_content(content: bytes, content_type: str) -> str:
    ctype = (content_type or "").split(";")[0].strip().lower()
    if ctype not in ALLOWED_CONTENT_TYPES:
        raise DomainValidationError(
            f"Tipo de contenido '{ctype or 'desconocido'}' no permitido (solo PDF o imagen)."
        )
    if len(content) > MAX_DOCUMENT_BYTES:
        raise DomainValidationError("El documento supera el límite de 25 MB.")
    if not content:
        raise DomainValidationError("El documento está vacío.")
    return ctype


def _source_for_host(host: str) -> tuple[str, str]:
    if host_matches(host, "mop.gob.cl"):
        return "mop", "MOP"
    if host.endswith("sea.gob.cl"):
        return "sea", "SEA"
    if host.endswith("diariooficial.interior.gob.cl"):
        return "diario_oficial", "Diario Oficial"
    if host == "conchali.cl" or host.endswith(".conchali.cl"):
        return "municipal", "Municipalidad de Conchalí"
    org = find_by_host(_registry, host) if _registry is not None else None
    if org is not None:
        return ("mop" if org.ministerio == "MOP" else "organismo"), (org.sigla or org.nombre)
    return "organismo", host


def _new_doc(
    content: bytes, ctype: str, *, title: str, url: str, organismo: str, source: str, status: str
) -> SourceDocument:
    digest = hashlib.sha256(content).hexdigest()
    return SourceDocument(
        id=digest[:16],
        title=title,
        url=url,
        organismo=organismo,
        source=source,
        fetched_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        status=status,
        sha256=digest,
        content_type=ctype,
    )


class FetchDocumentUseCase:
    def __init__(self, fetcher: DocumentFetcherPort, store: DocumentStorePort) -> None:
        self._fetcher = fetcher
        self._store = store

    async def execute(self, url: str) -> SourceDocument:
        host = validate_document_url(url)
        file = await self._fetcher.download(url, max_bytes=MAX_DOCUMENT_BYTES)
        validate_document_url(file.final_url)
        ctype = validate_content(file.content, file.content_type)
        source, organismo = _source_for_host(host)
        title = urlparse(url).path.rsplit("/", 1)[-1] or host
        doc = _new_doc(
            file.content, ctype, title=title, url=url, organismo=organismo,
            source=source, status=STATUS_PUBLICADO,
        )
        self._store.save(doc, file.content)
        return doc


class IngestUploadUseCase:
    def __init__(self, store: DocumentStorePort) -> None:
        self._store = store

    def execute(self, content: bytes, content_type: str, filename: str) -> SourceDocument:
        ctype = validate_content(content, content_type)
        doc = _new_doc(
            content, ctype, title=filename or "documento", url="upload://" + (filename or "documento"),
            organismo="Usuario", source="upload", status=STATUS_SUPUESTO,
        )
        self._store.save(doc, content)
        return doc


class ReadDocumentUseCase:
    def __init__(self, store: DocumentStorePort, ocr: OcrPort) -> None:
        self._store = store
        self._ocr = ocr

    async def execute(self, doc_id: str) -> tuple[SourceDocument, DocumentExtract]:
        found = self._store.get(doc_id)
        if found is None:
            raise DomainValidationError(f"Documento '{doc_id}' no encontrado; descárgalo o súbelo primero.")
        doc, content = found
        extract = self._store.get_extract(doc_id)
        if extract is None:
            pages = await self._ocr.read(content, doc.content_type, doc.title)
            extract = DocumentExtract(doc_id=doc_id, pages=tuple(pages), ocr_model=self._ocr.model_name)
            self._store.save_extract(extract)
        if doc.pages != len(extract.pages):
            doc = replace(doc, pages=len(extract.pages))
            self._store.save(doc, content)
        return doc, extract


_NUM = re.compile(r"\d+(?:[.,]\d+)*")


def _digits(token: str) -> str:
    return re.sub(r"[.,]", "", token)


def numbers_in(text: str) -> set[str]:
    """Cifras sin separadores (laxo: 1,5 y 15 coinciden). Sirve para frenar cifras inventadas."""
    return {_digits(m) for m in _NUM.findall(text)}


_THOUSANDS = re.compile(r"^\d{1,3}([.,]\d{3})+$")


def _exact(token: str) -> str:
    if _THOUSANDS.match(token) and len(set(re.sub(r"\d", "", token))) == 1:
        return _digits(token)  # 1.500 / 1,500 → 1500
    if "." in token and "," in token:  # 2.300,8 (es-CL) o 2,300.8 (en)
        dec = "," if token.rfind(",") > token.rfind(".") else "."
        t = token.replace("." if dec == "," else ",", "").replace(",", ".")
    else:
        t = token.replace(",", ".")
    if t.count(".") > 1:
        return _digits(token)
    return t.rstrip("0").rstrip(".") if "." in t else t


def exact_numbers_in(text: str) -> set[str]:
    """Cifras con su parte decimal (1,5 → 1.5 ≠ 15). Para verificar citas que dan estado `publicado`."""
    return {_exact(m) for m in _NUM.findall(text)}


def _norm_text(text: str) -> str:
    t = unicodedata.normalize("NFKD", text.casefold())
    return " ".join("".join(ch for ch in t if not unicodedata.combining(ch)).split())


def text_in_page(value: str, page_text: str) -> bool:
    return _norm_text(value) in _norm_text(page_text)


def _verify_cited(
    raw: Any, extracts: dict[str, DocumentExtract], docs: dict[str, SourceDocument]
) -> CitedValue | None:
    if isinstance(raw, str):
        raw = {"valor": raw}
    if not isinstance(raw, dict):
        return None
    value = str(raw.get("valor", raw.get("value", "")) or "").strip()
    if not value:
        return None
    citation: Citation | None = None
    doc_id = raw.get("doc_id")
    page = raw.get("page", raw.get("pagina"))
    if isinstance(doc_id, str) and doc_id in extracts and isinstance(page, int) and not isinstance(page, bool):
        if 1 <= page <= len(extracts[doc_id].pages):
            citation = Citation(doc_id=doc_id, page=page)
    if citation is None:
        return CitedValue(value=value, citation=None, status=STATUS_SUPUESTO)
    page_text = extracts[citation.doc_id].pages[citation.page - 1]
    wanted = exact_numbers_in(value)
    # Con cifras: deben estar en la página. Sin cifras: el texto mismo debe estar en la página.
    found = wanted <= exact_numbers_in(page_text) if wanted else text_in_page(value, page_text)
    if not found:
        return CitedValue(value=value, citation=citation, status=STATUS_SUPUESTO)
    status = STATUS_PUBLICADO if docs[citation.doc_id].status == STATUS_PUBLICADO else STATUS_SUPUESTO
    return CitedValue(value=value, citation=citation, status=status)


_LIST_FIELDS = ("accesos", "pistas", "fases_semaforo", "demanda", "mitigaciones", "supuestos_clave")

_DRAFT_SYSTEM = (
    "Eres un asistente de ingeniería de tránsito. Extrae SOLO información presente en los documentos "
    "(texto OCR por página). No inventes ni calcules métricas. Responde SOLO JSON con claves: "
    "nombre, ubicacion (dirección), comuna, rango_horario, horizonte (objetos {valor, doc_id, page}); "
    "accesos, pistas, fases_semaforo, demanda, mitigaciones, supuestos_clave (listas de {valor, doc_id, page}). "
    "'page' es el número de página (desde 1) donde aparece el dato literalmente. Omite lo que no esté en los documentos."
)


class DraftProjectFromDocumentsUseCase:
    def __init__(
        self, reader: ReadDocumentUseCase, text_model: TextModelPort, system_prompt: str | None = None
    ) -> None:
        self._system = system_prompt or _DRAFT_SYSTEM
        self._reader = reader
        self._text_model = text_model

    async def execute(
        self, document_ids: list[str], instrucciones: str = ""
    ) -> tuple[ProjectDraft, list[SourceDocument]]:
        if not document_ids:
            raise DomainValidationError("Indica al menos un documento (document_ids).")
        docs: dict[str, SourceDocument] = {}
        extracts: dict[str, DocumentExtract] = {}
        for doc_id in document_ids:
            doc, extract = await self._reader.execute(doc_id)
            docs[doc.id] = doc
            extracts[doc.id] = extract
        per_doc_limit = min(MAX_CHARS_PER_DOC, max(4000, MAX_TOTAL_CORPUS_CHARS // max(1, len(extracts))))
        corpus = "\n\n".join(
            f"=== DOCUMENTO {d} ({docs[d].title}) ===\n"
            + "\n".join(f"[Página {i}]\n{t}" for i, t in enumerate(e.pages, start=1))[:per_doc_limit]
            for d, e in extracts.items()
        )
        user = f"Instrucciones: {instrucciones or '(ninguna)'}\n\n{corpus}"
        raw = await self._text_model.complete_json(self._system, user)
        draft = ProjectDraft(
            nombre=_verify_cited(raw.get("nombre"), extracts, docs),
            ubicacion=_verify_cited(raw.get("ubicacion"), extracts, docs),
            comuna=_verify_cited(raw.get("comuna"), extracts, docs),
            rango_horario=_verify_cited(raw.get("rango_horario"), extracts, docs),
            horizonte=_verify_cited(raw.get("horizonte"), extracts, docs),
            **{
                f: tuple(
                    v for v in (
                        _verify_cited(x, extracts, docs)
                        for x in (raw.get(f) if isinstance(raw.get(f), list) else [])
                    ) if v is not None
                )
                for f in _LIST_FIELDS
            },
        )
        return draft, list(docs.values())


class RefineProposalUseCase:
    """Refina una propuesta con instrucción libre; el parche resultante se valida contra el grafo real."""

    def __init__(self, draft_use_case: DraftProposalUseCase) -> None:
        self._draft = draft_use_case

    async def execute(self, *, case_id: str, proposal: ProposalPatch, instruccion: str) -> ProposalPatch:
        if not instruccion.strip():
            raise DomainValidationError("La instrucción de refinado está vacía.")
        prompt = (
            "Refina la propuesta actual según la instrucción. Devuelve el ProposalPatch COMPLETO "
            "(no solo diferencias), usando solo IDs reales.\n"
            f"Propuesta actual: {json.dumps(asdict(proposal), ensure_ascii=False)}\n"
            f"Instrucción: {instruccion}"
        )
        return await self._draft.execute(case_id=case_id, user_prompt=prompt)

