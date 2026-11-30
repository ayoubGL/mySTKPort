"""Income projections and seeded Monte Carlo scenario bands.

Every result is a conditional scenario. The domain outputs carry method metadata so the UI
can display assumptions and the non-forecast label. Monte Carlo sampling uses NumPy floats
internally (a simulation, not ledger money) and converts final NOK outputs to Decimal.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

import numpy as np

from app.domain.money import ZERO, dec, money

TWELVE = Decimal("12")


@dataclass(frozen=True)
class IncomeProjectionInput:
    initial_value_nok: Decimal
    initial_annual_income_nok: Decimal
    starting_cost_basis_nok: Decimal
    monthly_contribution_nok: Decimal
    years: int
    dividend_growth: Decimal
    reinvest_dividends: bool = True
    annual_capital_growth: Decimal = ZERO

    @property
    def current_yield(self) -> Decimal:
        if self.initial_value_nok <= 0:
            return ZERO
        return self.initial_annual_income_nok / self.initial_value_nok


@dataclass(frozen=True)
class IncomeYear:
    year: int
    calendar_year: int
    annual_income_nok: Decimal
    monthly_income_nok: Decimal
    cumulative_dividends_nok: Decimal
    portfolio_value_nok: Decimal
    cumulative_contributions_nok: Decimal
    yield_on_cost: Decimal

    def as_dict(self) -> dict[str, Any]:
        return {
            "year": self.year,
            "calendar_year": self.calendar_year,
            "annual_income_nok": str(self.annual_income_nok),
            "monthly_income_nok": str(self.monthly_income_nok),
            "cumulative_dividends_nok": str(self.cumulative_dividends_nok),
            "portfolio_value_nok": str(self.portfolio_value_nok),
            "cumulative_contributions_nok": str(self.cumulative_contributions_nok),
            "yield_on_cost": str(self.yield_on_cost),
        }


def project_income(input_: IncomeProjectionInput, start_year: int) -> list[IncomeYear]:
    """Monthly-run-rate dividend-income scenario.

    Existing income grows at the scenario's annual dividend-growth rate. Each contribution
    buys shares at the starting yield, and reinvested dividends buy more at the same yield.
    This intentionally ignores share-price returns (a separate fan chart handles value);
    ``annual_capital_growth`` can add a stated mark-to-market assumption.
    """
    months = input_.years * 12
    income_run_rate = max(ZERO, input_.initial_annual_income_nok)
    value = max(ZERO, input_.initial_value_nok)
    starting_cost = max(ZERO, input_.starting_cost_basis_nok)
    total_contributions = ZERO
    cumulative_dividends = ZERO
    result: list[IncomeYear] = []

    monthly_growth = (Decimal("1") + input_.dividend_growth) ** (Decimal("1") / TWELVE) - Decimal(
        "1"
    )
    monthly_capital = (Decimal("1") + input_.annual_capital_growth) ** (
        Decimal("1") / TWELVE
    ) - Decimal("1")
    monthly_yield = input_.current_yield / TWELVE

    for month in range(1, months + 1):
        income_run_rate *= Decimal("1") + monthly_growth
        value += input_.monthly_contribution_nok
        total_contributions += input_.monthly_contribution_nok
        income_run_rate += input_.monthly_contribution_nok * input_.current_yield
        monthly_dividend = income_run_rate / TWELVE
        cumulative_dividends += monthly_dividend
        if input_.reinvest_dividends:
            value += monthly_dividend
            income_run_rate += monthly_dividend * input_.current_yield
        value *= Decimal("1") + monthly_capital
        # A value yield is not guaranteed; suppress unused warning noise in static analysis.
        _ = monthly_yield
        if month % 12 == 0:
            year_index = month // 12
            cost_basis = starting_cost + total_contributions
            result.append(
                IncomeYear(
                    year=year_index,
                    calendar_year=start_year + year_index,
                    annual_income_nok=money(income_run_rate),
                    monthly_income_nok=money(income_run_rate / TWELVE),
                    cumulative_dividends_nok=money(cumulative_dividends),
                    portfolio_value_nok=money(value),
                    cumulative_contributions_nok=money(total_contributions),
                    yield_on_cost=income_run_rate / cost_basis if cost_basis > 0 else ZERO,
                )
            )
    return result


def project_income_scenarios(
    *,
    initial_value_nok: Decimal,
    initial_annual_income_nok: Decimal,
    starting_cost_basis_nok: Decimal,
    monthly_contribution_nok: Decimal,
    years: int,
    growth_scenarios: dict[str, Decimal],
    start_year: int,
    annual_capital_growth: Decimal = ZERO,
) -> dict[str, dict[str, list[dict[str, Any]]]]:
    output: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for name, growth in growth_scenarios.items():
        output[name] = {}
        for label, reinvest in (("reinvested", True), ("paid_out", False)):
            years_rows = project_income(
                IncomeProjectionInput(
                    initial_value_nok=initial_value_nok,
                    initial_annual_income_nok=initial_annual_income_nok,
                    starting_cost_basis_nok=starting_cost_basis_nok,
                    monthly_contribution_nok=monthly_contribution_nok,
                    years=years,
                    dividend_growth=growth,
                    reinvest_dividends=reinvest,
                    annual_capital_growth=annual_capital_growth,
                ),
                start_year,
            )
            output[name][label] = [row.as_dict() for row in years_rows]
    return output


@dataclass(frozen=True)
class MonteCarloInput:
    initial_value_nok: Decimal
    monthly_contribution_nok: Decimal
    historical_monthly_returns: Sequence[float]
    years: int
    simulations: int = 4000
    seed: int = 20261126
    goal_value_nok: Decimal | None = None


@dataclass(frozen=True)
class MonteCarloBand:
    year: int
    p10_nok: Decimal
    p50_nok: Decimal
    p90_nok: Decimal
    contributions_nok: Decimal

    def as_dict(self) -> dict[str, Any]:
        return {
            "year": self.year,
            "p10_nok": str(self.p10_nok),
            "p50_nok": str(self.p50_nok),
            "p90_nok": str(self.p90_nok),
            "contributions_nok": str(self.contributions_nok),
        }


@dataclass(frozen=True)
class MonteCarloResult:
    bands: tuple[MonteCarloBand, ...]
    method: str
    seed: int
    simulations: int
    historical_months: int
    historical_mean_monthly_return: Decimal
    historical_std_monthly_return: Decimal
    note: str
    probability_above_goal: Decimal | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "bands": [b.as_dict() for b in self.bands],
            "method": self.method,
            "seed": self.seed,
            "simulations": self.simulations,
            "historical_months": self.historical_months,
            "historical_mean_monthly_return": str(self.historical_mean_monthly_return),
            "historical_std_monthly_return": str(self.historical_std_monthly_return),
            "note": self.note,
            "probability_above_goal": (
                str(self.probability_above_goal)
                if self.probability_above_goal is not None
                else None
            ),
        }


def _money_from_float(value: float) -> Decimal:
    return money(dec(round(float(value), 2)))


def monte_carlo_fan(input_: MonteCarloInput) -> MonteCarloResult:
    if input_.years < 1 or input_.years > 30:
        raise ValueError("Horizon must be between 1 and 30 years")
    if input_.simulations < 100 or input_.simulations > 50_000:
        raise ValueError("Simulations must be between 100 and 50,000")
    returns = np.asarray(input_.historical_monthly_returns, dtype=float)
    if returns.size == 0:
        raise ValueError("At least one historical monthly return is required")
    if not np.all(np.isfinite(returns)):
        raise ValueError("Historical returns contain non-finite values")

    months = input_.years * 12
    rng = np.random.default_rng(input_.seed)
    sampled = rng.choice(returns, size=(input_.simulations, months), replace=True)
    initial = float(input_.initial_value_nok)
    contribution = float(input_.monthly_contribution_nok)
    values = np.full(input_.simulations, initial, dtype=float)
    bands: list[MonteCarloBand] = [
        MonteCarloBand(
            year=0,
            p10_nok=money(input_.initial_value_nok),
            p50_nok=money(input_.initial_value_nok),
            p90_nok=money(input_.initial_value_nok),
            contributions_nok=ZERO,
        )
    ]
    for month in range(1, months + 1):
        values = (values + contribution) * (1.0 + sampled[:, month - 1])
        if month % 12 == 0:
            p10, p50, p90 = np.percentile(values, [10, 50, 90])
            bands.append(
                MonteCarloBand(
                    year=month // 12,
                    p10_nok=_money_from_float(float(p10)),
                    p50_nok=_money_from_float(float(p50)),
                    p90_nok=_money_from_float(float(p90)),
                    contributions_nok=money(contribution * month),
                )
            )
    mean = float(returns.mean())
    std = float(returns.std(ddof=1)) if returns.size > 1 else 0.0
    probability: Decimal | None = None
    if input_.goal_value_nok is not None:
        successes = int(np.count_nonzero(values >= float(input_.goal_value_nok)))
        probability = dec(round(successes / input_.simulations, 4))
    return MonteCarloResult(
        bands=tuple(bands),
        method="Bootstrap of the supplied historical monthly total returns, with replacement",
        seed=input_.seed,
        simulations=input_.simulations,
        historical_months=int(returns.size),
        historical_mean_monthly_return=dec(round(mean, 6)),
        historical_std_monthly_return=dec(round(std, 6)),
        note=(
            "Scenario based on stated assumptions and historical sampling. Not a forecast, "
            "target or recommendation. Real outcomes can fall outside these bands."
        ),
        probability_above_goal=probability,
    )


def required_monthly_contribution(
    *,
    target_monthly_income_nok: Decimal,
    years: int,
    initial_value_nok: Decimal,
    initial_annual_income_nok: Decimal,
    starting_cost_basis_nok: Decimal,
    dividend_growth: Decimal,
    start_year: int,
    upper_bound_nok: Decimal = Decimal("1000000"),
) -> tuple[Decimal | None, Decimal | None]:
    """Solve for the monthly contribution needed to reach a target income.

    Returns ``(required_contribution, monthly_income_at_(target_solicited)_contribution)``.
    Dividend reinvestment is enabled. Uses deterministic bisection on the same projection
    engine shown in the UI, so the answer is explainable and seed-free.
    """
    target_annual = max(ZERO, target_monthly_income_nok) * TWELVE
    if target_annual <= 0:
        return ZERO, ZERO

    def income_for(contribution: Decimal) -> Decimal:
        rows = project_income(
            IncomeProjectionInput(
                initial_value_nok=initial_value_nok,
                initial_annual_income_nok=initial_annual_income_nok,
                starting_cost_basis_nok=starting_cost_basis_nok,
                monthly_contribution_nok=contribution,
                years=years,
                dividend_growth=dividend_growth,
                reinvest_dividends=True,
            ),
            start_year,
        )
        return rows[-1].annual_income_nok if rows else initial_annual_income_nok

    if income_for(ZERO) >= target_annual:
        return ZERO, money(income_for(ZERO) / TWELVE)
    if income_for(upper_bound_nok) < target_annual:
        return None, money(income_for(upper_bound_nok) / TWELVE)
    low, high = ZERO, upper_bound_nok
    for _ in range(60):
        mid = (low + high) / 2
        if income_for(mid) >= target_annual:
            high = mid
        else:
            low = mid
    return money(high), money(income_for(high) / TWELVE)
