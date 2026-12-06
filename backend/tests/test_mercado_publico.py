"""Adaptador Mercado Público: fixtures y fakes, sin red; ticket redactado."""

from __future__ import annotations

import json
import logging
from datetime import date
from pathlib import Path

from options_support import FIX

from digital_twin.infrastructure.integrations.mercado_publico_adapter import (
    FallbackTenderSource,
    MercadoPublicoSeed,
    MercadoPublicoTenderSource,
    load_seeds,
)
from digital_twin.infrastructure.references.json_references import JsonTenderComparables

TICKET = "TICKET-SECRETO-123"
SEEDS = (MercadoPublicoSeed("FICT-1-L1", "semaforizacion", "interseccion", 3.0),
         MercadoPublicoSeed("FICT-2-L1", "semaforizacion", "interseccion", 1.0))
PAYLOAD = json.loads((FIX / "mp_licitacion.json").read_text(encoding="utf-8"))


class Clock:
    def __init__(self) -> None:
        self.t = 100.0
        self.sleeps: list[float] = []

    def now(self) -> float:
        return self.t

    def sleep(self, s: float) -> None:
        self.sleeps.append(s)
        self.t += s


def make(tmp_path: Path, fetch, ticket: str = TICKET, **kw):  # type: ignore[no-untyped-def]
    clk = Clock()
    src = MercadoPublicoTenderSource(
        ticket=ticket, seeds=SEEDS, cache_dir=tmp_path, fetch=fetch, clock=clk.now,
        sleep=clk.sleep, today=lambda: date(2026, 1, 15), **kw)
    return src, clk


def test_disabled_without_ticket_makes_no_calls(tmp_path: Path) -> None:
    def boom(*a, **k):  # type: ignore[no-untyped-def]
        raise AssertionError("no debe llamar a la red")

    src, _ = make(tmp_path, boom, ticket="")
    assert not src.enabled and src.list_comparables() == ()
    merged = FallbackTenderSource(src, JsonTenderComparables(FIX / "tender_comparables.json"))
    assert len(merged.list_comparables()) == 5  # usa el JSON


def test_maps_fields_rate_limits_and_caches(tmp_path: Path) -> None:
    calls: list[dict] = []

    def fetch(url, params, timeout):  # type: ignore[no-untyped-def]
        calls.append(params)
        return PAYLOAD

    src, clk = make(tmp_path, fetch)
    recs = src.list_comparables()
    assert [r.id for r in recs] == ["mp-FICT-1-L1", "mp-FICT-2-L1"]
    r = recs[0]
    assert (r.currency, r.amount, r.amount_date, r.quantity, r.unit) == ("UF", 1200.0, "2025-04-02", 3.0, "interseccion")
    assert "ticket" not in r.url.lower() and r.status.value == "publicado"
    assert len(calls) == 2 and clk.sleeps and min(clk.sleeps) >= 0.99  # <= 1 req/s
    src.list_comparables()
    assert len(calls) == 2  # caché en disco
    assert json.loads((tmp_path / "budget-2026-01-15.json").read_text())["used"] == 2


def test_daily_budget_stops_requests(tmp_path: Path) -> None:
    n = {"c": 0}

    def fetch(url, params, timeout):  # type: ignore[no-untyped-def]
        n["c"] += 1
        return PAYLOAD

    src, _ = make(tmp_path, fetch, daily_limit=1)
    assert len(src.list_comparables()) == 1 and n["c"] == 1


def test_ticket_is_never_logged(tmp_path: Path, caplog) -> None:  # type: ignore[no-untyped-def]
    def fetch(url, params, timeout):  # type: ignore[no-untyped-def]
        raise RuntimeError(f"401 en {url}?ticket={params['ticket']}")

    src, _ = make(tmp_path, fetch)
    with caplog.at_level(logging.DEBUG):
        assert src.list_comparables() == ()
    assert caplog.records and TICKET not in caplog.text and "***" in caplog.text


def test_load_seeds_tolerates_missing_file(tmp_path: Path) -> None:
    assert load_seeds(tmp_path / "no.json") == ()
    p = tmp_path / "s.json"
    p.write_text(json.dumps({"records": [{"code": "X-1", "typology": "t", "unit": "u", "quantity": 2}]}))
    assert load_seeds(p)[0].quantity == 2.0
