"""Agente de datos: Inkling con herramientas seguras (estilo MCP) que arma un paquete de evidencia.

Seguridad: solo lectura; endpoints Croma en lista blanca; URLs solo de organismos verificados; presupuesto
de pasos/llamadas/tiempo; caché + cupo diario para respetar el límite de Croma. El modelo NO calcula
métricas viales ni financieras: solo localiza y resume antecedentes públicos con su fuente.
"""

from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any, Protocol
from urllib.parse import urlparse

from digital_twin.application.bounded_agent import (
    AgentLimits, AssistantTurn, BoundedAgent, ChatModelPort, ToolCall, ToolResult,
)
from digital_twin.application.city_context import (
    ERROR, FirecrawlFallback, FuentesCatalog, outcome_of,
)
from digital_twin.application.documents import (
    FetchDocumentUseCase,
    ReadDocumentUseCase,
    validate_document_url,
)
from digital_twin.application.organismos import OrganismRegistryPort, search_organismos
from digital_twin.application.ports import CaseRepositoryPort
from digital_twin.application.projects import ProjectRepository
from digital_twin.domain.documents import SourceDocument
from digital_twin.domain.errors import DomainError, DomainValidationError
from digital_twin.domain.evidence_pack import PACK_STATUSES, EvidenceItem, EvidencePack
from digital_twin.domain.project import DocumentRef

MAX_STEPS = 12
MAX_CROMA_PER_ENDPOINT: int | None = None
TIMEOUT_S = 90.0
# Topes del plan gratis de Croma (docs.usecroma.com/rate-limits), con margen de 10 %.
# En planes pagados el único límite de Croma son los créditos: solo se aplica un tope de seguridad local.
CROMA_FREE_DAILY_CAP = 90
CROMA_FREE_HOURLY_WEB_SEARCH = 90
CROMA_FREE_HOURLY_HEAVY = 54  # extract/* y generate/json
CROMA_FREE_HOURLY_RESEARCH = 9
CROMA_PAID_DAILY_DEFAULT = 300  # tope de seguridad por endpoint en 24 h (0 = sin tope)
CROMA_TTL_S = 7 * 24 * 3600
MAX_TOOL_CALLS_PER_TURN = 4
NO_PROGRESS_TURNS = 3
MAX_TOOL_RESULT_CHARS = 6000
MAX_ITEMS = 30
EXTRACT_CHARS = 400
FINALIZE_MARGIN_S = 15.0
WEB_SEARCH = "/global/web-search/v1"
WEB_EXTRACT = "/global/extract/markdown/v1"
PREFETCH_RADIUS_M = 500
PREFETCH_ITEMS = 8
PREFETCH_TIMEOUT_S = 8.0


def croma_limits(
    endpoint: str, plan: str = "paid", paid_daily: int = CROMA_PAID_DAILY_DEFAULT,
) -> tuple[int | None, int | None]:
    """(tope por hora o None, tope por 24 h o None) del endpoint.

    plan="free": topes publicados del plan gratis con margen de 10 %.
    plan="paid": sin tope por hora; tope diario de seguridad `paid_daily` (0 = sin tope).
    """
    if plan != "free":
        return None, (paid_daily if paid_daily > 0 else None)
    if endpoint == WEB_SEARCH:
        return CROMA_FREE_HOURLY_WEB_SEARCH, CROMA_FREE_DAILY_CAP
    if "/research" in endpoint:
        return CROMA_FREE_HOURLY_RESEARCH, CROMA_FREE_DAILY_CAP
    if endpoint.startswith("/global/extract/") or endpoint.startswith("/global/generate/json"):
        return CROMA_FREE_HOURLY_HEAVY, CROMA_FREE_DAILY_CAP
    return None, CROMA_FREE_DAILY_CAP


class ToolError(DomainError):
    """Herramienta rechazada o fallida; el mensaje vuelve al modelo para que se adapte."""


# --- puertos ----------------------------------------------------------------------------------

ToolChatModelPort = ChatModelPort


@dataclass(frozen=True)
class CromaResponse:
    data: dict[str, Any]
    cache_hit: bool = False


class CromaTransportPort(Protocol):
    async def post(self, endpoint: str, params: dict[str, Any]) -> dict[str, Any] | CromaResponse: ...


class CromaCacheStorePort(Protocol):
    def get(self, endpoint: str, params: dict[str, Any], max_age_s: float) -> dict[str, Any] | None: ...
    def put(self, endpoint: str, params: dict[str, Any], response: dict[str, Any]) -> None: ...
    def try_reserve(self, endpoint: str, per_hour: int | None, per_day: int | None) -> str | None: ...
    def release(self, endpoint: str) -> None: ...
    def usage(self, endpoint: str) -> tuple[int, int]: ...
    def usage_all(self) -> dict[str, tuple[int, int]]: ...


class OverpassSummaryPort(Protocol):
    async def summarize(self, lat: float, lon: float, radius_m: float) -> dict[str, Any]: ...


class EvidencePackStorePort(Protocol):
    def save(self, pack: EvidencePack) -> None: ...
    def get(self, pack_id: str) -> EvidencePack | None: ...
    def latest_for(self, project_id: str) -> EvidencePack | None: ...


# --- seguridad / utilidades ---------------------------------------------------------------------

_SENSITIVE_KEY = re.compile(r"key|token|secret|authorization|password|bearer", re.I)
_BEARER = re.compile(r"Bearer\s+[A-Za-z0-9._~+/=-]+", re.I)


def redact(obj: Any, secrets: tuple[str, ...] = ()) -> Any:
    """Copia sin claves sensibles ni valores secretos (para la traza)."""
    if isinstance(obj, dict):
        return {k: redact(v, secrets) for k, v in obj.items() if not _SENSITIVE_KEY.search(str(k))}
    if isinstance(obj, (list, tuple)):
        return [redact(v, secrets) for v in obj]
    if isinstance(obj, str):
        s = _BEARER.sub("[redactado]", obj)
        for sec in secrets:
            if sec and len(sec) >= 6:
                s = s.replace(sec, "[redactado]")
        return s[:300]
    return obj


def compact(obj: Any, max_chars: int = MAX_TOOL_RESULT_CHARS) -> str:
    def shrink(x: Any, depth: int = 0) -> Any:
        if isinstance(x, dict):
            return {k: shrink(v, depth + 1) for k, v in list(x.items())[:40]}
        if isinstance(x, list):
            return [shrink(v, depth + 1) for v in x[:10]]
        if isinstance(x, str):
            return x if len(x) <= 500 else x[:500] + "…"
        return x

    text = json.dumps(shrink(obj), ensure_ascii=False, default=str)
    return text if len(text) <= max_chars else text[:max_chars] + '…(truncado)"'


_URL_KEYS = {"url", "official_url", "source_url", "link", "href"}


def collect_urls(obj: Any) -> set[str]:
    out: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in _URL_KEYS and isinstance(v, str) and v.startswith("https://"):
                out.add(v)
            else:
                out |= collect_urls(v)
    elif isinstance(obj, list):
        for v in obj:
            out |= collect_urls(v)
    return out


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# --- presupuesto --------------------------------------------------------------------------------

class Budget:
    def __init__(
        self, *, max_steps: int = MAX_STEPS, per_endpoint: int | None = MAX_CROMA_PER_ENDPOINT,
        timeout_s: float = TIMEOUT_S, clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.max_steps = max_steps
        self.per_endpoint = per_endpoint
        self._clock = clock
        self._deadline = clock() + timeout_s
        self.steps = 0
        self.croma_calls: dict[str, int] = {}

    def remaining_s(self) -> float:
        return self._deadline - self._clock()

    @property
    def steps_left(self) -> int:
        return self.max_steps - self.steps

    def take_step(self) -> None:
        self.steps += 1

    def take_croma(self, endpoint: str) -> None:
        n = self.croma_calls.get(endpoint, 0)
        if self.per_endpoint is not None and self.per_endpoint > 0 and n >= self.per_endpoint:
            raise ToolError(f"Presupuesto agotado: máximo {self.per_endpoint} llamadas a {endpoint} por corrida.")
        self.croma_calls[endpoint] = n + 1


# --- Croma como herramienta (lista blanca) ------------------------------------------------------

@dataclass(frozen=True)
class EndpointSpec:
    # nombre -> (tipo, requerido); tipos: str | int | num | bool
    params: dict[str, tuple[str, bool]]
    choices: dict[str, tuple[str, ...]] = field(default_factory=dict)


CROMA_ENDPOINTS: dict[str, EndpointSpec] = {
    "/cl/red-movilidad/stops-search/v1": EndpointSpec(
        {"query": ("str", False), "route": ("str", False), "kind": ("str", False), "latitude": ("num", False),
         "longitude": ("num", False), "radius_m": ("int", False), "page": ("int", False), "per_page": ("int", False)},
        {"kind": ("", "station", "stop")}),
    "/cl/red-movilidad/stop/v1": EndpointSpec({"stop_id": ("str", True)}),
    "/cl/red-movilidad/routes-search/v1": EndpointSpec(
        {"query": ("str", False), "system": ("str", False), "stop_id": ("str", False), "page": ("int", False),
         "per_page": ("int", False)}, {"system": ("", "bus", "metro", "tren")}),
    "/cl/red-movilidad/route/v1": EndpointSpec({"route_id": ("str", True), "include_geometry": ("bool", False)}),
    "/cl/red-movilidad/stop-departures/v1": EndpointSpec(
        {"stop_id": ("str", True), "date": ("str", False), "from_time": ("str", False), "route": ("str", False),
         "limit": ("int", False)}),
    "/cl/sii-mapas/property/v1": EndpointSpec(
        {"comuna": ("str", True), "block": ("int", True), "lot": ("int", True)}),
    "/cl/leychile/norms-search/v1": EndpointSpec(
        {"query": ("str", False), "type": ("str", False), "number": ("str", False), "year": ("int", False),
         "status": ("str", False), "page": ("int", False), "per_page": ("int", False)},
        {"type": ("", "ley", "codigo", "dfl", "dl", "auto_acordado", "tratado", "decreto"),
         "status": ("", "in_force", "repealed")}),
    "/cl/leychile/norm/v1": EndpointSpec({"norm_id": ("str", True), "offset": ("int", False), "limit": ("int", False)}),
    "/cl/leychile/articles-search/v1": EndpointSpec(
        {"query": ("str", False), "norm_id": ("str", False), "page": ("int", False), "per_page": ("int", False)}),
    "/cl/contraloria-cl/dictamenes-search/v1": EndpointSpec(
        {"query": ("str", False), "number": ("str", False), "year": ("int", False), "page": ("int", False),
         "per_page": ("int", False)}),
    "/cl/contraloria-cl/dictamen/v1": EndpointSpec(
        {"dictamen_id": ("str", True), "offset": ("int", False), "limit": ("int", False)}),
    "/cl/cmf/regulations-search/v1": EndpointSpec(
        {"query": ("str", False), "type": ("str", False), "number": ("str", False), "year": ("int", False),
         "page": ("int", False), "per_page": ("int", False)}),
    WEB_SEARCH: EndpointSpec({"query": ("str", True), "limit": ("int", False), "organismo": ("str", False)}),
    WEB_EXTRACT: EndpointSpec({"url": ("str", True), "scope": ("str", False)}, {"scope": ("main", "full")}),
}


# Portal oficial por servicio: Croma no siempre devuelve URL; así cada dato /cl/* queda con fuente oficial.
OFFICIAL_PORTALS = {
    "/cl/red-movilidad/": "https://www.red.cl/planifica-tu-viaje/cuando-llega/",
    "/cl/leychile/": "https://www.bcn.cl/leychile/",
    "/cl/contraloria-cl/": "https://www.contraloria.cl/",
    "/cl/cmf/": "https://www.cmfchile.cl/",
    "/cl/sii-mapas/": "https://www.sii.cl/",
}


def _coerce(name: str, kind: str, value: Any) -> Any:
    try:
        if kind == "str":
            if not isinstance(value, (str, int, float)) or isinstance(value, bool):
                raise ValueError
            s = str(value).strip()
            if len(s) > 300:
                raise ValueError
            return s
        if kind == "int":
            if isinstance(value, bool) or int(float(value)) != float(value):
                raise ValueError
            n = int(float(value))
            if not 0 <= n <= 10_000_000:
                raise ValueError
            return n
        if kind == "num":
            if isinstance(value, bool):
                raise ValueError
            return float(value)
        if kind == "bool":
            if not isinstance(value, bool):
                raise ValueError
            return value
    except (TypeError, ValueError) as exc:
        raise ToolError(f"Parámetro '{name}' inválido (se esperaba {kind}).") from exc
    raise ToolError(f"Parámetro '{name}' inválido.")


class CromaGateway:
    def __init__(
        self, transport: CromaTransportPort, cache: CromaCacheStorePort, registry: OrganismRegistryPort,
        *, ttl_s: float = CROMA_TTL_S, plan: str = "paid", paid_daily: int = CROMA_PAID_DAILY_DEFAULT,
    ) -> None:
        self._plan = plan
        self._paid_daily = paid_daily
        self._transport = transport
        self._cache = cache
        self._registry = registry
        self._ttl = ttl_s

    def validate(self, endpoint: str, params: Any) -> tuple[str, dict[str, Any]]:
        ep = str(endpoint or "").strip()
        if len(ep) > 1:
            ep = ep.rstrip("/")
        spec = CROMA_ENDPOINTS.get(ep)
        if spec is None:
            raise ToolError(f"Endpoint no permitido: {ep!r}. Permitidos: {', '.join(CROMA_ENDPOINTS)}")
        if params is None:
            params = {}
        if not isinstance(params, dict):
            raise ToolError("params debe ser un objeto.")
        unknown = set(params) - set(spec.params)
        if unknown:
            raise ToolError(f"Parámetros no permitidos para {ep}: {sorted(unknown)}. Válidos: {sorted(spec.params)}")
        clean: dict[str, Any] = {}
        for name, (kind, required) in spec.params.items():
            if name not in params or params[name] in (None, ""):
                if required:
                    raise ToolError(f"Falta el parámetro obligatorio '{name}' de {ep}.")
                continue
            val = _coerce(name, kind, params[name])
            if name in spec.choices and val not in spec.choices[name]:
                raise ToolError(f"'{name}' debe ser uno de {list(spec.choices[name])}.")
            clean[name] = val
        if ep == WEB_EXTRACT:
            try:
                validate_document_url(clean["url"])
            except DomainValidationError as exc:
                raise ToolError(str(exc)) from exc
        if ep == WEB_SEARCH:
            clean["limit"] = min(int(clean.get("limit", 10)), 10)
            org_id = clean.pop("organismo", None)
            if org_id:
                org = next((o for o in self._registry.all() if o.id == org_id and o.verificado), None)
                if org is None or not org.dominios:
                    raise ToolError(f"Organismo '{org_id}' no está en el registro verificado (usa list_organismos).")
                sites = " OR ".join(f"site:{d}" for d in org.dominios[:4])
                clean["query"] = f"{clean['query']} ({sites})" if len(org.dominios) > 1 else f"{clean['query']} {sites}"
        return ep, clean

    def _allowed_url(self, url: str) -> bool:
        try:
            validate_document_url(url)
        except DomainValidationError:
            return False
        return True

    def _filter_web(self, obj: Any) -> tuple[Any, int]:
        removed = 0
        if isinstance(obj, dict):
            out: dict[str, Any] = {}
            for k, v in obj.items():
                out[k], n = self._filter_web(v)
                removed += n
            return out, removed
        if isinstance(obj, list):
            if any(isinstance(x, dict) and "url" in x for x in obj):
                kept = [x for x in obj if isinstance(x, dict) and isinstance(x.get("url"), str) and self._allowed_url(x["url"])]
                return kept, len(obj) - len(kept)
            return [self._filter_web(x)[0] for x in obj], 0
        return obj, 0

    async def call(self, endpoint: str, params: Any, budget: Budget) -> tuple[dict[str, Any], bool]:
        """Devuelve (datos, desde_caché). Lanza ToolError si se rechaza."""
        ep, clean = self.validate(endpoint, params)
        budget.take_croma(ep)
        data = self._cache.get(ep, clean, self._ttl)
        cached = data is not None
        if data is None:
            per_hour, per_day = croma_limits(ep, self._plan, self._paid_daily)
            reason = self._cache.try_reserve(ep, per_hour, per_day)
            if reason:
                raise ToolError(reason)
            try:
                raw = await self._transport.post(ep, clean)
            except DomainError as exc:
                raise ToolError(f"Croma falló: {exc}") from exc
            if isinstance(raw, CromaResponse):
                data = raw.data
                if raw.cache_hit:
                    self._cache.release(ep)
            else:
                data = raw
            self._cache.put(ep, clean, data)
        portal = next((u for pre, u in OFFICIAL_PORTALS.items() if ep.startswith(pre)), None)
        if portal and isinstance(data, dict) and "source_url" not in data:
            data = {**data, "source_url": portal}  # añadido por el backend (portal oficial del servicio)
        if ep == WEB_SEARCH:
            data, removed = self._filter_web(data)
            if removed and isinstance(data, dict):
                data["filtrados_fuera_de_registro"] = removed
        return data, cached


# --- caja de herramientas -----------------------------------------------------------------------

@dataclass
class RunState:
    seen_urls: set[str] = field(default_factory=set)
    observed_urls: set[str] = field(default_factory=set)
    docs: dict[str, SourceDocument] = field(default_factory=dict)
    trace: list[dict[str, Any]] = field(default_factory=list)
    # Intento de Croma por necesidad (transporte, normativa): ok | vacio | error. Gobierna el respaldo de Firecrawl.
    croma_outcome: dict[str, str] = field(default_factory=dict)
    firecrawl_calls: int = 0


def tool_schemas() -> list[dict[str, Any]]:
    def fn(name: str, desc: str, props: dict[str, Any], req: list[str]) -> dict[str, Any]:
        return {"type": "function", "function": {
            "name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": req, "additionalProperties": False},
        }}

    return [
        fn("croma_call",
           "Consulta un endpoint oficial chileno de Croma (solo lectura, con caché y cupo). Máx. 3 llamadas por "
           "endpoint. Para web-search pasa params.organismo (id de list_organismos) y query; para extract/markdown "
           "solo URLs de organismos del registro. Params por endpoint: "
           + "; ".join(f"{p}({', '.join(s.params)})" for p, s in CROMA_ENDPOINTS.items()),
           {"endpoint": {"type": "string", "enum": list(CROMA_ENDPOINTS)},
            "params": {"type": "object", "description": "Parámetros del endpoint."}},
           ["endpoint", "params"]),
        fn("overpass_summary", "Resumen OSM alrededor de un punto: jerarquía vial, semáforos y POIs grandes.",
           {"lat": {"type": "number"}, "lon": {"type": "number"},
            "radius_m": {"type": "number", "minimum": 100, "maximum": 2000}}, ["lat", "lon"]),
        fn("list_organismos", "Lista organismos públicos verificados cuyo dominio se puede descargar, por tema.",
           {"tema": {"type": "string"}}, ["tema"]),
        fn("fetch_document", "Descarga un PDF/imagen de un organismo del registro (https). Devuelve doc_id.",
           {"url": {"type": "string"}}, ["url"]),
        fn("read_document", "Lee con OCR un documento ya descargado (doc_id). Devuelve texto por página.",
           {"doc_id": {"type": "string"}, "max_pages": {"type": "integer", "minimum": 1, "maximum": 6}}, ["doc_id"]),
    ]


class DataToolbox:
    def __init__(
        self, *, croma: CromaGateway, overpass: OverpassSummaryPort | None, fetcher: FetchDocumentUseCase,
        reader: ReadDocumentUseCase, registry: OrganismRegistryPort, secrets: tuple[str, ...] = (),
        clock: Callable[[], float] = time.monotonic, web_search: Any | None = None, web_scrape: Any | None = None,
        fuentes: FuentesCatalog | None = None,
    ) -> None:
        self.fuentes = fuentes or FuentesCatalog(())
        self._fallback = FirecrawlFallback(web_search, web_scrape, self.fuentes)
        self._croma, self._overpass, self._fetch, self._read = croma, overpass, fetcher, reader
        self._registry, self._secrets, self._clock = registry, secrets, clock

    @property
    def has_firecrawl(self) -> bool:
        return self._fallback.available

    async def prefetch_transporte(self, lat: float, lon: float, budget: Budget, state: RunState) -> dict[str, Any]:
        """Consulta fija a Croma antes de que el modelo piense: paraderos de Red Movilidad cerca del proyecto.

        Gasta una llamada del presupuesto de Croma (no un paso del modelo). Nunca lanza: devuelve el estado.
        Las URLs devueltas quedan citables y el resultado fija el estado de «transporte» para el respaldo.
        """
        ep = "/cl/red-movilidad/stops-search/v1"
        params = {"latitude": lat, "longitude": lon, "radius_m": PREFETCH_RADIUS_M, "per_page": PREFETCH_ITEMS}
        out: dict[str, Any] = {"fuente": "Croma · Red Movilidad", "endpoint": ep, "radio_m": PREFETCH_RADIUS_M}
        try:
            data, cached = await asyncio.wait_for(self._croma.call(ep, params, budget), max(min(budget.remaining_s(), PREFETCH_TIMEOUT_S), 0.1))
        except Exception as exc:  # noqa: BLE001 - el contexto es un extra: nunca rompe la selección
            state.croma_outcome["transporte"] = ERROR
            return {**out, "estado": "no_disponible", "motivo": str(redact(str(exc), self._secrets))[:160] if isinstance(exc, DomainError) else type(exc).__name__}
        state.seen_urls |= collect_urls(data)
        items = next((v for v in data.values() if isinstance(v, list)), []) if isinstance(data, dict) else []
        state.croma_outcome["transporte"] = outcome_of(data)
        return {**out, "estado": state.croma_outcome["transporte"], "desde_cache": cached, "cantidad": len(items),
                "paraderos": [_scalars(i) for i in items[:PREFETCH_ITEMS] if isinstance(i, dict)],
                "nota": "Ubicación publicada de paraderos; no es aforo de pasajeros ni de peatones."}

    async def run(self, call: ToolCall, budget: Budget, state: RunState) -> str:
        t0 = self._clock()
        ok, summary, payload = True, "", {}
        try:
            payload, summary = await asyncio.wait_for(
                self._dispatch(call, budget, state), max(budget.remaining_s(), 0.1)
            )
        except asyncio.TimeoutError:
            ok, summary, payload = False, "tiempo total agotado", {"error": "tiempo total agotado"}
        except DomainError as exc:
            ok, summary = False, str(exc)
            payload = {"error": str(exc)}
        except Exception as exc:  # noqa: BLE001 - nada debe romper el bucle ni filtrar secretos
            ok, summary = False, f"error interno de herramienta: {type(exc).__name__}"
            payload = {"error": summary}
        state.trace.append({
            "tool": call.name,
            "args": redact(call.arguments, self._secrets),
            "ok": ok,
            "resumen": str(redact(summary, self._secrets))[:300],
            "ms": int((self._clock() - t0) * 1000),
        })
        return compact(redact(payload, self._secrets))

    async def _dispatch(self, call: ToolCall, budget: Budget, state: RunState) -> tuple[Any, str]:
        a = call.arguments
        if call.name == "croma_call":
            need = self.fuentes.need_of_endpoint(str(a.get("endpoint", "")))
            try:
                data, cached = await self._croma.call(a.get("endpoint", ""), a.get("params"), budget)
            except ToolError:
                if need:
                    state.croma_outcome[need] = ERROR
                raise
            if need:
                state.croma_outcome[need] = outcome_of(data)
            urls = collect_urls(data)
            if a.get("endpoint", "").rstrip("/") == WEB_EXTRACT:
                urls.add(str((a.get("params") or {}).get("url", "")))
            state.seen_urls |= urls
            n = _count_results(data)
            return data, f"{'caché' if cached else 'en vivo'}; {n} resultados; {len(urls)} URLs"
        if call.name == "firecrawl_fallback":
            return await self._fallback.run(a, state)
        if call.name == "overpass_summary":
            if self._overpass is None:
                raise ToolError("overpass_summary no disponible.")
            lat, lon = _num(a.get("lat")), _num(a.get("lon"))
            if lat is None or lon is None or not (-56.0 <= lat <= -17.0 and -110.0 <= lon <= -66.0):
                raise ToolError("lat/lon fuera de Chile.")
            radius = max(100.0, min(_num(a.get("radius_m")) or 500.0, 2000.0))
            res = await self._overpass.summarize(lat, lon, radius)
            url = f"https://www.openstreetmap.org/#map=17/{lat:.5f}/{lon:.5f}"
            state.seen_urls.add(url)
            state.observed_urls.add(url)
            return {**res, "source_url": url, "fuente": "OpenStreetMap (ODbL)"}, f"{res.get('vias', 0)} vías, {res.get('semaforos', 0)} semáforos"
        if call.name == "list_organismos":
            orgs = search_organismos(self._registry, str(a.get("tema") or ""))
            return {"organismos": [
                {"id": o.id, "nombre": o.nombre, "sigla": o.sigla, "dominios": list(o.dominios),
                 "tipos": list(o.tipos)} for o in orgs]}, f"{len(orgs)} organismos"
        if call.name == "fetch_document":
            url = str(a.get("url") or "")
            try:
                doc = await self._fetch.execute(url)
            except DomainValidationError as exc:
                raise ToolError(str(exc)) from exc
            state.docs[doc.id] = doc
            state.seen_urls.add(doc.url)
            return {"doc_id": doc.id, "titulo": doc.title, "organismo": doc.organismo, "url": doc.url,
                    "tipo": doc.content_type}, f"{doc.title} ({doc.content_type})"
        if call.name == "read_document":
            doc_id = str(a.get("doc_id") or "")
            doc, extract = await self._read.execute(doc_id)
            state.docs[doc.id] = doc
            n = int(max(1, min(_num(a.get("max_pages")) or 3, 6)))
            return {"doc_id": doc_id, "paginas_totales": len(extract.pages),
                    "paginas": [{"page": i, "texto": t[:1500]} for i, t in enumerate(extract.pages[:n], start=1)]}, \
                f"{len(extract.pages)} páginas"
        raise ToolError(f"Herramienta desconocida: {call.name!r}")


def _scalars(item: dict[str, Any], limit: int = 6) -> dict[str, Any]:
    """Primeros campos escalares de un registro (texto o número), para no inflar el contexto del modelo."""
    flat = [(k, v) for k, v in item.items() if isinstance(v, (str, int, float)) and not isinstance(v, bool)]
    return dict(flat[:limit])


def _num(x: Any) -> float | None:
    if isinstance(x, bool) or x is None:
        return None
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def _count_results(data: Any) -> int:
    if isinstance(data, dict):
        for v in data.values():
            if isinstance(v, list):
                return len(v)
    return 1 if data else 0


# --- parseo de la salida final ------------------------------------------------------------------

def parse_final_json(text: str) -> dict[str, Any] | None:
    text = re.sub(r"<think>.*?</think>", "", text or "", flags=re.S | re.I)
    dec = json.JSONDecoder()
    best: dict[str, Any] | None = None
    i = 0
    while (j := text.find("{", i)) != -1:
        try:
            obj, end = dec.raw_decode(text, j)
        except ValueError:
            i = j + 1
            continue
        if isinstance(obj, dict):
            if "items" in obj:
                return obj
            best = best or obj
        i = end
    return best


def _s(x: Any, n: int) -> str:
    return " ".join(str(x or "").split())[:n]


def build_items(raw_items: Any, state: RunState) -> tuple[list[EvidenceItem], int]:
    """Valida cada ítem contra lo que las herramientas realmente devolvieron. Devuelve (ítems, degradados)."""
    out: list[EvidenceItem] = []
    seen: set[tuple[str, str]] = set()
    degraded = 0
    for r in raw_items if isinstance(raw_items, list) else []:
        if not isinstance(r, dict):
            continue
        titulo = _s(r.get("titulo"), 160)
        if not titulo:
            continue
        url = str(r.get("url") or "").strip()
        doc_id = r.get("doc_id") if isinstance(r.get("doc_id"), str) and r.get("doc_id") in state.docs else None
        if doc_id:
            url = state.docs[doc_id].url
        status = r.get("status") if r.get("status") in PACK_STATUSES else "supuesto"  # sin estado explícito no se presume publicado
        if url and url in state.seen_urls:
            if status == "observado" and url not in state.observed_urls:
                status, degraded = "publicado", degraded + 1
        else:
            if url or status != "supuesto":
                degraded += 1
            url, status = "", "supuesto"
        key = (url, titulo)
        if key in seen:
            continue
        seen.add(key)
        out.append(EvidenceItem(
            titulo=titulo, organismo=_s(r.get("organismo"), 80), url=url, fecha=_s(r.get("fecha"), 30),
            tipo=_s(r.get("tipo"), 40), status=status, extracto=_s(r.get("extracto"), EXTRACT_CHARS), doc_id=doc_id,
        ))
        if len(out) == MAX_ITEMS:
            break
    return out, degraded


# --- caso de uso --------------------------------------------------------------------------------

class PromptProviderPort(Protocol):
    def get(self, name: str) -> str: ...


class GatherEvidenceUseCase:
    def __init__(
        self, *, model: ToolChatModelPort, toolbox: DataToolbox, case_repo: CaseRepositoryPort,
        project_repo: ProjectRepository | None, pack_store: EvidencePackStorePort, prompts: PromptProviderPort,
        max_steps: int = MAX_STEPS, per_endpoint: int | None = MAX_CROMA_PER_ENDPOINT,
        timeout_s: float = TIMEOUT_S, clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._model, self._tools, self._cases, self._projects = model, toolbox, case_repo, project_repo
        self._store, self._prompts = pack_store, prompts
        self._max_steps, self._per_endpoint, self._timeout, self._clock = max_steps, per_endpoint, timeout_s, clock

    def _context(self, case_id: str | None, project_id: str | None, descripcion: str,
                 lat: float | None, lon: float | None, temas: tuple[str, ...]) -> tuple[dict[str, Any], str, str | None]:
        project = None
        if project_id:
            if self._projects is None:
                raise DomainValidationError("Proyectos no disponibles.")
            project = self._projects.get(project_id)
            case_id = project.base_case_id
        if not case_id:
            raise DomainValidationError("Indica case_id o project_id.")
        case = self._cases.get_case(case_id)
        loc = project.location if project else None
        lat = lat if lat is not None else (loc.lat if loc else case.network.center.lat)
        lon = lon if lon is not None else (loc.lon if loc else case.network.center.lon)
        calles = list(dict.fromkeys(lk.name for lk in case.network.links if lk.name))[:12]
        ctx = {
            "proyecto": project.name if project else case.name,
            "descripcion": descripcion or (project.description if project else "") or case.summary,
            "ubicacion": {"lat": lat, "lon": lon, "direccion": loc.address if loc else "",
                          "comuna": loc.comuna if loc else ""},
            "calles_del_caso": calles,
            "temas_pedidos": list(temas),
            "fecha_hoy": datetime.now(timezone.utc).date().isoformat(),
        }
        return ctx, case_id, project_id

    async def execute(
        self, *, case_id: str | None = None, project_id: str | None = None, descripcion: str = "",
        lat: float | None = None, lon: float | None = None, temas: tuple[str, ...] = (),
    ) -> EvidencePack:
        ctx, case_id, project_id = self._context(case_id, project_id, descripcion.strip(), lat, lon, temas)
        budget = Budget(
            max_steps=self._max_steps, per_endpoint=self._per_endpoint,
            timeout_s=self._timeout, clock=self._clock,
        )
        state = RunState()
        warnings: list[str] = []
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": self._prompts.get("data_agent")},
            {"role": "user", "content": json.dumps(ctx, ensure_ascii=False)},
        ]
        async def run_tool(call: ToolCall) -> ToolResult:
            before = (len(state.seen_urls), len(state.docs))
            body = await self._tools.run(call, budget, state)
            return ToolResult(body, progress=(len(state.seen_urls), len(state.docs)) != before)

        def parse(text: str) -> dict[str, Any] | None:
            parsed = parse_final_json(text)
            return parsed if parsed is not None and "items" in parsed else None

        agent = BoundedAgent(self._model, AgentLimits(
            max_tool_calls_per_turn=MAX_TOOL_CALLS_PER_TURN, finalize_margin_s=FINALIZE_MARGIN_S,
            max_no_progress_turns=NO_PROGRESS_TURNS, max_reviews=0,
        ))
        outcome = await agent.run(
            messages=messages, schemas=tool_schemas(), budget=budget, run_tool=run_tool, parse_final=parse,
            timeout_label="Tiempo total agotado (90 s) esperando al modelo.",
            nudge="Entrega ahora SOLO el JSON final con items, no_encontrado y resumen.",
        )
        warnings.extend(str(redact(w)) for w in outcome.warnings)
        final = outcome.final
        items: list[EvidenceItem] = []
        no_enc: list[str] = []
        resumen = ""
        if final is not None:
            items, degraded = build_items(final.get("items"), state)
            if degraded:
                warnings.append(f"{degraded} ítems degradados a 'supuesto' o sin URL: la fuente no apareció en las herramientas.")
            raw_ne = final.get("no_encontrado")
            no_enc = [_s(x, 200) for x in raw_ne if _s(x, 200)][:15] if isinstance(raw_ne, list) else []
            resumen = _s(final.get("resumen"), 600)
        elif not no_enc:
            no_enc = ["La IA no alcanzó a entregar un informe; revisa la traza."]
        pack = EvidencePack(
            id="pack-" + uuid.uuid4().hex[:12], created_at=_utc_now(), project_id=project_id, case_id=case_id,
            items=tuple(items), no_encontrado=tuple(no_enc), traza=tuple(state.trace),
            pipeline={"text_model": self._model.model_name, "steps": budget.steps,
                      "croma_calls": dict(budget.croma_calls), "prompt": "data_agent"},
            resumen=resumen, advertencias=tuple(warnings),
        )
        self._store.save(pack)
        self._attach_to_project(pack)
        return pack

    def _attach_to_project(self, pack: EvidencePack) -> None:
        if not pack.project_id or self._projects is None:
            return
        project = self._projects.get(pack.project_id)
        if not project.editable:
            return
        known = {d.url for d in project.documents}
        refs = [
            DocumentRef(title=it.titulo, url=it.url, source="organismo", fetched_at=pack.created_at, status=it.status)
            for it in pack.items if it.url and it.url not in known and urlparse(it.url).scheme == "https"
        ]
        if refs:
            self._projects.save(replace(project, documents=(*project.documents, *refs), updated_at=pack.created_at))
