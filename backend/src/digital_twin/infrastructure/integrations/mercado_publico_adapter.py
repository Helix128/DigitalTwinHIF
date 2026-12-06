"""Fuente de comparables vía API pública de Mercado Público (ChileCompra).

- Habilitada solo con ticket; sin ticket `list_comparables()` devuelve () y se usa el JSON local.
- La API consulta licitaciones por código/fecha (no por texto): se enriquecen códigos curados
  (`MercadoPublicoSeed`) con cantidad y unidad, que la API no entrega de forma fiable.
- Rate limit: <= 1 solicitud/s y tope diario local (la API documenta 10.000/día por ticket;
  https://www.chilecompra.cl/api/). Respuestas cacheadas en disco; el ticket nunca se loguea.
"""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import httpx

from digital_twin.application.option_ports import TenderComparablesSource
from digital_twin.domain.models import EvidenceStatus
from digital_twin.domain.references import TenderComparable

log = logging.getLogger(__name__)
_DETAIL_URL = "https://www.mercadopublico.cl/Procurement/Modules/RFB/DetailsAcquisition.aspx?idlicitacion={code}"
_CURRENCY = {"CLP": "CLP", "CLF": "UF", "USD": "USD"}
_CACHE_TTL_S = 7 * 24 * 3600


@dataclass(frozen=True)
class MercadoPublicoSeed:
    code: str
    typology: str
    unit: str
    quantity: float | None
    notes: str = ""


def load_seeds(path: Path) -> tuple[MercadoPublicoSeed, ...]:
    if not path.is_file():
        return ()
    raw = json.loads(path.read_text(encoding="utf-8"))
    rows = raw if isinstance(raw, list) else raw.get("records", ())
    return tuple(
        MercadoPublicoSeed(str(r["code"]), str(r.get("typology", "")), str(r.get("unit", "")),
                           float(r["quantity"]) if r.get("quantity") is not None else None,
                           str(r.get("notes", "")))
        for r in rows if isinstance(r, dict) and r.get("code")
    )


def redact(text: str, ticket: str) -> str:
    return text.replace(ticket, "***") if ticket else text


def _http_fetch(url: str, params: dict[str, str], timeout: float) -> dict[str, Any]:
    resp = httpx.get(url, params=params, timeout=timeout)
    resp.raise_for_status()
    return resp.json()


class MercadoPublicoTenderSource:
    def __init__(
        self,
        *,
        ticket: str,
        seeds: Sequence[MercadoPublicoSeed],
        cache_dir: Path,
        base_url: str = "https://api.mercadopublico.cl/servicios/v1/publico",
        daily_limit: int = 1000,
        min_interval_s: float = 1.0,
        timeout_s: float = 15.0,
        fetch: Callable[[str, dict[str, str], float], dict[str, Any]] = _http_fetch,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        today: Callable[[], date] = date.today,
        now: Callable[[], float] = time.time,
    ) -> None:
        self._ticket = ticket.strip()
        self._seeds = tuple(seeds)
        self._cache = cache_dir
        self._base = base_url.rstrip("/")
        self._daily_limit = daily_limit
        self._min_interval = max(1.0, min_interval_s)  # nunca por debajo de 1 req/s
        self._timeout = timeout_s
        self._fetch, self._clock, self._sleep, self._today, self._now = fetch, clock, sleep, today, now
        self._last_call: float | None = None

    @property
    def enabled(self) -> bool:
        return bool(self._ticket)

    # presupuesto diario persistente
    def _budget_path(self) -> Path:
        return self._cache / f"budget-{self._today().isoformat()}.json"

    def _used_today(self) -> int:
        p = self._budget_path()
        try:
            return int(json.loads(p.read_text(encoding="utf-8")).get("used", 0)) if p.is_file() else 0
        except (ValueError, OSError):
            return 0

    def _bump(self) -> None:
        self._cache.mkdir(parents=True, exist_ok=True)
        self._budget_path().write_text(json.dumps({"used": self._used_today() + 1}), encoding="utf-8")

    def _throttle(self) -> None:
        if self._last_call is not None:
            wait = self._min_interval - (self._clock() - self._last_call)
            if wait > 0:
                self._sleep(wait)
        self._last_call = self._clock()

    def _detail(self, code: str) -> dict[str, Any] | None:
        cache_file = self._cache / f"licitacion-{''.join(c for c in code if c.isalnum() or c == '-')}.json"
        if cache_file.is_file() and self._now() - cache_file.stat().st_mtime < _CACHE_TTL_S:
            return json.loads(cache_file.read_text(encoding="utf-8"))
        if self._used_today() >= self._daily_limit:
            log.warning("Mercado Público: tope diario local alcanzado (%d)", self._daily_limit)
            return None
        self._throttle()
        self._bump()
        try:
            data = self._fetch(f"{self._base}/licitaciones.json",
                               {"codigo": code, "ticket": self._ticket}, self._timeout)
        except Exception as exc:  # noqa: BLE001 - se redacta el ticket antes de loguear
            log.warning("Mercado Público: fallo consultando %s: %s", code,
                        redact(f"{type(exc).__name__}: {exc}", self._ticket))
            return None
        self._cache.mkdir(parents=True, exist_ok=True)
        cache_file.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data

    def list_comparables(self) -> tuple[TenderComparable, ...]:
        if not self.enabled:
            return ()
        out: list[TenderComparable] = []
        for seed in self._seeds:
            data = self._detail(seed.code)
            rec = self._to_comparable(seed, data) if data else None
            if rec:
                out.append(rec)
        return tuple(out)

    @staticmethod
    def _awarded_total(t: dict[str, Any]) -> float | None:
        """Suma Cantidad*MontoUnitario de los ítems con `Adjudicacion`; None si no hay ninguno."""
        total = 0.0
        for item in (t.get("Items") or {}).get("Listado") or []:
            adj = item.get("Adjudicacion") if isinstance(item, dict) else None
            if not isinstance(adj, dict):
                continue
            try:
                total += float(adj["Cantidad"]) * float(adj["MontoUnitario"])
            except (KeyError, TypeError, ValueError):
                continue
        return total if total > 0 else None

    @staticmethod
    def _to_comparable(seed: MercadoPublicoSeed, data: dict[str, Any]) -> TenderComparable | None:
        listing = data.get("Listado") or []
        if not listing:
            return None
        t = listing[0]
        fechas = t.get("Fechas") or {}
        pub = str(fechas.get("FechaPublicacion") or fechas.get("FechaCreacion") or "")[:10]
        award = str(fechas.get("FechaAdjudicacion") or (t.get("Adjudicacion") or {}).get("Fecha") or "")[:10]
        estimado = t.get("MontoEstimado")
        notes = seed.notes + " Cantidad y unidad provienen de la curaduría, no de la API."
        if estimado not in (None, "", 0) and float(estimado) > 0:
            if not pub:
                return None
            amount, kind, amount_date = float(estimado), "estimado", pub
        else:
            # Respaldo: monto adjudicado por ítems. Se marca como tal; no es el monto estimado.
            awarded = MercadoPublicoTenderSource._awarded_total(t)
            if awarded is None or not (award or pub):
                return None
            amount, kind, amount_date = awarded, "adjudicado", award or pub
            notes += (" Monto estimado no informado en la API: se usa el monto adjudicado"
                      " (suma Cantidad x MontoUnitario de ítems adjudicados), no el estimado.")
        d = pub or award
        comprador = t.get("Comprador") or {}
        return TenderComparable(
            id=f"mp-{seed.code}", typology=seed.typology, title=str(t.get("Nombre", "")),
            buyer=str(comprador.get("NombreOrganismo", "")),
            comuna=str(comprador.get("ComunaUnidad", "")), amount=amount,
            currency=_CURRENCY.get(str(t.get("Moneda", "CLP")).upper(), str(t.get("Moneda", ""))),
            amount_kind=kind, amount_date=amount_date, quantity=seed.quantity, unit=seed.unit,
            url=_DETAIL_URL.format(code=seed.code), quote="", source_date=d,
            accessed=date.today().isoformat(), status=EvidenceStatus.PUBLICADO,
            notes=notes.strip(),
        )


class FallbackTenderSource:
    """API primero (si hay ticket); completa con el archivo JSON sin duplicar ids."""

    def __init__(self, primary: TenderComparablesSource, fallback: TenderComparablesSource) -> None:
        self._primary, self._fallback = primary, fallback

    def list_comparables(self) -> tuple[TenderComparable, ...]:
        seen: set[str] = set()
        out: list[TenderComparable] = []
        for src in (self._primary, self._fallback):
            for c in src.list_comparables():
                if c.id not in seen:
                    seen.add(c.id)
                    out.append(c)
        return tuple(out)
