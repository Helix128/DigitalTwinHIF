"""Búsqueda de proyectos y antecedentes públicos vía Croma (MOP/SEA/LeyChile) con respaldo verificado."""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlparse

from digital_twin.application.data_agent import WEB_SEARCH, Budget, CromaGateway, ToolError
from digital_twin.application.documents import validate_document_url
from digital_twin.domain.errors import DomainValidationError

DOC_CATEGORIES = (
    "obra_proyecto",
    "estudio_impacto",
    "bases_licitacion",
    "normativa_manual",
    "administrativo_otro",
)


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


def _norm(text: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFKD", text.casefold()) if not unicodedata.combining(ch)
    )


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
        )
    ):
        return (
            "obra_proyecto",
            True,
            "parcial",
            "Intervención o concesión vial identificable en metadatos.",
        )

    return (None, None, None, "Metadatos insuficientes para preclasificar; revisar documento.")


# Documentos oficiales verificados (200 OK) como respaldo inmediato offline o cuando Croma no responde.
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
    return low.endswith(".pdf") or ".pdf?" in low or ".pdf#" in low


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


def _extract_web_hits(data: dict[str, Any], organismo_label: str) -> list[PublicProjectHit]:
    raw_items: list[dict[str, Any]] = []
    for key in ("results", "items", "data", "hits"):
        val = data.get(key)
        if isinstance(val, list):
            raw_items.extend(x for x in val if isinstance(x, dict))
    hits: list[PublicProjectHit] = []
    for item in raw_items:
        url = str(item.get("url") or item.get("link") or "").strip()
        if not url or not _is_allowed_url(url):
            continue
        title = str(item.get("title") or item.get("name") or url).strip()[:220]
        snippet = str(item.get("snippet") or item.get("description") or item.get("summary") or "").strip()[:320]
        org_lbl = str(item.get("organismo") or organismo_label or _source_tag(url).upper())
        cat, spec, sim, why = classify_public_hit(title, snippet, url, org_lbl)
        hits.append(
            PublicProjectHit(
                title=title,
                url=url,
                organismo=org_lbl,
                snippet=snippet,
                is_pdf=_is_pdf_url(url),
                source=_source_tag(url),
                doc_category=cat,
                is_specific_work=spec,
                simulability=sim,
                why_category=why,
            )
        )
    return hits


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
        title = str(item.get("title") or item.get("name") or f"Norma {item.get('number', '')}".strip()).strip()[:220]
        snippet = str(item.get("summary") or item.get("organism") or "Normativa oficial LeyChile / BCN").strip()[:320]
        org_lbl = str(item.get("organism") or "BCN / LeyChile")
        cat, spec, sim, why = classify_public_hit(title, snippet, url, org_lbl)
        hits.append(
            PublicProjectHit(
                title=title,
                url=url,
                organismo=org_lbl,
                snippet=snippet,
                is_pdf=_is_pdf_url(url),
                source="leychile",
                doc_category=cat,
                is_specific_work=spec,
                simulability=sim,
                why_category=why,
            )
        )
    return hits


class SearchPublicProjectsUseCase:
    """Busca proyectos/antecedentes públicos vía Croma (con respaldo local verificado)."""

    def __init__(self, croma: CromaGateway | None = None) -> None:
        self._croma = croma

    async def execute(
        self, query: str, *, organismo: str = "mop", limit: int = 8
    ) -> PublicProjectSearchResult:
        q = query.strip()
        if len(q) < 2:
            raise DomainValidationError("Ingresa al menos 2 caracteres para buscar proyectos.")
        org = (organismo or "mop").strip().lower()
        lim = max(1, min(int(limit), 12))

        if self._croma is None:
            hits = _search_catalog(q, org, lim)
            return PublicProjectSearchResult(
                query=q,
                organismo=org,
                mode="catalogo_verificado",
                hits=tuple(hits),
                note="Mostrando documentos oficiales verificados del catálogo local (Croma no configurado).",
            )

        budget = Budget(max_steps=4, per_endpoint=2, timeout_s=20.0)
        collected: list[PublicProjectHit] = []
        seen: set[str] = set()
        used_croma = False
        croma_err = ""

        params: dict[str, Any] = {"query": f"{q} pdf" if "pdf" not in q.lower() else q, "limit": lim}
        if org and org not in ("todos", "all"):
            params["organismo"] = org
        try:
            data, _cached = await self._croma.call(WEB_SEARCH, params, budget)
            used_croma = True
            for h in _extract_web_hits(data, org.upper() if org != "todos" else "Organismo público"):
                if h.url not in seen:
                    seen.add(h.url)
                    collected.append(h)
        except ToolError as exc:
            croma_err = str(exc)

        if any(tok in q.lower() for tok in _NORM_HINTS):
            try:
                ndata, _ = await self._croma.call("/cl/leychile/norms-search/v1", {"query": q, "per_page": 4}, budget)
                used_croma = True
                for h in _extract_norm_hits(ndata):
                    if h.url not in seen:
                        seen.add(h.url)
                        collected.append(h)
            except ToolError:
                pass

        for h in _search_catalog(q, org, lim):
            if len(collected) >= lim:
                break
            if h.url not in seen:
                seen.add(h.url)
                collected.append(h)

        mode = "croma" if used_croma and not croma_err else "catalogo_verificado"
        note = (
            "Resultados filtrados contra dominios oficiales verificados."
            if mode == "croma"
            else f"Mostrando catálogo oficial verificado ({croma_err or 'Croma sin respuesta'})."
        )
        return PublicProjectSearchResult(
            query=q,
            organismo=org,
            mode=mode,
            hits=tuple(collected[:lim]),
            note=note,
        )
