"""Return calculations: XIRR (money-weighted) and chained time-weighted returns."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.domain.money import ZERO, dec, rate

DAYS_PER_YEAR = Decimal("365")


@dataclass(frozen=True)
class CashFlow:
    date: date
    amount: Decimal  # negative = contribution into the portfolio, positive = withdrawal/final value


@dataclass(frozen=True)
class ReturnPeriod:
    """A snapshot-to-snapshot interval.

    ``contribution_at_start`` is external money added at the beginning of the period. It is
    excluded from the period return so deposits do not masquerade as performance.
    """

    start_value: Decimal
    end_value: Decimal
    contribution_at_start: Decimal = ZERO


def _xnpv(cash_flows: Sequence[CashFlow], annual_rate: float) -> float:
    if annual_rate <= -1:
        return float("nan")
    first = cash_flows[0].date
    total = 0.0
    for flow in cash_flows:
        days = (flow.date - first).days
        total += float(flow.amount) / ((1.0 + annual_rate) ** (days / 365.0))
    return total


def _xnpv_derivative(cash_flows: Sequence[CashFlow], annual_rate: float) -> float:
    first = cash_flows[0].date
    total = 0.0
    for flow in cash_flows:
        days = (flow.date - first).days
        if days == 0:
            continue
        total -= (days / 365.0) * float(flow.amount) / ((1.0 + annual_rate) ** (days / 365.0 + 1.0))
    return total


def xirr(cash_flows: Sequence[CashFlow]) -> Decimal | None:
    """Annualised money-weighted return, or ``None`` when it cannot be determined.

    Uses Newton–Raphson with a bisection fallback. Flows must include at least one negative
    and one positive amount and be sorted by date. Returns a decimal fraction (0.081 = 8.1%).
    Multiple roots are theoretically possible; the bracketing fallback chooses the root in
    the economically plausible range closest to zero.
    """
    if len(cash_flows) < 2:
        return None
    ordered = sorted(cash_flows, key=lambda flow: flow.date)
    if not (any(f.amount < 0 for f in ordered) and any(f.amount > 0 for f in ordered)):
        return None
    if (ordered[-1].date - ordered[0].date).days <= 0:
        return None

    guess = 0.1
    for _ in range(80):
        value = _xnpv(ordered, guess)
        derivative = _xnpv_derivative(ordered, guess)
        if abs(derivative) < 1e-12:
            break
        updated = guess - value / derivative
        if not (-0.999999 < updated < 1_000):
            break
        if abs(updated - guess) < 1e-10:
            return rate(dec(updated))
        guess = updated
    if abs(_xnpv(ordered, guess)) < 1e-6:
        return rate(dec(guess))

    low, high = -0.9999, 10.0
    low_value = _xnpv(ordered, low)
    high_value = _xnpv(ordered, high)
    if not (low_value == low_value and high_value == high_value):  # NaN check
        return None
    if low_value * high_value > 0:
        # Try a wider positive range before giving up.
        high = 1_000.0
        high_value = _xnpv(ordered, high)
        if high_value != high_value or low_value * high_value > 0:
            return None
    for _ in range(200):
        mid = (low + high) / 2
        mid_value = _xnpv(ordered, mid)
        if abs(mid_value) < 1e-8:
            return rate(dec(mid))
        if low_value * mid_value <= 0:
            high = mid
        else:
            low = mid
            low_value = mid_value
    return rate(dec((low + high) / 2))


def time_weighted_return(periods: Sequence[ReturnPeriod]) -> Decimal | None:
    """Chain sub-period returns to remove the effect of external contributions.

    Returns ``None`` if there is no usable period. Periods with a zero starting base are
    skipped (their return is undefined); this is noted in the methodology.
    """
    if not periods:
        return None
    chained = Decimal("1")
    used = 0
    for period in periods:
        base = period.start_value + period.contribution_at_start
        if base <= 0:
            continue
        period_return = (period.end_value - base) / base
        if period_return < Decimal("-1"):
            period_return = Decimal("-1")
        chained *= Decimal("1") + period_return
        used += 1
    if used == 0:
        return None
    return rate(chained - Decimal("1"))


def simple_return(start: Decimal, end: Decimal) -> Decimal | None:
    if start <= 0:
        return None
    return rate((end - start) / start)
