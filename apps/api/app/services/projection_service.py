"""Scenario projections and goal tracking, built on pure domain engines."""

from __future__ import annotations

import hashlib
import itertools
import json
from bisect import bisect_right
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (
    FanBandOut,
    FanChartOut,
    FanRequest,
    GoalCreate,
    GoalOut,
    GoalProjectionOut,
    GoalUpdate,
    IncomeProjectionOut,
    IncomeProjectionRequest,
    IncomeProjectionRowOut,
    ProjectionAssumptionsOut,
)
from app.domain.money import ZERO, money
from app.domain.projections import (
    MonteCarloInput,
    monte_carlo_fan,
    project_income_scenarios,
    required_monthly_contribution,
)
from app.models import (
    Dividend,
    FundamentalsSnapshot,
    FxRate,
    Goal,
    Instrument,
    Price,
    SimulationRun,
)
from app.services.portfolio_service import load_portfolio_summary
from app.services.settings_service import get_user_settings


class ProjectionProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _goal_out(goal: Goal) -> GoalOut:
    return GoalOut(
        id=goal.id,
        name=goal.name,
        target_monthly_income=goal.target_monthly_income,
        target_year=goal.target_year,
        monthly_contribution=goal.monthly_contribution,
        active=goal.active,
        created_at=goal.created_at,
    )


def list_goals(db: Session) -> list[GoalOut]:
    return [
        _goal_out(goal)
        for goal in db.scalars(select(Goal).order_by(Goal.active.desc(), Goal.id)).all()
    ]


def create_goal(db: Session, payload: GoalCreate) -> GoalOut:
    if payload.active:
        for existing in db.scalars(select(Goal).where(Goal.active.is_(True))).all():
            existing.active = False
    goal = Goal(
        name=payload.name,
        target_monthly_income=payload.target_monthly_income,
        target_year=payload.target_year,
        monthly_contribution=payload.monthly_contribution,
        active=payload.active,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return _goal_out(goal)


def update_goal(db: Session, goal_id: int, payload: GoalUpdate) -> GoalOut:
    goal = db.get(Goal, goal_id)
    if goal is None:
        raise ProjectionProblem("Goal not found.", status_code=404)
    if payload.name is not None:
        goal.name = payload.name
    if payload.target_monthly_income is not None:
        goal.target_monthly_income = payload.target_monthly_income
    if payload.target_year is not None:
        goal.target_year = payload.target_year
    if payload.monthly_contribution is not None:
        goal.monthly_contribution = payload.monthly_contribution
    if payload.active is not None:
        goal.active = payload.active
        if goal.active:
            for other in db.scalars(select(Goal).where(Goal.id != goal.id)).all():
                other.active = False
    db.commit()
    db.refresh(goal)
    return _goal_out(goal)


def delete_goal(db: Session, goal_id: int) -> dict[str, object]:
    goal = db.get(Goal, goal_id)
    if goal is None:
        raise ProjectionProblem("Goal not found.", status_code=404)
    db.delete(goal)
    db.commit()
    return {"deleted": 1, "goal_id": goal_id}


def _annual_dividends(db: Session, instrument_id: int) -> dict[int, Decimal]:
    rows = db.scalars(
        select(Dividend).where(
            Dividend.instrument_id == instrument_id,
            Dividend.status == "PAID",
        )
    ).all()
    by_date: dict[date, Decimal] = {}
    for row in rows:
        by_date[row.ex_date] = max(by_date.get(row.ex_date, ZERO), row.amount)
    annual: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for ex_date, amount in by_date.items():
        annual[ex_date.year] += amount
    return dict(annual)


def _growth_defaults(
    db: Session, summary: Any, fallback: Any
) -> tuple[Decimal, Decimal, Decimal, str, int]:
    weighted_rate = ZERO
    total_weight = ZERO
    observed = 0
    for holding in summary.holdings:
        annual = _annual_dividends(db, holding.instrument_id)
        complete = sorted(year for year in annual if year < date.today().year and annual[year] > 0)
        rate: Decimal | None = None
        if len(complete) >= 2:
            usable = complete[-5:]
            first, last = usable[0], usable[-1]
            period = last - first
            if period > 0 and annual[first] > 0:
                ratio = annual[last] / annual[first]
                growth = (ratio ** (Decimal("1") / Decimal(period))) - Decimal("1")
                rate = max(Decimal("-0.10"), min(fallback.max_dividend_growth, growth))
                observed += 1
        if rate is None:
            fundamentals = db.scalar(
                select(FundamentalsSnapshot)
                .where(FundamentalsSnapshot.instrument_id == holding.instrument_id)
                .order_by(FundamentalsSnapshot.as_of.desc())
                .limit(1)
            )
            if fundamentals:
                stored = (fundamentals.payload or {}).get("long_run_dividend_growth")
                if stored is not None:
                    try:
                        rate = Decimal(str(stored))
                    except Exception:
                        rate = None
        if rate is not None and holding.market_value_nok > 0:
            weighted_rate += rate * holding.market_value_nok
            total_weight += holding.market_value_nok
    base = weighted_rate / total_weight if total_weight > 0 else fallback.base_dividend_growth
    base = max(Decimal("-0.05"), min(fallback.max_dividend_growth, base))
    low = max(Decimal("-0.05"), base - Decimal("0.02"))
    high = min(fallback.max_dividend_growth, base + Decimal("0.02"))
    if observed:
        source = (
            f"Weighted from dividend history across {observed} holding(s), capped at "
            f"{fallback.max_dividend_growth:.0%}."
        )
    elif total_weight > 0:
        source = "Weighted from stored long-run dividend-growth assumptions; editable below."
    else:
        source = "Using the configured base assumption; no higher-quality history is available."
    return low, base, high, source, observed


def _monthly_returns_from_benchmark(
    db: Session, benchmark_ticker: str | None
) -> tuple[list[float], str, int]:
    if not benchmark_ticker:
        raise ProjectionProblem(
            "Choose a benchmark and refresh market data before running the fan chart.",
            status_code=409,
        )
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == benchmark_ticker))
    if instrument is None:
        raise ProjectionProblem(
            "The benchmark is not cached locally. Refresh data or choose another instrument.",
            status_code=409,
        )
    cutoff = date.today()
    start = date(cutoff.year - 6, 1, 1)
    prices = list(
        db.scalars(
            select(Price)
            .where(
                Price.instrument_id == instrument.id,
                Price.date >= start,
                Price.date <= cutoff,
            )
            .order_by(Price.date)
        ).all()
    )
    if len(prices) < 12:
        raise ProjectionProblem(
            "Not enough benchmark history is cached. Refresh market data and try again.",
            status_code=409,
        )
    fx_rows = list(
        db.scalars(
            select(FxRate)
            .where(
                FxRate.base == instrument.currency,
                FxRate.quote == "NOK",
                FxRate.date <= cutoff,
            )
            .order_by(FxRate.date)
        ).all()
    )
    fx_dates = [row.date for row in fx_rows]
    fx_values = [row.rate for row in fx_rows]

    def fx_on(day: date) -> Decimal:
        if instrument.currency == "NOK":
            return Decimal("1")
        position = bisect_right(fx_dates, day) - 1
        if position >= 0:
            return fx_values[position]
        return Decimal("1")

    monthly: dict[tuple[int, int], Decimal] = {}
    for price in prices:
        close = price.adj_close or price.close
        monthly[(price.date.year, price.date.month)] = close * fx_on(price.date)
    ordered = [monthly[key] for key in sorted(monthly)]
    if len(ordered) < 7:
        raise ProjectionProblem(
            "At least seven monthly benchmark observations are needed.", status_code=409
        )
    returns = []
    for previous, current in itertools.pairwise(ordered):
        if previous <= 0:
            continue
        returns.append(float((current - previous) / previous))
    if len(returns) < 6:
        raise ProjectionProblem("Not enough clean benchmark returns were available.")
    return returns[-120:], instrument.ticker, len(returns[-120:])


def _assumptions(
    *,
    summary: Any,
    monthly: Decimal,
    years: int,
    low: Decimal,
    base: Decimal,
    high: Decimal,
    growth_source: str,
    max_growth: Decimal,
    capital_growth: Decimal,
) -> list[str]:
    return [
        (
            "Starting income is the projected run-rate on current shares "
            f"({money(summary.projected_income_nok)} NOK/year), not a promise of future dividends."
        ),
        (
            f"Current invested value is {money(summary.holdings_value_nok)} NOK; cash is excluded "
            "from the income projection."
        ),
        (
            f"Contributions of {money(monthly)} NOK are made at the start of each month for "
            f"{years} years."
        ),
        (
            f"Dividend growth is {low:.1%} / {base:.1%} / {high:.1%}; it is capped at "
            f"{max_growth:.0%} per year."
        ),
        f"Growth source: {growth_source}",
        (
            f"Capital-value growth is a stated {capital_growth:.1%} per year assumption, "
            "not a market forecast."
        ),
        (
            "Dividends are assumed to be spread evenly through the year for display; "
            "real payments are lumpy."
        ),
        "All figures are nominal NOK and pre-tax. Scenario, not a forecast or advice.",
    ]


def build_income_projection(db: Session, payload: IncomeProjectionRequest) -> IncomeProjectionOut:
    settings = get_user_settings(db)
    summary = load_portfolio_summary(db)
    low, base, high, source, _observed = _growth_defaults(db, summary, settings.projections)
    if payload.low_growth is not None:
        low = payload.low_growth
    if payload.base_growth is not None:
        base = payload.base_growth
    if payload.high_growth is not None:
        high = payload.high_growth
    if not (low <= base <= high):
        raise ProjectionProblem("Growth scenarios must be ordered low ≤ base ≤ high.")
    monthly = (
        money(payload.monthly_contribution)
        if payload.monthly_contribution is not None
        else money(settings.monthly_budget)
    )
    years = payload.horizon_years
    start_year = date.today().year
    initial_income = summary.projected_income_nok
    initial_value = summary.holdings_value_nok
    cost_basis = summary.cost_basis_nok
    scenarios = project_income_scenarios(
        initial_value_nok=initial_value,
        initial_annual_income_nok=initial_income,
        starting_cost_basis_nok=cost_basis,
        monthly_contribution_nok=monthly,
        years=years,
        growth_scenarios={"low": low, "base": base, "high": high},
        start_year=start_year,
        annual_capital_growth=payload.annual_capital_growth,
    )
    typed_scenarios = {
        name: {
            key: [IncomeProjectionRowOut.model_validate(row) for row in rows]
            for key, rows in scenario.items()
        }
        for name, scenario in scenarios.items()
    }
    assumptions = _assumptions(
        summary=summary,
        monthly=monthly,
        years=years,
        low=low,
        base=base,
        high=high,
        growth_source=source,
        max_growth=settings.projections.max_dividend_growth,
        capital_growth=payload.annual_capital_growth,
    )
    return IncomeProjectionOut(
        assumptions=ProjectionAssumptionsOut(
            initial_value_nok=initial_value,
            initial_annual_income_nok=initial_income,
            starting_cost_basis_nok=cost_basis,
            current_yield=summary.current_yield,
            monthly_contribution_nok=monthly,
            horizon_years=years,
            start_year=start_year,
            low_growth=low,
            base_growth=base,
            high_growth=high,
            growth_cap=settings.projections.max_dividend_growth,
            growth_source=source,
            annual_capital_growth=payload.annual_capital_growth,
        ),
        scenarios=typed_scenarios,
        labels={
            "low": "Low growth",
            "base": "Base growth",
            "high": "High growth",
            "reinvested": "Dividends reinvested",
            "paid_out": "Dividends paid out",
        },
        notes=assumptions,
    )


def _hash(payload: dict[str, Any]) -> str:
    return hashlib.sha256(
        json.dumps(payload, sort_keys=True, default=str, separators=(",", ":")).encode()
    ).hexdigest()


def build_fan(
    db: Session,
    payload: FanRequest,
) -> FanChartOut:
    settings = get_user_settings(db)
    summary = load_portfolio_summary(db)
    returns, source_ticker, _count = _monthly_returns_from_benchmark(
        db, settings.benchmark.ticker if settings.benchmark.enabled else None
    )
    monthly = (
        payload.monthly_contribution
        if payload.monthly_contribution is not None
        else settings.monthly_budget
    )
    initial_value = money(summary.total_value_nok + payload.initial_addition_nok)
    inputs = {
        "initial": str(initial_value),
        "monthly": str(money(monthly)),
        "years": payload.horizon_years,
        "simulations": payload.simulations,
        "seed": payload.seed,
        "goal": str(payload.goal_value_nok) if payload.goal_value_nok is not None else None,
        "returns": [round(value, 8) for value in returns],
        "source": source_ticker,
    }
    inputs_hash = _hash(inputs)
    cached = db.scalar(
        select(SimulationRun).where(
            SimulationRun.kind == "fan",
            SimulationRun.inputs_hash == inputs_hash,
        )
    )
    if cached is not None:
        return FanChartOut.model_validate({**cached.result, "cached": True})
    try:
        result = monte_carlo_fan(
            MonteCarloInput(
                initial_value_nok=initial_value,
                monthly_contribution_nok=money(monthly),
                historical_monthly_returns=returns,
                years=payload.horizon_years,
                simulations=payload.simulations,
                seed=payload.seed,
                goal_value_nok=payload.goal_value_nok,
            )
        )
    except ValueError as exc:
        raise ProjectionProblem(str(exc)) from exc
    assumptions = [
        (
            f"Bootstrap resampling of {len(returns)} monthly {source_ticker} total returns "
            "converted to NOK."
        ),
        (
            f"Starting portfolio value is {initial_value} NOK, including cash and any "
            "scenario addition."
        ),
        f"Monthly contributions of {money(monthly)} NOK are added at the start of each month.",
        "Sampling is seeded and reproducible; the same inputs produce the same scenario set.",
        "Historical returns are not a forecast. The actual future distribution can differ.",
        "Scenario only. Not a forecast, target or advice.",
    ]
    response = FanChartOut(
        bands=[FanBandOut.model_validate(band.as_dict()) for band in result.bands],
        method=result.method,
        seed=result.seed,
        simulations=result.simulations,
        historical_months=result.historical_months,
        historical_mean_monthly_return=result.historical_mean_monthly_return,
        historical_std_monthly_return=result.historical_std_monthly_return,
        probability_above_goal=result.probability_above_goal,
        note=result.note,
        return_source=source_ticker,
        initial_value_nok=initial_value,
        monthly_contribution_nok=money(monthly),
        cached=False,
        assumptions=assumptions,
    )
    db.add(
        SimulationRun(
            kind="fan",
            seed=payload.seed,
            inputs_hash=inputs_hash,
            inputs=inputs,
            result=response.model_dump(mode="json"),
        )
    )
    db.commit()
    return response


def build_goal_projection(db: Session, goal_id: int | None = None) -> GoalProjectionOut:
    settings = get_user_settings(db)
    summary = load_portfolio_summary(db)
    goal = (
        db.get(Goal, goal_id)
        if goal_id is not None
        else db.scalar(select(Goal).where(Goal.active.is_(True)).order_by(Goal.id).limit(1))
    )
    if goal is None:
        raise ProjectionProblem("No active goal exists. Create one first.", status_code=404)
    today = date.today()
    years = max(1, goal.target_year - today.year)
    target_annual = money(goal.target_monthly_income * Decimal("12"))
    low, base, high, growth_source, _ = _growth_defaults(db, summary, settings.projections)
    target_value = target_annual / summary.current_yield if summary.current_yield > 0 else None
    required, _income = required_monthly_contribution(
        target_monthly_income_nok=goal.target_monthly_income,
        years=years,
        initial_value_nok=summary.holdings_value_nok,
        initial_annual_income_nok=summary.projected_income_nok,
        starting_cost_basis_nok=summary.cost_basis_nok,
        dividend_growth=base,
        start_year=today.year,
    )
    planned = goal.monthly_contribution or settings.monthly_budget
    fan_request = FanRequest(
        horizon_years=years,
        simulations=settings.projections.simulations,
        seed=settings.projections.seed,
        monthly_contribution=planned,
        goal_value_nok=money(target_value) if target_value is not None else None,
    )
    fan = build_fan(db, fan_request)
    scenarios_out = build_income_projection(
        db,
        IncomeProjectionRequest(
            horizon_years=years,
            monthly_contribution=planned,
            low_growth=low,
            base_growth=base,
            high_growth=high,
        ),
    )
    assumed_notes = [
        "Goal probability is the share of seeded bootstrap paths whose portfolio value reached "
        "the capital implied by the target income at today's yield. It is not a promise.",
        "Required contribution is solved with the same deterministic income projection shown "
        "above.",
        "Target yield is assumed constant; real yields and prices move.",
    ]
    return GoalProjectionOut(
        goal=_goal_out(goal),
        years_to_target=years,
        target_annual_income_nok=target_annual,
        target_portfolio_value_nok=money(target_value) if target_value is not None else None,
        required_monthly_contribution_nok=required,
        planned_monthly_contribution_nok=money(planned),
        probability_of_goal_nok=fan.probability_above_goal,
        bands=fan.bands,
        scenarios=scenarios_out.scenarios,
        assumptions=[*fan.assumptions, *assumed_notes, f"Growth source: {growth_source}"],
        notes=[
            "Scenario based on stated assumptions. Not a forecast or advice.",
            "If the target year is less than one year away, a one-year horizon is used.",
        ],
        seed=fan.seed,
    )
