"""Adaptadores de archivo JSON/GeoJSON para referencias (tolerantes a campos extra)."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

from digital_twin.domain.models import EvidenceStatus
from digital_twin.domain.references import (
    CensusBlock,
    CensusLayer,
    NearbyCase,
    NearbyEvent,
    ReportedEffect,
    SocialPrice,
    TenderComparable,
    UfValue,
)


def _read(path: Path) -> Any:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _records(raw: Any) -> list[dict[str, Any]]:
    if raw is None:
        return []
    if isinstance(raw, list):
        return [r for r in raw if isinstance(r, dict)]
    return [r for r in raw.get("records", ()) if isinstance(r, dict)]


def _status(v: Any, default: EvidenceStatus = EvidenceStatus.PUBLICADO) -> EvidenceStatus:
    try:
        return EvidenceStatus(str(v))
    except ValueError:
        return default


def _num(v: Any) -> float | None:
    try:
        return None if v is None else float(v)
    except (TypeError, ValueError):
        return None


class JsonTenderComparables:
    def __init__(self, path: Path) -> None:
        self._path = path

    def list_comparables(self) -> tuple[TenderComparable, ...]:
        out = []
        for r in _records(_read(self._path)):
            amount = _num(r.get("amount"))
            if amount is None or not r.get("id"):
                continue
            out.append(TenderComparable(
                id=str(r["id"]), typology=str(r.get("typology", "")), title=str(r.get("title", "")),
                buyer=str(r.get("buyer", "")), comuna=str(r.get("comuna", "")), amount=amount,
                currency=str(r.get("currency", "CLP")).upper(),
                amount_kind=str(r.get("amount_kind", "")),
                amount_date=str(r.get("amount_date", ""))[:10], quantity=_num(r.get("quantity")),
                unit=str(r.get("unit", "")), url=str(r.get("url", "")),
                quote=str(r.get("quote", "")), source_date=str(r.get("source_date", "")),
                accessed=str(r.get("accessed", "")), status=_status(r.get("status")),
                notes=str(r.get("notes", "")),
            ))
        return tuple(out)


class JsonNearbyCases:
    def __init__(self, path: Path) -> None:
        self._path = path

    def list_cases(self) -> tuple[NearbyCase, ...]:
        out = []
        for r in _records(_read(self._path)):
            if not r.get("id"):
                continue
            events = tuple(
                NearbyEvent(
                    date=str(e.get("date", "")), kind=str(e.get("kind", "")),
                    description=str(e.get("description", "")),
                    count=int(e["count"]) if _num(e.get("count")) is not None else None,
                    url=str(e.get("url", "")), quote=str(e.get("quote", "")),
                    status=_status(e.get("status")),
                )
                for e in r.get("events", ()) if isinstance(e, dict)
            )
            effects = tuple(
                ReportedEffect(str(e.get("description", "")), str(e.get("url", "")),
                               str(e.get("quote", "")), _status(e.get("status")))
                for e in r.get("reported_effects", ()) if isinstance(e, dict)
            )
            out.append(NearbyCase(
                id=str(r["id"]), name=str(r.get("name", r["id"])), lat=_num(r.get("lat")),
                lon=_num(r.get("lon")), comuna=str(r.get("comuna", "")),
                typology=str(r.get("typology", "")), events=events, reported_effects=effects,
            ))
        return tuple(out)


class JsonSocialPrices:
    def __init__(self, path: Path) -> None:
        self._path = path

    def list_prices(self) -> tuple[SocialPrice, ...]:
        out = []
        for r in _records(_read(self._path)):
            value = _num(r.get("value"))
            if value is None:
                continue
            year = r.get("year") or r.get("vigencia")
            try:
                year_i: int | None = int(str(year)[:4])
            except (TypeError, ValueError):
                year_i = None
            out.append(SocialPrice(
                name=str(r.get("name", "")), value=value, unit=str(r.get("unit", "")),
                year=year_i, url=str(r.get("url", "")), quote=str(r.get("quote", "")),
                status=_status(r.get("status")),
            ))
        return tuple(out)


class JsonUfSeries:
    """Serie UF local: {source_url, status?, series: {"YYYY-MM-DD": clp}}.

    Se usa el valor del día o el más cercano anterior. Sin archivo: siempre None
    (no se inventa la UF). La carga vía Croma/CMF no se implementó: el adaptador Croma actual
    solo cubre búsqueda normativa CMF, no la serie UF.
    """

    def __init__(self, path: Path) -> None:
        raw = _read(path) or {}
        self._url = str(raw.get("source_url", ""))
        self._status = _status(raw.get("status"))
        series = raw.get("series", {}) if isinstance(raw, dict) else {}
        self._series = sorted((str(k)[:10], float(v)) for k, v in series.items())

    def uf_clp(self, iso_date: str) -> UfValue | None:
        try:
            date.fromisoformat(iso_date[:10])
        except ValueError:
            return None
        prev = [(d, v) for d, v in self._series if d <= iso_date[:10]]
        if not prev:
            return None
        d, v = prev[-1]
        return UfValue(date=d, clp=v, source_url=self._url, status=self._status)


class GeojsonCensus:
    def __init__(self, path: Path) -> None:
        self._path = path

    def load(self) -> CensusLayer:
        raw = _read(self._path)
        if raw is None:
            return CensusLayer(blocks=(), source_url="", period="",
                               limit="Capa censal no encontrada.")
        meta = raw.get("metadata", {})
        blocks = []
        for f in raw.get("features", ()):
            geom = f.get("geometry") or {}
            props = f.get("properties") or {}
            if geom.get("type") == "Polygon":
                polys = [geom["coordinates"]]
            elif geom.get("type") == "MultiPolygon":
                polys = geom["coordinates"]
            else:
                continue
            rings = tuple(
                tuple(tuple((float(p[0]), float(p[1])) for p in ring) for ring in poly)
                for poly in polys
            )
            blocks.append(CensusBlock(
                id=str(props.get("manzana_id", "")), personas=int(props.get("n_per") or 0),
                viviendas=int(props.get("n_vp") or 0), polygons=rings,
                comuna=str(props.get("comuna", "")),
            ))
        return CensusLayer(
            blocks=tuple(blocks), source_url=str(meta.get("source_url", "")),
            period=str(meta.get("period", "")), status=_status(meta.get("status")),
            limit=str(meta.get("methodological_limit", "")),
        )
