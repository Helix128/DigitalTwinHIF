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

from digital_twin.application.extraction_profiles import (
    CLASSIFY_SYSTEM,
    ORIGEN_HEURISTICA,
    ORIGEN_IA,
    ORIGEN_USUARIO,
    ExtractionPlan,
    build_instructions,
    classify_heuristic,
    clean_ai_classification,
    profile_from_type,
)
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
    fetched_at: str | None = None


class DocumentFetcherPort(Protocol):
    async def download(self, url: str, *, max_bytes: int) -> DownloadedFile: ...


class DocumentStorePort(Protocol):
    def save(self, doc: SourceDocument, content: bytes) -> None: ...
    def get(self, doc_id: str) -> tuple[SourceDocument, bytes] | None: ...
    def list_recent(self, limit: int = 20) -> list[SourceDocument]: ...
    def save_extract(self, extract: DocumentExtract) -> None: ...
    def get_extract(self, doc_id: str) -> DocumentExtract | None: ...


class OcrPort(Protocol):
    model_name: str

    async def read(self, content: bytes, content_type: str, filename: str) -> list[str]: ...


class TextModelPort(Protocol):
    model_name: str

    async def complete_json(self, system: str, user: str) -> dict[str, Any]: ...


class DraftToolModelPort(Protocol):
    model_name: str

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]] | None) -> Any: ...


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
        if file.fetched_at is not None:
            doc = replace(doc, fetched_at=file.fetched_at)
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


class ListRecentDocumentsUseCase:
    def __init__(self, store: DocumentStorePort) -> None:
        self._store = store

    def execute(self, limit: int = 20) -> list[SourceDocument]:
        return self._store.list_recent(max(1, min(limit, 50)))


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


_LIST_FIELDS = ("costos", "accesos", "pistas", "fases_semaforo", "demanda", "mitigaciones", "supuestos_clave")

_DRAFT_SYSTEM = (
    "Eres un asistente de ingeniería de tránsito. Extrae SOLO información presente en los documentos "
    "(texto OCR por página). No inventes ni calcules métricas. Responde SOLO JSON con claves: "
    "nombre, ubicacion (dirección), comuna, rango_horario, horizonte (objetos {valor, doc_id, page}); "
    "costos, accesos, pistas, fases_semaforo, demanda, mitigaciones, supuestos_clave (listas de {valor, doc_id, page}). "
    "'page' es el número de página (desde 1) donde aparece el dato literalmente. Omite lo que no esté en los documentos."
)

_MAX_DRAFT_TOOL_TURNS = 7
_MAX_DRAFT_CALLS_PER_TURN = 6
_MAX_GREP_MATCHES = 20
_MAX_PAGE_READ_SPAN = 3

_DRAFT_TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "list_documents",
            "description": "Lista los documentos disponibles con su doc_id, título, organismo, total de páginas y un extracto de la página 1.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "grep_documents",
            "description": (
                "Busca una expresión regular o palabra clave (insensible a mayúsculas) en TODAS las páginas "
                "de los documentos. Devuelve doc_id, page (1-based) y el fragmento de contexto."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "pattern": {"type": "string", "description": "Patrón regex o palabra clave (ej. 'inversi|UF|MUSD', 'comuna|ubicaci', 'punta|horario')."},
                    "doc_id": {"type": "string", "description": "Opcional: limitar búsqueda a un doc_id específico."},
                    "max_matches": {"type": "integer", "description": "Máximo de coincidencias a devolver (1 a 20, por defecto 12)."},
                },
                "required": ["pattern"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_pages",
            "description": "Lee el texto completo de 1 a 3 páginas consecutivas de un documento.",
            "parameters": {
                "type": "object",
                "properties": {
                    "doc_id": {"type": "string", "description": "ID del documento."},
                    "start_page": {"type": "integer", "description": "Página inicial (1-based)."},
                    "end_page": {"type": "integer", "description": "Página final inclusiva (máximo start_page + 2)."},
                },
                "required": ["doc_id", "start_page"],
            },
        },
    },
]


def _parse_json_object(text: str) -> dict[str, Any] | None:
    raw = (text or "").strip()
    if not raw:
        return None
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, flags=re.S | re.I)
    if fenced:
        raw = fenced.group(1).strip()
    elif not raw.startswith("{"):
        start, end = raw.find("{"), raw.rfind("}")
        if start != -1 and end > start:
            raw = raw[start : end + 1]
    try:
        parsed = json.loads(raw)
    except ValueError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _run_draft_tool(
    name: str, args: dict[str, Any], docs: dict[str, SourceDocument], extracts: dict[str, DocumentExtract]
) -> dict[str, Any]:
    if name == "list_documents":
        return {
            "documents": [
                {
                    "doc_id": d_id,
                    "title": docs[d_id].title,
                    "organismo": docs[d_id].organismo,
                    "pages": len(ext.pages),
                    "preview_p1": (ext.pages[0][:400] if ext.pages else ""),
                }
                for d_id, ext in extracts.items()
            ]
        }
    if name == "grep_documents":
        pattern = str(args.get("pattern") or "").strip()
        if not pattern:
            return {"error": "pattern requerido", "matches": []}
        target_doc = args.get("doc_id")
        try:
            limit = max(1, min(_MAX_GREP_MATCHES, int(args.get("max_matches") or 12)))
        except (TypeError, ValueError):
            limit = 12
        try:
            rx = re.compile(pattern, re.IGNORECASE)
        except re.error:
            rx = re.compile(re.escape(pattern), re.IGNORECASE)
        matches: list[dict[str, Any]] = []
        for d_id, ext in extracts.items():
            if isinstance(target_doc, str) and target_doc and d_id != target_doc:
                continue
            for page_idx, text in enumerate(ext.pages, start=1):
                for m in rx.finditer(text):
                    s = max(0, m.start() - 220)
                    e = min(len(text), m.end() + 220)
                    matches.append({
                        "doc_id": d_id,
                        "page": page_idx,
                        "match": m.group(0),
                        "snippet": " ".join(text[s:e].split()),
                    })
                    if len(matches) >= limit:
                        return {"pattern": pattern, "truncated": True, "matches": matches}
        return {"pattern": pattern, "truncated": False, "matches": matches}
    if name == "read_pages":
        d_id = str(args.get("doc_id") or "")
        ext = extracts.get(d_id)
        if ext is None:
            return {"error": f"doc_id '{d_id}' no existe"}
        total = len(ext.pages)
        if total == 0:
            return {"doc_id": d_id, "pages": []}
        try:
            start = max(1, min(total, int(args.get("start_page") or 1)))
        except (TypeError, ValueError):
            start = 1
        try:
            end_req = int(args.get("end_page") or start)
        except (TypeError, ValueError):
            end_req = start
        end = max(start, min(total, start + _MAX_PAGE_READ_SPAN - 1, end_req))
        return {
            "doc_id": d_id,
            "total_pages": total,
            "pages": [{"page": p, "text": ext.pages[p - 1][:6000]} for p in range(start, end + 1)],
        }
    return {"error": f"Herramienta desconocida: {name}"}


class DraftProjectFromDocumentsUseCase:
    def __init__(
        self,
        reader: ReadDocumentUseCase,
        text_model: TextModelPort,
        system_prompt: str | None = None,
        tool_model: DraftToolModelPort | None = None,
    ) -> None:
        self._system = system_prompt or _DRAFT_SYSTEM
        self._reader = reader
        self._text_model = text_model
        self._tool_model = tool_model

    async def _extract_with_tools(
        self,
        docs: dict[str, SourceDocument],
        extracts: dict[str, DocumentExtract],
        instrucciones: str,
    ) -> dict[str, Any] | None:
        if self._tool_model is None:
            return None
        inventory = "\n".join(
            f"- doc_id={d_id} | titulo={docs[d_id].title} | organismo={docs[d_id].organismo} | paginas={len(ext.pages)}\n"
            f"  extracto_p1: {(ext.pages[0][:350] if ext.pages else '').replace(chr(10), ' ')}"
            for d_id, ext in extracts.items()
        )
        messages: list[dict[str, Any]] = [
            {
                "role": "system",
                "content": (
                    f"{self._system}\n\n"
                    "Tienes herramientas locales para inspeccionar TODAS las páginas (`list_documents`, `grep_documents`, `read_pages`). "
                    "Úsalas iterativamente para ubicar dirección/comuna, costos/inversión (UF/MUSD/presupuesto), rango horario, "
                    "horizonte/plazo, accesos, pistas, semáforos, demanda, mitigaciones y supuestos clave. "
                    "Cuando termines, responde ÚNICAMENTE el objeto JSON final sin markdown."
                ),
            },
            {
                "role": "user",
                "content": f"Instrucciones: {instrucciones or '(ninguna)'}\n\nDocumentos disponibles:\n{inventory}",
            },
        ]
        try:
            for _ in range(_MAX_DRAFT_TOOL_TURNS):
                turn = await self._tool_model.chat(messages, _DRAFT_TOOLS)
                tool_calls = getattr(turn, "tool_calls", ()) or ()
                content = str(getattr(turn, "content", "") or "")
                if not tool_calls:
                    return _parse_json_object(content)
                calls = list(tool_calls)[:_MAX_DRAFT_CALLS_PER_TURN]
                messages.append({
                    "role": "assistant",
                    "content": content or "",
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.name,
                                "arguments": json.dumps(tc.arguments, ensure_ascii=False),
                            },
                        }
                        for tc in calls
                    ],
                })
                for tc in calls:
                    res = _run_draft_tool(tc.name, tc.arguments, docs, extracts)
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "content": json.dumps(res, ensure_ascii=False),
                    })
            messages.append({
                "role": "user",
                "content": "Emite ahora ÚNICAMENTE el objeto JSON consolidado con los datos encontrados y sus citas {valor, doc_id, page}.",
            })
            final_turn = await self._tool_model.chat(messages, None)
            return _parse_json_object(str(getattr(final_turn, "content", "") or ""))
        except Exception:
            return None

    async def _classify(
        self,
        docs: dict[str, SourceDocument],
        extracts: dict[str, DocumentExtract],
        tipo: str,
    ) -> ExtractionPlan:
        """Tipo elegido por el usuario > IA (validada) > heurística por palabras clave."""
        titles = " ".join(d.title for d in docs.values())
        sample = "\n".join(
            f"[{d_id} p{i}] {t[:1200]}"
            for d_id, e in extracts.items()
            for i, t in enumerate(e.pages[:3], start=1)
        )[:9000]
        chosen = profile_from_type(tipo)
        ai: tuple[Any, str, tuple[str, ...]] | None = None
        try:
            ai = clean_ai_classification(
                await self._text_model.complete_json(
                    CLASSIFY_SYSTEM,
                    f"Tipo elegido por el usuario: {tipo or '(ninguno)'}\nTítulos: {titles}\n\n{sample}",
                )
            )
        except Exception:
            ai = None
        if chosen is not None:
            focos = ai[2] if ai else ()
            return ExtractionPlan(chosen, tipo.strip()[:80], ORIGEN_USUARIO, focos)
        if ai is not None:
            return ExtractionPlan(ai[0], ai[1], ORIGEN_IA, ai[2])
        prof = classify_heuristic(f"{titles}\n{sample}", title=titles)
        return ExtractionPlan(prof, prof.label, ORIGEN_HEURISTICA)

    async def execute(
        self, document_ids: list[str], instrucciones: str = "", tipo: str = ""
    ) -> tuple[ProjectDraft, list[SourceDocument]]:
        draft, docs, _ = await self.execute_detailed(document_ids, instrucciones, tipo)
        return draft, docs

    async def execute_detailed(
        self, document_ids: list[str], instrucciones: str = "", tipo: str = ""
    ) -> tuple[ProjectDraft, list[SourceDocument], ExtractionPlan]:
        if not document_ids:
            raise DomainValidationError("Indica al menos un documento (document_ids).")
        docs: dict[str, SourceDocument] = {}
        extracts: dict[str, DocumentExtract] = {}
        for doc_id in document_ids:
            doc, extract = await self._reader.execute(doc_id)
            docs[doc.id] = doc
            extracts[doc.id] = extract
        plan = await self._classify(docs, extracts, tipo)
        instrucciones = build_instructions(plan, instrucciones)
        raw = await self._extract_with_tools(docs, extracts, instrucciones)
        if raw is None:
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
        return draft, list(docs.values()), plan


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

