"""Deterministic allocation engine invariants."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.domain.allocation import (
    AllocationConstraints,
    AllocationInput,
    Candidate,
    HoldingSnapshot,
    build_monthly_plan,
)
from app.domain.enums import HealthStatus
from app.domain.fees import FeeSchedule
from hypothesis import given, settings
from hypothesis import strategies as st

TODAY = date(2026, 11, 26)


def holding(
    instrument_id: int,
    ticker: str,
    sector: str,
    value: str,
    status: str = HealthStatus.HEALTHY.value,
    currency: str = "NOK",
    dividend_yield: str = "0.03",
) -> HoldingSnapshot:
    return HoldingSnapshot(
        instrument_id=instrument_id,
        ticker=ticker,
        name=f"{ticker} ASA",
        sector=sector,
        country="Norway" if currency == "NOK" else "United States",
        currency=currency,
        market_value_nok=Decimal(value),
        health_status=status,
        health_score=80 if status == HealthStatus.HEALTHY.value else 55,
        dividend_yield=Decimal(dividend_yield),
    )


def candidate(
    instrument_id: int,
    ticker: str,
    sector: str,
    price: str = "100",
    status: str = HealthStatus.HEALTHY.value,
    currency: str = "NOK",
    fx: str = "1",
    dividend_yield: str = "0.04",
) -> Candidate:
    return Candidate(
        instrument_id=instrument_id,
        ticker=ticker,
        name=f"{ticker} ASA",
        sector=sector,
        country="Norway" if currency == "NOK" else "United States",
        currency=currency,
        price_native=Decimal(price),
        fx_rate=Decimal(fx),
        health_status=status,
        health_score=82 if status == HealthStatus.HEALTHY.value else 54,
        dividend_yield=Decimal(dividend_yield),
        price_date=TODAY,
    )


def balanced_input(budget: str = "1000") -> AllocationInput:
    holdings = (
        holding(1, "AAA", "Financials", "1500"),
        holding(2, "BBB", "Health Care", "1500"),
        holding(3, "CCC", "Consumer Staples", "1500"),
    )
    candidates = (
        candidate(1, "AAA", "Financials"),
        candidate(2, "BBB", "Health Care"),
        candidate(3, "CCC", "Consumer Staples"),
        candidate(4, "DDD", "Industrials", "80"),
        candidate(5, "EEE", "Technology", "240", currency="USD", fx="10.0"),
    )
    return AllocationInput(
        as_of=TODAY,
        budget_nok=Decimal(budget),
        cash_nok=Decimal("0"),
        holdings=holdings,
        candidates=candidates,
        constraints=AllocationConstraints(
            max_stock_weight=Decimal("0.35"),
            max_sector_weight=Decimal("0.50"),
            max_foreign_currency_weight=Decimal("0.55"),
            min_holdings=4,
        ),
        fee_schedule=FeeSchedule(
            entered_by_user=True,
            fixed_fee=Decimal("10"),
            minimum_fee=Decimal("10"),
        ),
    )


def test_plan_is_deterministic() -> None:
    a = build_monthly_plan(balanced_input())
    b = build_monthly_plan(balanced_input())
    assert a.recommended.as_dict() == b.recommended.as_dict()
    assert a.target_weights == b.target_weights


def test_budget_is_never_exceeded_including_fees() -> None:
    plan = build_monthly_plan(balanced_input("1000"))
    action = plan.recommended
    assert action.action != "HOLD_CASH"
    assert action.gross_nok + action.fees_nok <= plan.deployable_nok
    assert action.gross_nok == sum((item.gross_nok for item in action.allocations), Decimal("0"))
    assert action.fees_nok == sum((item.fee_nok for item in action.allocations), Decimal("0"))
    assert all(item.shares > 0 for item in action.allocations)


def test_whole_shares_only() -> None:
    plan = build_monthly_plan(balanced_input("1000"))
    for item in plan.recommended.allocations:
        assert isinstance(item.shares, int)
        assert item.shares > 0
        assert item.gross_nok == item.price_nok * item.shares


def test_red_flags_are_never_funded() -> None:
    inp = balanced_input()
    candidates = tuple(
        candidate(
            3,
            "CCC",
            "Consumer Staples",
            status=HealthStatus.RED_FLAG.value,
            dividend_yield="0.12",
        )
        if item.ticker == "CCC"
        else item
        for item in inp.candidates
    )
    inp = AllocationInput(
        as_of=inp.as_of,
        budget_nok=inp.budget_nok,
        cash_nok=inp.cash_nok,
        holdings=inp.holdings,
        candidates=candidates,
        constraints=inp.constraints,
        fee_schedule=inp.fee_schedule,
    )
    plan = build_monthly_plan(inp)
    assert all(item.ticker != "CCC" for item in plan.recommended.allocations)
    assert all(item.ticker != "CCC" for action in plan.alternatives for item in action.allocations)
    assert any(item.ticker == "CCC" for item in plan.excluded)


def test_hold_cash_when_no_share_fits() -> None:
    inp = balanced_input("50")
    plan = build_monthly_plan(inp)
    assert plan.recommended.action == "HOLD_CASH"
    assert not plan.recommended.allocations
    assert plan.recommended.gross_nok == Decimal("0")


def test_unconfirmed_fees_are_not_invented() -> None:
    inp = balanced_input("1000")
    inp = AllocationInput(
        as_of=inp.as_of,
        budget_nok=inp.budget_nok,
        cash_nok=inp.cash_nok,
        holdings=inp.holdings,
        candidates=inp.candidates,
        constraints=inp.constraints,
        fee_schedule=FeeSchedule(entered_by_user=False),
    )
    plan = build_monthly_plan(inp)
    assert plan.fee_schedule_configured is False
    assert plan.recommended.fees_nok == Decimal("0")


def test_excluded_candidates_carry_reasons() -> None:
    inp = balanced_input()
    no_price_date = Candidate(
        instrument_id=11,
        ticker="NOPRICE",
        name="No price",
        sector="Utilities",
        country="Norway",
        currency="NOK",
        price_native=Decimal("100"),
        fx_rate=Decimal("1"),
        health_status=HealthStatus.HEALTHY.value,
        health_score=80,
        dividend_yield=Decimal("0.04"),
        price_date=None,
    )
    inp2 = AllocationInput(
        as_of=inp.as_of,
        budget_nok=inp.budget_nok,
        cash_nok=inp.cash_nok,
        holdings=inp.holdings,
        candidates=(*inp.candidates, no_price_date),
        constraints=inp.constraints,
        fee_schedule=inp.fee_schedule,
    )
    plan2 = build_monthly_plan(inp2)
    assert any(item.ticker == "NOPRICE" for item in plan2.excluded)
    assert any("price date" in reason.lower() for item in plan2.excluded for reason in item.reasons)


@given(budget=st.integers(min_value=100, max_value=10_000))
@settings(max_examples=30, deadline=None)
def test_property_budget_and_caps(budget: int) -> None:
    inp = balanced_input(str(budget))
    plan = build_monthly_plan(inp)
    action = plan.recommended
    assert action.gross_nok + action.fees_nok <= plan.deployable_nok
    assert all(item.shares > 0 for item in action.allocations)
    if action.allocations:
        capital_base = (
            sum((item.market_value_nok for item in inp.holdings), Decimal("0"))
            + inp.cash_nok
            + inp.budget_nok
        )
        values: dict[int, Decimal] = {
            item.instrument_id: item.market_value_nok for item in inp.holdings
        }
        for allocation in action.allocations:
            values[allocation.instrument_id] = (
                values.get(allocation.instrument_id, Decimal("0")) + allocation.gross_nok
            )
        largest = max(values.values())
        assert largest / capital_base <= inp.constraints.max_stock_weight + Decimal("0.001")
        sector_values: dict[str, Decimal] = {}
        for holding_item in inp.holdings:
            sector_values[holding_item.sector or ""] = (
                sector_values.get(holding_item.sector or "", Decimal("0"))
                + holding_item.market_value_nok
            )
        for allocation in action.allocations:
            sector_values[allocation.sector or ""] = (
                sector_values.get(allocation.sector or "", Decimal("0")) + allocation.gross_nok
            )
        assert max(sector_values.values()) / capital_base <= (
            inp.constraints.max_sector_weight + Decimal("0.001")
        )
