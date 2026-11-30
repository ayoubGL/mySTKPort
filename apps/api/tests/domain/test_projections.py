"""Projection scenarios and deterministic fan-chart tests."""

from __future__ import annotations

from decimal import Decimal

from app.domain.projections import (
    MonteCarloInput,
    monte_carlo_fan,
    project_income_scenarios,
    required_monthly_contribution,
)


def test_income_scenarios_are_ordered_and_terminal() -> None:
    scenarios = project_income_scenarios(
        initial_value_nok=Decimal("50000"),
        initial_annual_income_nok=Decimal("1500"),
        starting_cost_basis_nok=Decimal("45000"),
        monthly_contribution_nok=Decimal("1000"),
        years=10,
        growth_scenarios={"low": Decimal("0"), "base": Decimal("0.02"), "high": Decimal("0.04")},
        start_year=2026,
    )
    for scenario in scenarios.values():
        assert len(scenario["reinvested"]) == 10
        assert len(scenario["paid_out"]) == 10
    low = Decimal(scenarios["low"]["reinvested"][-1]["annual_income_nok"])
    base = Decimal(scenarios["base"]["reinvested"][-1]["annual_income_nok"])
    high = Decimal(scenarios["high"]["reinvested"][-1]["annual_income_nok"])
    assert low < base < high
    assert scenarios["base"]["reinvested"][-1]["calendar_year"] == 2036


def test_monte_carlo_is_reproducible_and_ordered() -> None:
    payload = MonteCarloInput(
        initial_value_nok=Decimal("50000"),
        monthly_contribution_nok=Decimal("1000"),
        historical_monthly_returns=[0.01, -0.02, 0.015, 0.0, 0.005] * 12,
        years=5,
        simulations=500,
        seed=42,
        goal_value_nok=Decimal("120000"),
    )
    first = monte_carlo_fan(payload)
    second = monte_carlo_fan(payload)
    assert first.as_dict() == second.as_dict()
    assert first.bands[0].year == 0
    assert first.bands[-1].year == 5
    for band in first.bands:
        assert band.p10_nok <= band.p50_nok <= band.p90_nok
    assert first.probability_above_goal is not None
    assert 0 <= first.probability_above_goal <= 1
    assert "Not a forecast" in first.note or "not a forecast" in first.note.lower()


def test_required_contribution_solves_to_target() -> None:
    required, projected_income = required_monthly_contribution(
        target_monthly_income_nok=Decimal("500"),
        years=10,
        initial_value_nok=Decimal("50000"),
        initial_annual_income_nok=Decimal("1500"),
        starting_cost_basis_nok=Decimal("45000"),
        dividend_growth=Decimal("0.02"),
        start_year=2026,
    )
    assert required is not None
    assert required > 0
    assert projected_income is not None
    assert projected_income >= Decimal("499")
