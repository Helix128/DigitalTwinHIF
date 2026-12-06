"""Compuerta de regresión: con las variables nuevas en su valor neutro, los casos actuales no cambian.

La huella (`fixtures/golden_cases.json`) se generó con el motor previo a docs/decisiones/variables-por-tipo.md.
Si un cambio la altera a propósito, regenérala con `GOLDEN_UPDATE=1 uv run pytest tests/test_regression_gate.py`
y justifica en el commit por qué cambia el resultado de Costanera.
"""

from __future__ import annotations

import hashlib
import json
import os
from dataclasses import asdict
from pathlib import Path

import pytest

from digital_twin.application.use_cases import CompareScenariosUseCase
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator

CASES_DIR = Path(__file__).resolve().parents[2] / "cases"
GOLDEN = Path(__file__).parent / "fixtures" / "golden_cases.json"
CASE_IDS = ("costanera_nueva_tajamar", "costanera_holanda_hospital", "el_cortijo_patagonica")


def _digest(obj: object) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, default=str).encode()).hexdigest()


def _snapshot() -> dict[str, list[dict[str, object]]]:
    uc = CompareScenariosUseCase(case_repo=JsonCaseRepository(CASES_DIR), simulator=DiscreteQueueTrafficSimulator())
    out: dict[str, list[dict[str, object]]] = {}
    for cid in CASE_IDS:
        rows = []
        for comp in uc.execute(case_id=cid):
            rows.append({
                "base_delay_veh_min": comp.base.total_delay_veh_min,
                "proposal_delay_veh_min": comp.proposal.total_delay_veh_min,
                "base_completed": comp.base.completed_trips,
                "proposal_completed": comp.proposal.completed_trips,
                "requested": comp.base.requested_trips,
                "sha": _digest({"base": asdict(comp.base), "proposal": asdict(comp.proposal)}),
            })
        out[cid] = rows
    return out


def test_casos_actuales_no_cambian() -> None:
    snap = _snapshot()
    if os.environ.get("GOLDEN_UPDATE") == "1":
        GOLDEN.write_text(json.dumps(snap, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        pytest.skip("huella regenerada")
    assert snap == json.loads(GOLDEN.read_text(encoding="utf-8"))
