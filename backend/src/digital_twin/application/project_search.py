"""Búsqueda unificada y vista previa de proyectos/antecedentes públicos (Firecrawl + Croma + catálogo)."""

from __future__ import annotations

import asyncio
import re
import unicodedata
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import urljoin, urlparse

from digital_twin.application.data_agent import WEB_SEARCH, Budget, CromaGateway, ToolError
from digital_twin.application.documents import get_registry, validate_document_url
from digital_twin.application.organismos import find_by_host
from digital_twin.domain.errors import DomainError, DomainValidationError

DOC_CATEGORIES = (
    "obra_proyecto",
    "estudio_impacto",
    "bases_licitacion",
    "normativa_manual",
    "administrativo_otro",
)

_SITE_SCOPES: dict[str, str] = {
    "todos": (
        "site:concesiones.mop.gob.cl OR site:vialidad.mop.gob.cl OR site:mop.gob.cl "
        "OR site:seia.sea.gob.cl OR site:sea.gob.cl OR site:diariooficial.interior.gob.cl OR site:bcn.cl"
    ),
    "mop": "site:concesiones.mop.gob.cl OR site:vialidad.mop.gob.cl OR site:mop.gob.cl",
    "sea": "site:seia.sea.gob.cl OR site:sea.gob.cl OR site:firma.sea.gob.cl",
}
_MD_LINK_RE = re.compile(r"\[[^\]]*\]\((https?://[^)\s]+)\)")
_URL_RE = re.compile(r"https?://[^\s<>\"')]+")


class WebSearchPort(Protocol):
    async def search(self, query: str, *, limit: int = 20) -> list[dict[str, Any]]: ...


class WebPreviewPort(Protocol):
    async def scrape(self, url: str) -> dict[str, Any]: ...


class UrlHealthPort(Protocol):
    async def is_alive(self, url: str) -> bool: ...


@dataclass(frozen=True)
class PublicProjectHit:
    title: str
    url: str
    organismo: str
    snippet: str
    is_pdf: bool
    source: str
    status: str = "publicado"
    doc_category: str | None = None
    is_specific_work: bool | None = None
    simulability: str | None = None
    why_category: str = ""


@dataclass(frozen=True)
class PublicProjectSearchResult:
    query: str
    organismo: str
    mode: str
    hits: tuple[PublicProjectHit, ...]
    note: str = ""


@dataclass(frozen=True)
class PublicDocumentPreview:
    url: str
    title: str
    organismo: str
    source: str
    is_pdf: bool
    summary: str
    linked_pdfs: tuple[PublicProjectHit, ...] = ()
    mode: str = "metadata"
    note: str = ""


def _norm(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(ch)
    )


_NOISE_PATTERNS = (
    "repositoriodirplan.mop.gob.cl",
    "cambio de representante legal",
    "antecedentes legales",
    "comision receptora",
    "gobierno inaugura",
    "core aprueba",
    "abre ofertas economicas",
    "informe de estado mensual",
    "inspeccion submarina",
    "poza de abrigo",
    "isotopic",
    "programa penitenciario",
    "comisaria",
    "firma realizada",
    "anuncia acuerdo",
    "anuncio que este domingo",
    "subsecretario de obras",
    "diptico_",
    "alcantarillado aguas",
    "edificio ex aduana",
    "edificio intendencia",
    "edificio esmeralda",
    "oficina de partes",
    "calidad del aire",
    "seremi de energia",
    "estaciones de monitoreo",
    "energia neta cero",
    "fono:",
    "fonos:",
    "fax:",
)

_BOILERPLATE_SUFFIX_RE = re.compile(
    r"\s*(?:\||-|–)\s*(?:Dirección General de Concesiones|MOP|SEA|SEIA|BCN|LeyChile).*$",
    re.I,
)
_QUOTED_NAME_RE = re.compile(r'[“"«]([^”"»]{6,120})[”"»]')
_WORK_PHRASE_RE = re.compile(
    r"\b((?:Proyecto(?:\s+Inmobiliario)?|Concesión|Condominio|Edificio|Mejoramiento|"
    r"Ampliación|Construcción|Teleférico|Hospital|Centro\s+Comercial|Parque|Ruta\s+[A-Za-z0-9-]+)"
    r"[^.;\n]{4,100})",
    re.I,
)
_BAD_TITLE_RE = re.compile(
    r"(?:\bUTC\b|Razón:\s*Firma|^\d{2}-\d{2}-\d{4}|^EIA_\d+|^ORD_N_|^RE_\d+|^Diptico_|^FIG\d+_|"
    r"Tel[eé]fono|Fonos?|Fax\b|^Of\.\s*\d+|^CAP[ÍI]TULO\s+\d+|^ANEXO\s+\d|"
    r"Servicio de Evaluación Ambiental|Ilustre Municipalidad|Alcald[ií]a|Gobierno Regional|"
    r"^Región de\b|DE:\s*SR\.|Solicitud de Revisión|Informe consolidado|Expediente del Proyecto|"
    r"^Documento\s*-)",
    re.I,
)


def _extract_work_title(raw_title: str, snippet: str, url: str) -> str:
    clean = _BOILERPLATE_SUFFIX_RE.sub("", (raw_title or "").strip()).strip(" |.-–…")
    if clean and not _BAD_TITLE_RE.search(clean) and len(clean) >= 8:
        return clean[:220]

    for source_text in (raw_title or "", snippet or ""):
        m = _QUOTED_NAME_RE.search(source_text)
        if m:
            candidate = m.group(1).strip(" |.-–")
            if len(candidate) >= 6 and not _BAD_TITLE_RE.search(candidate):
                return candidate[:220]

    for source_text in (snippet or "", raw_title or ""):
        m = _WORK_PHRASE_RE.search(source_text)
        if m:
            candidate = m.group(1).strip(" |.-–,")
            if len(candidate) >= 10:
                return candidate[:220]

    seg = urlparse(url).path.rsplit("/", 1)[-1]
    seg = re.sub(r"\.pdf$", "", seg, flags=re.I)
    seg = re.sub(r"^[0-9a-f]{3,6}_", "", seg, flags=re.I)
    seg = seg.replace("_", " ").replace("-", " ").strip()
    if len(seg) >= 6 and not seg.isdigit():
        return seg[:220]
    return (clean or raw_title or url).strip()[:220]


def _is_noise_hit(title: str, snippet: str, url: str) -> bool:
    text = _norm(f"{title} {snippet} {url}")
    return any(p in text for p in _NOISE_PATTERNS)


def _organismo_label(url: str, fallback: str = "") -> str:
    host = (urlparse(url).hostname or "").lower()
    if "concesiones.mop.gob.cl" in host:
        return "MOP Concesiones"
    if "vialidad.mop.gob.cl" in host:
        return "MOP Vialidad"
    if "mop.gob.cl" in host:
        return "MOP"
    if "sea.gob.cl" in host:
        return "SEA / SEIA"
    if "diariooficial" in host:
        return "Diario Oficial"
    if "bcn.cl" in host or "leychile" in host:
        return "BCN / LeyChile"
    if "sectra" in host or "mtt.gob.cl" in host or "uoct" in host:
        return "MTT / SECTRA"
    if "serviu" in host or "minvu" in host:
        return "SERVIU / MINVU"
    reg = get_registry()
    if reg is not None and host:
        org = find_by_host(reg, host)
        if org is not None:
            return org.sigla or org.nombre
    return fallback or host or "Organismo oficial"


def classify_public_hit(
    title: str, snippet: str, url: str = "", organismo: str = ""
) -> tuple[str | None, bool | None, str | None, str]:
    """Preclasificación conservadora pre-OCR sobre metadatos (nunca asigna 'alta' sin leer el PDF)."""
    text = _norm(f"{title} {snippet} {url} {organismo}")

    if any(
        k in text
        for k in (
            "manual de carreteras",
            "manual de seguridad vial",
            "manual de senalizacion",
            "guia metodologica",
            "instructivo general",
            "norma tecnica",
            "modificatoria del manual",
        )
    ):
        return (
            "normativa_manual",
            False,
            "solo_referencia",
            "Manual o normativa técnica general.",
        )

    if any(k in text for k in ("eistu", "imiv", "estudio de impacto", "mitigacion vial", "mitigaciones viales")):
        return (
            "estudio_impacto",
            True,
            "parcial",
            "Estudio o mitigaciones viales identificables en metadatos.",
        )

    if any(k in text for k in ("rca", "califica ambientalmente", "calificacion ambiental")):
        return (
            "estudio_impacto",
            None,
            None,
            "Antecedente ambiental (SEIA); verificar si contiene medidas viales.",
        )

    if any(k in text for k in ("bases de licitacion", "bases generales", "bases administrativas")):
        if any(k in text for k in ("bases generales", "bases tipo", "bases administrativas")):
            return (
                "bases_licitacion",
                False,
                "solo_referencia",
                "Bases generales o administrativas de licitación.",
            )
        if any(k in text for k in ("ruta", "concesion", "enlace", "puente", "autopista", "avamb", "cpt")):
            return (
                "bases_licitacion",
                True,
                "parcial",
                "Bases de licitación asociadas a una concesión o tramo.",
            )
        return (
            "bases_licitacion",
            None,
            None,
            "Bases de licitación; verificar si incluyen antecedentes técnicos del tramo.",
        )

    if any(
        k in text
        for k in (
            "reconocimiento de costos",
            "multa",
            "prorroga de plazo",
            "convenio ad refer",
            "designa",
            "comision receptora",
        )
    ):
        return (
            "administrativo_otro",
            None,
            "solo_referencia",
            "Acto administrativo o contractual sin señal de intervención vial.",
        )

    if any(
        k in text
        for k in (
            "ampliacion",
            "mejoramiento",
            "construccion",
            "enlace",
            "tercera pista",
            "corredor",
            "paso desnivel",
            "concesion ruta",
            "ruta ",
            "costanera",
            "tajamar",
            "circunvalacion",
            "condominio",
            "proyecto inmobiliario",
            "edificio",
            "centro comercial",
            "mall",
            "hospital",
            "teleferico",
            "terminal",
            "estacionamiento",
        )
    ):
        return (
            "obra_proyecto",
            True,
            "parcial",
            "Proyecto urbano o de infraestructura identificable en metadatos.",
        )

    return (None, None, None, "Metadatos insuficientes para preclasificar; revisar documento.")


# Documentos oficiales verificados (200 OK) como respaldo inmediato offline o cuando Firecrawl/Croma no responden.
VERIFIED_MOP_CATALOG: tuple[PublicProjectHit, ...] = (
    PublicProjectHit(
        title="Decreto Supremo MOP N.º 318 (2013) — Programa Santiago Centro-Oriente / Costanera / Tajamar",
        url="https://concesiones.mop.gob.cl/uploads/sites/4/2025/01/Decreto-Supremo-N%C2%B0-318-2013.pdf",
        organismo="MOP Concesiones",
        snippet="Modificación de obras y mitigaciones viales del programa Santiago Centro-Oriente (Nueva Tajamar, Andrés Bello, Costanera).",
        is_pdf=True,
        source="mop",
        doc_category="obra_proyecto",
        is_specific_work=True,
        simulability="parcial",
        why_category="Decreto de obras y mitigaciones en eje Costanera / Tajamar.",
    ),
    PublicProjectHit(
        title="Bases de licitación Ruta 43 — Coquimbo / Ovalle (MOP Concesiones)",
        url="https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Bases-de-Licitacion-R43.pdf",
        organismo="MOP Concesiones",
        snippet="Bases generales de concesión vial Ruta 43 con especificaciones de capacidad, nivel de servicio y trazado.",
        is_pdf=True,
        source="mop",
        doc_category="bases_licitacion",
        is_specific_work=True,
        simulability="parcial",
        why_category="Bases de licitación de concesión específica (Ruta 43).",
    ),
    PublicProjectHit(
        title="Bases de licitación Parte 3 — Tercera Pista Américo Vespucio / AVAMB",
        url="https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Bases-de-Licitacion-Parte-3-3%C2%B0AVAMB.pdf",
        organismo="MOP Concesiones",
        snippet="Ampliación de capacidad vial y gestión de pistas en autopista urbana concesionada.",
        is_pdf=True,
        source="mop",
        doc_category="bases_licitacion",
        is_specific_work=True,
        simulability="parcial",
        why_category="Bases de licitación para ampliación de pistas (AVAMB).",
    ),
    PublicProjectHit(
        title="Bases de licitación Parte 4 — Concesión Puente Industrial / CPT",
        url="https://concesiones.mop.gob.cl/uploads/sites/4/2025/02/CPT-Bases-de-Licitacion-Parte-4.pdf",
        organismo="MOP Concesiones",
        snippet="Especificaciones técnicas y estándares operacionales de proyecto concesionado.",
        is_pdf=True,
        source="mop",
        doc_category="bases_licitacion",
        is_specific_work=True,
        simulability="parcial",
        why_category="Bases de licitación de proyecto concesionado (requiere ubicar tramo).",
    ),
    PublicProjectHit(
        title="Manual de Seguridad Vial Autopista Central — Anexo N.º 5 (RSO)",
        url="https://concesiones.mop.gob.cl/uploads/sites/4/2025/01/Anexo-N%C2%B05-Manual-de-Seguridad-Vial-de-Autopista-Central-RSO.pdf",
        organismo="MOP Concesiones",
        snippet="Criterios de seguridad vial, señalización y operación en accesos y enlaces.",
        is_pdf=True,
        source="mop",
        doc_category="normativa_manual",
        is_specific_work=False,
        simulability="solo_referencia",
        why_category="Manual técnico de seguridad vial; referencia normativa, no intervención puntual.",
    ),
    PublicProjectHit(
        title="Publicación Diario Oficial — Concesión Ruta G-21 (2019)",
        url="https://concesiones.mop.gob.cl/uploads/sites/4/2025/03/Publicacion-DO-02-04-2019-RutaG21.pdf",
        organismo="MOP Concesiones",
        snippet="Extracto oficial de proyecto vial Ruta G-21 publicado en Diario Oficial.",
        is_pdf=True,
        source="mop",
        doc_category="obra_proyecto",
        is_specific_work=True,
        simulability="parcial",
        why_category="Publicación oficial de proyecto vial Ruta G-21.",
    ),
    PublicProjectHit(
        title="Calificación ambiental de proyecto — Sistema de Evaluación de Impacto Ambiental (SEA)",
        url="https://firma.sea.gob.cl/publicaciones/2025/11/05/1762356102_2166794882",
        organismo="SEA",
        snippet="Resolución de calificación ambiental (RCA) publicada en plataforma oficial SEA.",
        is_pdf=True,
        source="sea",
        doc_category="estudio_impacto",
        is_specific_work=None,
        simulability=None,
        why_category="Resolución de calificación ambiental; verificar si incluye mitigaciones viales.",
    ),
    PublicProjectHit(
        title="Resoluciones sobre Manual de Carreteras — Diario Oficial (2026)",
        url="https://www.diariooficial.interior.gob.cl/publicaciones/2026/06/11/44472/01/2819236.pdf",
        organismo="Diario Oficial",
        snippet="Normativa vigente de diseño geométrico y capacidad vial del Manual de Carreteras MOP.",
        is_pdf=True,
        source="diario_oficial",
        doc_category="normativa_manual",
        is_specific_work=False,
        simulability="solo_referencia",
        why_category="Normativa general del Manual de Carreteras; solo referencia técnica.",
    ),
)

_NORM_HINTS = ("decreto", "d.s.", "ds ", "ley", "resolucion", "resolución", "norma", "318")


def _is_pdf_url(url: str) -> bool:
    low = url.lower()
    if low.endswith(".pdf") or ".pdf?" in low or ".pdf#" in low:
        return True
    parsed = urlparse(low)
    # firma.sea.gob.cl sirve documentos PDF oficiales sin extensión en la URL.
    return parsed.hostname == "firma.sea.gob.cl" and parsed.path.startswith("/publicaciones/")


def _is_allowed_url(url: str) -> bool:
    try:
        validate_document_url(url)
        return True
    except DomainValidationError:
        return False


def _source_tag(url: str) -> str:
    host = (urlparse(url).hostname or "").lower()
    if "mop.gob.cl" in host:
        return "mop"
    if "sea.gob.cl" in host:
        return "sea"
    if "bcn.cl" in host or "leychile" in host:
        return "leychile"
    if "diariooficial" in host:
        return "diario_oficial"
    return "organismo"


def _make_hit(url: str, title: str, snippet: str, organismo_fallback: str = "") -> PublicProjectHit:
    org_lbl = _organismo_label(url, organismo_fallback)
    real_title = _extract_work_title(title, snippet, url)
    cat, spec, sim, why = classify_public_hit(f"{title} {real_title}", snippet, url, org_lbl)
    return PublicProjectHit(
        title=real_title,
        url=url,
        organismo=org_lbl,
        snippet=snippet.strip()[:320],
        is_pdf=_is_pdf_url(url),
        source=_source_tag(url),
        doc_category=cat,
        is_specific_work=spec,
        simulability=sim,
        why_category=why,
    )


def _search_catalog(query: str, organismo: str, limit: int) -> list[PublicProjectHit]:
    tokens = [t for t in _norm(query).split() if len(t) >= 2]
    org_norm = _norm(organismo)
    scored: list[tuple[int, PublicProjectHit]] = []
    for hit in VERIFIED_MOP_CATALOG:
        if org_norm and org_norm not in ("todos", "all"):
            org_match = org_norm in _norm(hit.organismo) or org_norm == _norm(hit.source)
            if not org_match:
                continue
        hay = _norm(f"{hit.title} {hit.organismo} {hit.snippet} {hit.url}")
        score = sum(1 for tok in tokens if tok in hay) if tokens else 1
        if score > 0:
            scored.append((score, hit))
    if not scored and not tokens:
        return list(VERIFIED_MOP_CATALOG[:limit])
    scored.sort(key=lambda pair: (-pair[0], not pair[1].is_pdf))
    return [hit for _, hit in scored[:limit]]


def _extract_web_hits(items: list[dict[str, Any]], organismo_label: str) -> list[PublicProjectHit]:
    hits: list[PublicProjectHit] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or item.get("link") or "").strip()
        if not url or not _is_allowed_url(url):
            continue
        title = str(item.get("title") or item.get("name") or url).strip()
        snippet = str(
            item.get("snippet") or item.get("description") or item.get("summary") or ""
        ).strip()
        if _is_noise_hit(title, snippet, url):
            continue
        hits.append(_make_hit(url, title, snippet, str(item.get("organismo") or organismo_label)))
    return hits


def _extract_croma_items(data: dict[str, Any]) -> list[dict[str, Any]]:
    raw_items: list[dict[str, Any]] = []
    for key in ("results", "items", "data", "hits"):
        val = data.get(key)
        if isinstance(val, list):
            raw_items.extend(x for x in val if isinstance(x, dict))
    return raw_items


def _extract_norm_hits(data: dict[str, Any]) -> list[PublicProjectHit]:
    raw_items = data.get("results") or data.get("norms") or data.get("items") or []
    if not isinstance(raw_items, list):
        return []
    hits: list[PublicProjectHit] = []
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        url = str(item.get("url") or "").strip()
        if not url and item.get("norm_id"):
            url = f"https://www.bcn.cl/leychile/navegar?idNorma={item['norm_id']}"
        if not url or not _is_allowed_url(url):
            continue
        title = str(item.get("title") or item.get("name") or f"Norma {item.get('number', '')}".strip()).strip()
        snippet = str(item.get("summary") or item.get("organism") or "Normativa oficial LeyChile / BCN").strip()
        hits.append(_make_hit(url, title, snippet, str(item.get("organism") or "BCN / LeyChile")))
    return hits


def _interleave(a: list[PublicProjectHit], b: list[PublicProjectHit]) -> list[PublicProjectHit]:
    out: list[PublicProjectHit] = []
    for i in range(max(len(a), len(b))):
        if i < len(a):
            out.append(a[i])
        if i < len(b):
            out.append(b[i])
    return out


def _rank_key(h: PublicProjectHit) -> int:
    return 0 if h.simulability == "parcial" else (1 if h.simulability is None else 2)


class SearchPublicProjectsUseCase:
    """Busca proyectos/antecedentes públicos vía Firecrawl + Croma (con respaldo local verificado)."""

    def __init__(
        self,
        croma: CromaGateway | None = None,
        web_search: WebSearchPort | None = None,
        url_health: UrlHealthPort | None = None,
    ) -> None:
        self._croma = croma
        self._web_search = web_search
        self._url_health = url_health

    async def _firecrawl_queries(self, q: str, org: str, lim: int) -> list[PublicProjectHit]:
        assert self._web_search is not None
        mop_q = (
            f'{q} ("concesión" OR "vial" OR "acceso" OR "tránsito" OR "ruta" OR "mejoramiento" OR "ampliación") '
            f"(site:concesiones.mop.gob.cl OR site:vialidad.mop.gob.cl OR site:sectra.gob.cl) "
            f"-site:repositoriodirplan.mop.gob.cl"
        )
        seia_q = (
            f'{q} ("IMIV" OR "EISTU" OR "impacto vial" OR "proyecto inmobiliario" OR "condominio" OR '
            f'"edificio" OR "centro comercial" OR "hospital") '
            f'(site:seia.sea.gob.cl OR site:firma.sea.gob.cl) -"representante legal" -"antecedentes legales"'
        )
        if org == "mop":
            return _extract_web_hits(await self._web_search.search(mop_q, limit=lim), "")
        if org == "sea":
            return _extract_web_hits(await self._web_search.search(seia_q, limit=lim), "")
        sub_lim = max(6, lim // 2 + 2)
        mop_res, seia_res = await asyncio.gather(
            self._web_search.search(mop_q, limit=sub_lim),
            self._web_search.search(seia_q, limit=sub_lim),
            return_exceptions=True,
        )
        mop_hits = _extract_web_hits(mop_res, "") if isinstance(mop_res, list) else []
        seia_hits = _extract_web_hits(seia_res, "") if isinstance(seia_res, list) else []
        if not mop_hits and not seia_hits:
            for err in (mop_res, seia_res):
                if isinstance(err, DomainError):
                    raise err
        return _interleave(mop_hits, seia_hits)

    async def execute(
        self, query: str, *, organismo: str = "todos", limit: int = 20
    ) -> PublicProjectSearchResult:
        q = query.strip()
        if len(q) < 2:
            raise DomainValidationError("Ingresa al menos 2 caracteres para buscar proyectos.")
        org = (organismo or "todos").strip().lower()
        lim = max(1, min(int(limit), 20))

        collected: list[PublicProjectHit] = []
        seen: set[str] = set()

        def add_hits(items: list[PublicProjectHit]) -> None:
            for h in items:
                if len(collected) >= lim:
                    break
                if not h.is_pdf:  # descarte automático de fichas sin PDF
                    continue
                if h.url not in seen:
                    seen.add(h.url)
                    collected.append(h)

        used_firecrawl = False
        firecrawl_err = ""
        if self._web_search is not None:
            try:
                fc_hits = await self._firecrawl_queries(q, org, lim)
                add_hits(fc_hits)
                used_firecrawl = len(collected) > 0
            except DomainError as exc:
                firecrawl_err = str(exc)

        used_croma = False
        croma_err = ""
        if self._croma is not None and len(collected) < lim:
            budget = Budget(max_steps=4, per_endpoint=2, timeout_s=20.0)
            croma_lim = min(10, lim - len(collected))
            params: dict[str, Any] = {
                "query": f"{q} pdf" if "pdf" not in q.lower() else q,
                "limit": croma_lim,
            }
            if org and org not in ("todos", "all"):
                params["organismo"] = org
            try:
                data, _cached = await self._croma.call(WEB_SEARCH, params, budget)
                used_croma = True
                add_hits(_extract_web_hits(_extract_croma_items(data), org.upper() if org != "todos" else ""))
            except ToolError as exc:
                croma_err = str(exc)

            if len(collected) < lim and any(tok in q.lower() for tok in _NORM_HINTS):
                try:
                    ndata, _ = await self._croma.call(
                        "/cl/leychile/norms-search/v1", {"query": q, "per_page": 4}, budget
                    )
                    used_croma = True
                    add_hits(_extract_norm_hits(ndata))
                except ToolError:
                    pass

        add_hits(_search_catalog(q, org, lim))

        if used_firecrawl:
            mode = "firecrawl"
            note = "Búsqueda unificada en organismos oficiales vía Firecrawl."
        elif used_croma and not croma_err:
            mode = "croma"
            note = "Resultados filtrados contra dominios oficiales verificados vía Croma."
        else:
            mode = "catalogo_verificado"
            reason = firecrawl_err or croma_err or "sin buscador externo configurado"
            note = f"Mostrando catálogo oficial verificado ({reason})."

        if not collected:
            note = "Ningún resultado tiene PDF oficial; se descartaron las fichas sin documento."
        works_only = [
            h
            for h in collected
            if h.doc_category not in ("normativa_manual", "administrativo_otro")
            and h.simulability != "solo_referencia"
            and h.is_specific_work is not False
        ]
        final_hits = works_only if works_only else collected
        if self._url_health is not None and final_hits:
            pdf_indices = [idx for idx, h in enumerate(final_hits) if h.is_pdf]
            if pdf_indices:
                checks = await asyncio.gather(
                    *(self._url_health.is_alive(final_hits[idx].url) for idx in pdf_indices),
                    return_exceptions=True,
                )
                dead = {
                    pdf_indices[pos]
                    for pos, res in enumerate(checks)
                    if res is not True
                }
                final_hits = [h for idx, h in enumerate(final_hits) if idx not in dead]
        final_hits.sort(key=_rank_key)
        return PublicProjectSearchResult(
            query=q,
            organismo=org,
            mode=mode,
            hits=tuple(final_hits[:lim]),
            note=note,
        )


def _clean_summary(markdown: str, max_chars: int = 1500) -> str:
    if not markdown:
        return ""
    lines = [ln.strip() for ln in markdown.splitlines() if ln.strip()]
    joined = "\n".join(lines)
    if len(joined) <= max_chars:
        return joined
    return joined[:max_chars].rsplit(" ", 1)[0] + "…"


class PreviewPublicDocumentUseCase:
    """Genera una vista previa rápida de una fuente oficial y extrae PDFs enlazados dentro de la ficha."""

    def __init__(
        self,
        web_preview: WebPreviewPort | None = None,
        url_health: UrlHealthPort | None = None,
    ) -> None:
        self._web_preview = web_preview
        self._url_health = url_health

    async def execute(self, url: str) -> PublicDocumentPreview:
        target = url.strip()
        validate_document_url(target)
        organismo = _organismo_label(target)
        source = _source_tag(target)
        is_pdf = _is_pdf_url(target)
        fallback_title = urlparse(target).path.rsplit("/", 1)[-1] or organismo

        if self._web_preview is None:
            return PublicDocumentPreview(
                url=target,
                title=fallback_title,
                organismo=organismo,
                source=source,
                is_pdf=is_pdf,
                summary="",
                linked_pdfs=(),
                mode="metadata",
                note="Vista previa enriquecida no configurada; puedes abrir la fuente oficial o agregar el PDF directamente.",
            )

        try:
            scraped = await self._web_preview.scrape(target)
        except DomainError as exc:
            return PublicDocumentPreview(
                url=target,
                title=fallback_title,
                organismo=organismo,
                source=source,
                is_pdf=is_pdf,
                summary="",
                linked_pdfs=(),
                mode="metadata",
                note=f"No se pudo cargar la vista previa ({exc}); puedes abrir la fuente oficial.",
            )

        meta = scraped.get("metadata") if isinstance(scraped.get("metadata"), dict) else {}
        title = str(meta.get("title") or scraped.get("title") or fallback_title).strip()[:220]
        markdown = str(scraped.get("markdown") or "").strip()
        summary = _clean_summary(markdown)

        raw_links: list[tuple[str, str]] = []
        links_field = scraped.get("links")
        if isinstance(links_field, list):
            for lk in links_field:
                if isinstance(lk, str):
                    raw_links.append((lk, ""))
                elif isinstance(lk, dict) and isinstance(lk.get("url"), str):
                    raw_links.append((lk["url"], str(lk.get("text") or lk.get("title") or "")))
        for m in _MD_LINK_RE.finditer(markdown):
            raw_links.append((m.group(1), ""))
        for m in _URL_RE.finditer(markdown):
            raw_links.append((m.group(0), ""))

        linked: list[PublicProjectHit] = []
        seen: set[str] = {target}
        for raw_u, label in raw_links:
            resolved = urljoin(target, raw_u.strip().rstrip(".,;"))
            if resolved in seen or not _is_allowed_url(resolved) or not _is_pdf_url(resolved):
                continue
            seen.add(resolved)
            pdf_title = label.strip() or (urlparse(resolved).path.rsplit("/", 1)[-1] or resolved)
            linked.append(_make_hit(resolved, pdf_title, f"PDF enlazado desde {title}"))
            if len(linked) >= 12:
                break

        if self._url_health is not None and linked:
            checks = await asyncio.gather(
                *(self._url_health.is_alive(p.url) for p in linked),
                return_exceptions=True,
            )
            linked = [p for p, ok in zip(linked, checks) if ok is True]

        note = (
            f"Vista previa vía Firecrawl ({len(linked)} PDF(s) oficial(es) detectado(s) en la ficha)."
            if linked
            else "Vista previa vía Firecrawl."
        )
        return PublicDocumentPreview(
            url=target,
            title=title,
            organismo=organismo,
            source=source,
            is_pdf=is_pdf,
            summary=summary,
            linked_pdfs=tuple(linked),
            mode="firecrawl",
            note=note,
        )
