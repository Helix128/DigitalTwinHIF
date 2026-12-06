"""Calculadora determinista de costo B2B del atraso, rediseño o cancelación (VPN en rangos)."""

from __future__ import annotations

from digital_twin.domain.models import (
    EvidenceStatus,
    FinancialAssumptions,
    VpnRangeComparison,
)


class DeterministicVpnCalculator:
    """Implementación determinista de FinanceCalculatorPort.

    Compara el VPN del calendario base contra un escenario con atraso, rediseño o cancelación.
    Evita doble conteo: los gastos incrementales de espera y reproceso se descuentan en los meses
    de atraso, mientras los flujos operativos netos se desplazan al inicio efectivo de operación.
    Entrega un rango (bajo / medio / alto) variando tasa de descuento y costos incrementales ±20%.
    """

    def evaluate_delay_vpn(self, assumptions: FinancialAssumptions) -> VpnRangeComparison:
        base_npv = self._compute_base_npv(
            capex=assumptions.capex_musd,
            annual_cf=assumptions.annual_net_cashflow_musd,
            years=assumptions.operating_years,
            r=assumptions.discount_rate_annual,
        )

        # Escenario optimista (menor pérdida): tasa -1.5 pp (piso 3%), holding/rediseño x 0.8
        npv_high = self._compute_delayed_npv(
            assumptions=assumptions,
            r=max(0.03, assumptions.discount_rate_annual - 0.015),
            cost_multiplier=0.8,
        )
        # Escenario central
        npv_mid = self._compute_delayed_npv(
            assumptions=assumptions,
            r=assumptions.discount_rate_annual,
            cost_multiplier=1.0,
        )
        # Escenario exigente (mayor pérdida): tasa +1.5 pp, holding/rediseño x 1.2
        npv_low = self._compute_delayed_npv(
            assumptions=assumptions,
            r=min(0.35, assumptions.discount_rate_annual + 0.015),
            cost_multiplier=1.2,
        )

        # Garantizar orden low <= mid <= high
        ordered = sorted((npv_low, npv_mid, npv_high))
        low_v, mid_v, high_v = ordered[0], ordered[1], ordered[2]

        summary = (
            f"CAPEX={assumptions.capex_musd:.1f} {assumptions.currency}, "
            f"flujo anual={assumptions.annual_net_cashflow_musd:.1f}, "
            f"tasa={assumptions.discount_rate_annual * 100:.1f}%, "
            f"atraso={assumptions.delay_months} meses, "
            f"rediseño={assumptions.redesign_cost_musd:.1f}. "
            "Rango refleja sensibilidad de supuestos (±1.5 pp tasa y ±20% costos incrementales)."
        )

        return VpnRangeComparison(
            currency=assumptions.currency,
            base_npv_musd=round(base_npv, 2),
            delayed_npv_low_musd=round(low_v, 2),
            delayed_npv_mid_musd=round(mid_v, 2),
            delayed_npv_high_musd=round(high_v, 2),
            delta_npv_low_musd=round(low_v - base_npv, 2),
            delta_npv_mid_musd=round(mid_v - base_npv, 2),
            delta_npv_high_musd=round(high_v - base_npv, 2),
            assumptions_summary=summary,
            data_status=EvidenceStatus.SUPUESTO,
        )

    @staticmethod
    def _compute_base_npv(*, capex: float, annual_cf: float, years: int, r: float) -> float:
        pv_flows = sum(annual_cf / ((1.0 + r) ** y) for y in range(1, years + 1))
        return pv_flows - capex

    @staticmethod
    def _compute_delayed_npv(
        *,
        assumptions: FinancialAssumptions,
        r: float,
        cost_multiplier: float,
    ) -> float:
        delay_years = assumptions.delay_months / 12.0
        r_monthly = (1.0 + r) ** (1.0 / 12.0) - 1.0

        holding_pv = sum(
            (assumptions.monthly_holding_cost_musd * cost_multiplier) / ((1.0 + r_monthly) ** m)
            for m in range(1, assumptions.delay_months + 1)
        )
        redesign_pv = (assumptions.redesign_cost_musd * cost_multiplier) / (
            (1.0 + r) ** (delay_years / 2.0)
        )

        if assumptions.is_cancelled:
            salvage_pv = assumptions.salvage_value_musd / ((1.0 + r) ** delay_years)
            return salvage_pv - assumptions.capex_musd - holding_pv - redesign_pv

        pv_shifted_flows = sum(
            assumptions.annual_net_cashflow_musd / ((1.0 + r) ** (delay_years + y))
            for y in range(1, assumptions.operating_years + 1)
        )
        return pv_shifted_flows - assumptions.capex_musd - holding_pv - redesign_pv
