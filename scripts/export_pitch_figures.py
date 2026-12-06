"""Exporta las cifras del motor que usan el video, la narración y el pitch.

Fuente única: el motor real (simulador, optimizador Karp y calculadora VPN) sobre `cases/`.
Nada se copia a mano: si cambian los casos o el motor, se vuelve a ejecutar.

    cd backend && uv run python ../scripts/export_pitch_figures.py

Escribe `docs/proyecto/pitch/figuras-motor.json` y `video/data/figures.json`.
Estados de evidencia (AGENTS.md): la demanda es `supuesto`, la simulación y el VPN son `estimado`.
"""

from __future__ import annotations

import json
from dataclasses import fields
from pathlib import Path

from digital_twin.application.use_cases import CompareScenariosUseCase, OptimizeSignalPlanUseCase
from digital_twin.domain.models import FinancialAssumptions, OptimizationConstraints
from digital_twin.infrastructure.finance.vpn_calculator import DeterministicVpnCalculator
from digital_twin.infrastructure.optimization.constrained_signal_optimizer import ConstrainedSignalOptimizer
from digital_twin.infrastructure.persistence.json_case_repository import JsonCaseRepository
from digital_twin.infrastructure.simulation.discrete_queue_engine import DiscreteQueueTrafficSimulator

ROOT = Path(__file__).resolve().parents[1]
CASES = ROOT / "cases"
DEMAND = "dem_mid"
MAX_TRANSVERSAL_SATURATION = 0.85


def _scenario(res) -> dict:  # noqa: ANN001
    return {
        "requested": res.requested_trips,
        "completed": res.completed_trips,
        "pending": res.pending_trips,
        "total_delay_veh_min": round(res.total_delay_veh_min, 2),
        "links": [
            {"id": m.link_id, "max_queue_veh": m.max_queue_veh, "capacity_veh": m.storage_capacity_veh,
             "transversal": m.is_transversal}
            for m in res.link_metrics
        ],
    }


def _comparison(comp) -> dict:  # noqa: ANN001
    delta = 1 - comp.proposal.total_delay_veh_min / comp.base.total_delay_veh_min
    return {
        "base": _scenario(comp.base),
        "proposal": _scenario(comp.proposal),
        "delay_reduction_pct": round(delta * 100, 1),
        "rejected_for_spillover": comp.proposal_rejected_for_spillover,
        "same_demand": comp.base.demand_fingerprint == comp.proposal.demand_fingerprint,
        "balance_ok": comp.proposal.completed_trips + comp.proposal.pending_trips == comp.proposal.requested_trips,
    }


def main() -> None:
    repo = JsonCaseRepository(CASES)
    sim = DiscreteQueueTrafficSimulator()
    compare = CompareScenariosUseCase(case_repo=repo, simulator=sim)
    optimize = OptimizeSignalPlanUseCase(case_repo=repo, optimizer=ConstrainedSignalOptimizer(simulator=sim))
    out: dict = {"demand_id": DEMAND, "evidence": {"demand": "supuesto", "simulation": "estimado", "vpn": "estimado"}}

    for case_id in ("costanera_nueva_tajamar", "costanera_holanda_hospital"):
        case = repo.get_case(case_id)
        fixed = compare.execute(case_id=case_id, demand_id=DEMAND, record_timeline=False)[0]
        opt = optimize.execute(
            case_id=case_id, demand_id=DEMAND,
            constraints=OptimizationConstraints(max_transversal_saturation=MAX_TRANSVERSAL_SATURATION),
        )
        entry = {
            "name": case.name,
            "fixed_proposal": _comparison(fixed),
            "karp": {
                "feasible": opt.feasible,
                "evaluations": opt.iterations_evaluated,
                "reason": opt.reason,
                **_comparison(opt.comparison),
            },
        }
        out[case_id] = entry

    tajamar = repo.get_case("costanera_nueva_tajamar")
    names = {f.name for f in fields(FinancialAssumptions)}
    assumptions = FinancialAssumptions(**{k: v for k, v in tajamar.financial_defaults.items() if k in names}) \
        if isinstance(tajamar.financial_defaults, dict) else tajamar.financial_defaults
    vpn = DeterministicVpnCalculator().evaluate_delay_vpn(assumptions)
    out["vpn_nueva_tajamar"] = {
        "status": "estimado",
        "assumptions": {"delay_months": assumptions.delay_months, "redesign_cost_musd": assumptions.redesign_cost_musd},
        "delta_npv_low_musd": round(vpn.delta_npv_low_musd, 2),
        "delta_npv_mid_musd": round(vpn.delta_npv_mid_musd, 2),
        "delta_npv_high_musd": round(vpn.delta_npv_high_musd, 2),
    }

    text = json.dumps(out, indent=2, ensure_ascii=False) + "\n"
    for target in (ROOT / "docs/proyecto/pitch/figuras-motor.json", ROOT / "video/data/figures.json"):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8")
        print("escrito", target.relative_to(ROOT))


if __name__ == "__main__":
    main()
