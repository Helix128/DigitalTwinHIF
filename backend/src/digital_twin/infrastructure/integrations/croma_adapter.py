"""Adaptador de Croma (endpoints reales POST Chile) con caché write-through y fallback."""

from __future__ import annotations

import json
import re
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from digital_twin.domain.errors import ExternalIntegrationError
from digital_twin.domain.models import EvidenceRecord, EvidenceStatus


class CromaEvidenceAdapter:
    """Consulta endpoints chilenos verificados en api.croma.run/catalog:

    - POST /cl/red-movilidad/route/v1
    - POST /cl/red-movilidad/stops-search/v1
    - POST /cl/leychile/norm/v1
    - POST /cl/leychile/norms-search/v1
    - POST /cl/contraloria-cl/dictamenes-search/v1
    - POST /cl/cmf/regulations-search/v1
    """

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str,
        cache_dir: Path,
        timeout_seconds: float = 15.0,
        fallback_to_cache: bool = True,
    ) -> None:
        self._api_key = api_key
        self._base_url = base_url.rstrip("/")
        self._cache_dir = cache_dir
        self._timeout = timeout_seconds
        self._fallback_to_cache = fallback_to_cache

    async def fetch_case_evidence(
        self,
        *,
        case_id: str,
        routes: tuple[str, ...],
        center_lat: float,
        center_lon: float,
        normative_query: str | None = None,
    ) -> list[EvidenceRecord]:
        cache_file = self._cache_dir / f"{case_id}_croma.json"
        if not self._api_key:
            cached = self._load_merged_cache(cache_file)
            if cached:
                return cached
            raise ExternalIntegrationError(
                "CROMA_API_KEY no configurada y no existe caché local para este caso."
            )

        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        now_iso = datetime.now(UTC).isoformat()
        records: list[EvidenceRecord] = []

        try:
            async with httpx.AsyncClient(timeout=self._timeout) as client:
                # 1. Red Movilidad: frecuencia programada de recorridos clave del entorno
                for route_code in routes[:3]:
                    resp = await client.post(
                        f"{self._base_url}/cl/red-movilidad/route/v1",
                        headers=headers,
                        json={"route_id": route_code, "include_geometry": False},
                    )
                    if resp.status_code == 200:
                        data = resp.json().get("data", {})
                        route = data.get("route") or {}
                        if data.get("found") and route:
                            weekday_trips = self._extract_weekday_trips(route)
                            as_of = str(data.get("as_of", now_iso))[:10]
                            records.append(
                                EvidenceRecord(
                                    id=f"croma_red_route_{route_code}",
                                    metric=f"Red Movilidad {route.get('short_name', route_code)} ({route.get('long_name', '')})",
                                    value=(
                                        f"{weekday_trips} salidas/día hábil "
                                        f"({route.get('trips_per_week', '?')} sem.)"
                                    ),
                                    unit="expediciones programadas",
                                    period=f"vigencia {as_of}",
                                    geography="Providencia / Santiago RM",
                                    source_name="Red Movilidad vía Croma (/cl/red-movilidad/route/v1)",
                                    source_url=self._build_red_route_url(route, route_code),
                                    status=EvidenceStatus.PUBLICADO,
                                    via="croma",
                                    fetched_at=now_iso,
                                    notes="Oferta programada oficial. No equivale a ocupación observada por bus.",
                                    cached=False,
                                )
                            )

                # 2. Paraderos oficiales en radio de 350 m alrededor del cruce
                stops_resp = await client.post(
                    f"{self._base_url}/cl/red-movilidad/stops-search/v1",
                    headers=headers,
                    json={
                        "latitude": center_lat,
                        "longitude": center_lon,
                        "radius_m": 350,
                        "kind": "stop",
                    },
                )
                if stops_resp.status_code == 200:
                    sdata = stops_resp.json().get("data", {})
                    stops = sdata.get("stops") or []
                    if stops:
                        unique_routes = sorted(
                            {rc for st in stops for rc in (st.get("route_codes") or [])}
                        )
                        sample_names = ", ".join(
                            f"{st.get('code')} ({st.get('name')})" for st in stops[:3]
                        )
                        as_of = str(sdata.get("as_of", now_iso))[:10]
                        records.append(
                            EvidenceRecord(
                                id=f"croma_red_stops_{case_id}",
                                metric="Paraderos Red Movilidad en radio 350 m del cruce",
                                value=(
                                    f"{sdata.get('total', len(stops))} paraderos · "
                                    f"{len(unique_routes)} recorridos activos"
                                ),
                                unit="paraderos / recorridos",
                                period=f"vigencia {as_of}",
                                geography=f"Radio 350 m ({center_lat:.4f}, {center_lon:.4f})",
                                source_name="Red Movilidad vía Croma (/cl/red-movilidad/stops-search/v1)",
                                source_url=self._build_red_stops_url(stops, sdata),
                                status=EvidenceStatus.PUBLICADO,
                                via="croma",
                                fetched_at=now_iso,
                                notes=f"Ejemplos: {sample_names}.",
                                cached=False,
                            )
                        )

                # 3. Marco normativo LeyChile (Ley 20.958 o consulta solicitada)
                if normative_query:
                    norm_resp = await client.post(
                        f"{self._base_url}/cl/leychile/norms-search/v1",
                        headers=headers,
                        json={"query": normative_query},
                    )
                    if norm_resp.status_code == 200:
                        ndata = norm_resp.json().get("data", {})
                        norms = ndata.get("norms") or []
                        for nm in norms[:2]:
                            nid = nm.get("norm_id", "")
                            records.append(
                                EvidenceRecord(
                                    id=f"croma_leychile_{nid}",
                                    metric=f"Normativa: {nm.get('name', 'Norma')}",
                                    value=str(nm.get("title", "")),
                                    unit="norma vigente",
                                    period=str(nm.get("current_version_date") or nm.get("publication_date") or ""),
                                    geography="Chile",
                                    source_name="BCN LeyChile vía Croma",
                                    source_url=f"https://www.bcn.cl/leychile/navegar?idNorma={nid}",
                                    status=EvidenceStatus.PUBLICADO,
                                    via="croma",
                                    fetched_at=now_iso,
                                    cached=False,
                                )
                            )
                else:
                    law_resp = await client.post(
                        f"{self._base_url}/cl/leychile/norm/v1",
                        headers=headers,
                        json={"norm_id": "Ley 20958", "limit": 2},
                    )
                    if law_resp.status_code == 200:
                        ldata = law_resp.json().get("data", {})
                        norm = ldata.get("norm") or {}
                        if ldata.get("found") and norm:
                            nid = norm.get("norm_id", "1095541")
                            records.append(
                                EvidenceRecord(
                                    id=f"croma_leychile_{nid}",
                                    metric=f"Marco normativo · {norm.get('name', 'Ley 20958')}",
                                    value=str(norm.get("title", "")),
                                    unit="ley vigente (IMIV / Aportes al Espacio Público)",
                                    period=f"última versión {norm.get('current_version_date', '')}",
                                    geography="Chile",
                                    source_name="BCN LeyChile vía Croma (/cl/leychile/norm/v1)",
                                    source_url=f"https://www.bcn.cl/leychile/navegar?idNorma={nid}",
                                    status=EvidenceStatus.PUBLICADO,
                                    via="croma",
                                    fetched_at=now_iso,
                                    notes="Sustenta el contexto legal de mitigaciones viales; la herramienta no acredita ni reemplaza un IMIV formal.",
                                    cached=False,
                                )
                            )

                # 4. Contraloría General de la República (dictámenes Costanera Center / EISTU)
                seen_dictamen_ids: set[str] = set()
                contraloria_added = 0
                for cgr_query in ("Costanera Center", "EISTU"):
                    cgr_resp = await client.post(
                        f"{self._base_url}/cl/contraloria-cl/dictamenes-search/v1",
                        headers=headers,
                        json={"query": cgr_query},
                    )
                    if cgr_resp.status_code == 200:
                        cdata = cgr_resp.json().get("data") or cgr_resp.json()
                        cgr_results = cdata.get("results") or cdata.get("dictamenes") or []
                        for item in cgr_results[:2]:
                            did = str(item.get("id") or item.get("number") or "")
                            if did and did in seen_dictamen_ids:
                                continue
                            if did:
                                seen_dictamen_ids.add(did)
                            records.append(
                                self._dictamen_to_record(
                                    item,
                                    query=cgr_query,
                                    fetched_at=now_iso,
                                    cached=False,
                                )
                            )
                            contraloria_added += 1

                # 5. CMF normativa general (búsqueda "inmobiliaria")
                cmf_added = 0
                cmf_resp = await client.post(
                    f"{self._base_url}/cl/cmf/regulations-search/v1",
                    headers=headers,
                    json={"query": "inmobiliaria"},
                )
                if cmf_resp.status_code == 200:
                    cmf_data = cmf_resp.json().get("data") or cmf_resp.json()
                    cmf_records = self._cmf_to_records(
                        cmf_data,
                        fetched_at=now_iso,
                        cached=False,
                    )
                    records.extend(cmf_records)
                    cmf_added += len(cmf_records)

            if records:
                self._save_cache(cache_file, records)
                if self._fallback_to_cache and (contraloria_added == 0 or cmf_added == 0):
                    legal_cached = self._load_legal_cmf_cache(
                        self._cache_dir / "croma_legal_cmf.json"
                    )
                    existing_ids = {r.id for r in records}
                    for rec in legal_cached:
                        if rec.id not in existing_ids and (
                            (contraloria_added == 0 and rec.id.startswith("croma_contraloria_"))
                            or (cmf_added == 0 and rec.id.startswith("croma_cmf_"))
                        ):
                            records.append(rec)
                            existing_ids.add(rec.id)
                return records
        except httpx.HTTPError as exc:
            if not self._fallback_to_cache:
                raise ExternalIntegrationError(f"Error consultando Croma: {exc}") from exc

        if self._fallback_to_cache:
            cached = self._load_merged_cache(cache_file)
            if cached:
                return cached

        return records

    @staticmethod
    def _dictamen_to_record(
        item: dict[str, Any],
        *,
        query: str,
        fetched_at: str,
        cached: bool,
    ) -> EvidenceRecord:
        did = str(item.get("id") or item.get("number") or "sin_id")
        number = item.get("number") or did
        year = item.get("year")
        issued_date = str(item.get("issued_date") or "")
        period = issued_date or (str(year) if year else "vigente")
        subject = str(item.get("subject") or "")
        official_url = str(item.get("official_url") or "https://www.contraloria.cl/")
        if not official_url.startswith("https://"):
            official_url = "https://www.contraloria.cl/"
        return EvidenceRecord(
            id=f"croma_contraloria_{did}",
            metric=f"Contraloría Dictamen {number} ({year})" if year else f"Contraloría Dictamen {number}",
            value=subject,
            unit="dictamen CGR",
            period=period,
            geography="Chile",
            source_name="Contraloría General de la República vía Croma (/cl/contraloria-cl/dictamenes-search/v1)",
            source_url=official_url,
            status=EvidenceStatus.PUBLICADO,
            via="croma",
            fetched_at=fetched_at,
            notes=f"Jurisprudencia administrativa CGR (búsqueda: '{query}').",
            cached=cached,
        )

    @staticmethod
    def _cmf_to_records(
        payload: dict[str, Any],
        *,
        fetched_at: str,
        cached: bool,
    ) -> list[EvidenceRecord]:
        results = payload.get("results") or payload.get("regulations") or []
        total = payload.get("total", len(results))
        if not results and total is None:
            return []
        as_of = str(payload.get("as_of") or fetched_at)[:10]
        if results:
            top = results[0]
            top_type = str(top.get("type") or "").strip()
            top_num = str(top.get("number") or "").strip()
            top_year = str(top.get("year") or "").strip()
            top_title = str(top.get("title") or "").strip()
            prefix = " ".join(part for part in (top_type, top_num) if part)
            year_part = f" ({top_year})" if top_year else ""
            top_ref = f"{prefix}{year_part} - {top_title}".strip(" -")
            top_url = str(top.get("official_url") or "https://www.cmfchile.cl/")
        else:
            top_ref = "Sin normas específicas retornadas"
            top_url = "https://www.cmfchile.cl/"
        if not top_url.startswith("https://"):
            top_url = "https://www.cmfchile.cl/"
        return [
            EvidenceRecord(
                id="croma_cmf_regulations_inmobiliaria",
                metric="CMF Normativa General (búsqueda 'inmobiliaria')",
                value=f"{total} normas generales indexadas; ref: {top_ref}",
                unit="normas / circulares CMF",
                period=f"vigencia {as_of}" if as_of else "vigente",
                geography="Chile",
                source_name="CMF vía Croma (/cl/cmf/regulations-search/v1)",
                source_url=top_url,
                status=EvidenceStatus.PUBLICADO,
                via="croma",
                fetched_at=fetched_at,
                notes=(
                    "Los endpoints CMF en Croma indexan normativa general, oficios y sanciones, "
                    "NO estados financieros, notas de resultados ni hechos esenciales de emisores individuales (ej. Cencosud)."
                ),
                cached=cached,
            )
        ]

    def _load_merged_cache(self, cache_file: Path) -> list[EvidenceRecord]:
        merged: list[EvidenceRecord] = []
        seen_ids: set[str] = set()
        for rec in (
            self._load_cache(cache_file)
            + self._load_legal_cmf_cache(self._cache_dir / "croma_legal_cmf.json")
        ):
            if rec.id not in seen_ids:
                merged.append(rec)
                seen_ids.add(rec.id)
        return merged

    @classmethod
    def _load_legal_cmf_cache(cls, path: Path) -> list[EvidenceRecord]:
        if not path.exists():
            return []
        raw = json.loads(path.read_text(encoding="utf-8"))
        meta = raw.get("metadata") or {}
        fetched_at = str(meta.get("fetched_at") or "")
        records: list[EvidenceRecord] = []
        seen_dictamen_ids: set[str] = set()

        cgr = raw.get("contraloria_dictamenes") or {}
        cgr_queries = cgr.get("queries") or {}
        for query_name in ("Costanera Center", "EISTU"):
            qdata = cgr_queries.get(query_name) or {}
            for item in (qdata.get("results") or [])[:2]:
                did = str(item.get("id") or item.get("number") or "")
                if did and did in seen_dictamen_ids:
                    continue
                if did:
                    seen_dictamen_ids.add(did)
                records.append(
                    cls._dictamen_to_record(
                        item,
                        query=query_name,
                        fetched_at=fetched_at,
                        cached=True,
                    )
                )

        cmf = raw.get("cmf") or {}
        cmf_inmob = (cmf.get("regulations_search") or {}).get("inmobiliaria")
        if isinstance(cmf_inmob, dict):
            cmf_payload = {
                "as_of": cmf.get("as_of", fetched_at),
                "total": cmf_inmob.get("total"),
                "results": cmf_inmob.get("results") or [],
            }
            records.extend(
                cls._cmf_to_records(cmf_payload, fetched_at=fetched_at, cached=True)
            )

        return records

    @staticmethod
    def _build_red_route_url(route: dict[str, Any], route_code: str) -> str:
        for key in ("official_url", "url"):
            candidate = str(route.get(key) or "").strip()
            if candidate.startswith("https://"):
                return candidate
        code = str(route.get("short_name") or route_code or "").strip()
        if code:
            return f"https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido={quote(code, safe='')}"
        return "https://www.red.cl/mapas-y-horarios/"

    @staticmethod
    def _build_red_stops_url(
        stops: list[dict[str, Any]],
        sdata: dict[str, Any] | None = None,
    ) -> str:
        if sdata:
            for key in ("official_url", "url"):
                candidate = str(sdata.get(key) or "").strip()
                if candidate.startswith("https://"):
                    return candidate
        for stop in stops:
            code = str(stop.get("code") or "").strip()
            if code:
                return f"https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt={quote(code, safe='')}"
        return "https://www.red.cl/planifica-tu-viaje/cuando-llega/"

    @staticmethod
    def _upgrade_cached_source_url(record_id: str, source_url: str, notes: str = "") -> str:
        if source_url.rstrip("/") != "https://www.red.cl":
            return source_url
        if record_id.startswith("croma_red_route_"):
            code = record_id.removeprefix("croma_red_route_").strip()
            if code:
                return f"https://www.red.cl/mapas-y-horarios/bus/recorrido/?recorrido={quote(code, safe='')}"
            return "https://www.red.cl/mapas-y-horarios/"
        if record_id.startswith("croma_red_stops_"):
            match = re.search(r"\b(P[A-Z]\d+[A-Z]?)\b", notes)
            if match:
                return f"https://www.red.cl/planifica-tu-viaje/cuando-llega/?codsimt={quote(match.group(1), safe='')}"
            return "https://www.red.cl/planifica-tu-viaje/cuando-llega/"
        return source_url

    @staticmethod
    def _extract_weekday_trips(route: dict[str, Any]) -> str:
        for svc in route.get("services") or []:
            days = svc.get("days") or []
            if "monday" in days or svc.get("service_id") == "L":
                return str(svc.get("trips", "?"))
        return str(route.get("trips_per_week", "?"))

    def _save_cache(self, path: Path, records: list[EvidenceRecord]) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        serializable = []
        for rec in records:
            item = asdict(rec)
            item["status"] = rec.status.value
            serializable.append(item)
        path.write_text(json.dumps(serializable, ensure_ascii=False, indent=2), encoding="utf-8")

    @classmethod
    def _load_cache(cls, path: Path) -> list[EvidenceRecord]:
        if not path.exists():
            return []
        raw_list = json.loads(path.read_text(encoding="utf-8"))
        return [
            EvidenceRecord(
                id=item["id"],
                metric=item["metric"],
                value=str(item["value"]),
                unit=item["unit"],
                period=item["period"],
                geography=item["geography"],
                source_name=item["source_name"],
                source_url=cls._upgrade_cached_source_url(
                    item["id"],
                    item["source_url"],
                    item.get("notes", ""),
                ),
                status=EvidenceStatus(item["status"]),
                via=item.get("via", "croma"),
                fetched_at=item.get("fetched_at", ""),
                notes=item.get("notes", ""),
                cached=True,
            )
            for item in raw_list
        ]
