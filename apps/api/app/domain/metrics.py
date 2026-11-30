"""Deterministic portfolio mathematics.

Weights in this module are percentages of *invested* market value (cash excluded) unless
the attribute name explicitly mentions the total portfolio. This prevents cash balances
from masking concentration. The allocation engine uses its own, explicitly documented
capital base.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from app.domain.enums import HealthStatus
from app.domain.money import ZERO, money, percent, safe_div


@dataclass(frozen=True)
class HoldingValuation:
    instrument_id: int
    ticker: str
    name: str
    sector: str | None
    country: str | None
    currency: str
    quantity: Decimal
    price: Decimal
    fx_rate: Decimal
    average_cost: Decimal
    cost_basis_nok: Decimal
    realized_pl_nok: Decimal = ZERO
    dividend_per_share_ttm: Decimal = ZERO
    dividend_fx_rate: Decimal = Decimal("1")
    actual_income_ttm_nok: Decimal | None = None
    health_score: int | None = None
    health_status: str = HealthStatus.INSUFFICIENT_DATA
    is_etf: bool = False
    price_date: date | None = None
    previous_close: Decimal | None = None

    @property
    def market_value_nok(self) -> Decimal:
        return money(self.quantity * self.price * self.fx_rate)

    @property
    def unrealized_pl_nok(self) -> Decimal:
        return money(self.market_value_nok - self.cost_basis_nok)

    @property
    def unrealized_pct(self) -> Decimal:
        return percent(self.unrealized_pl_nok, self.cost_basis_nok)

    @property
    def projected_annual_income_nok(self) -> Decimal:
        return money(self.quantity * self.dividend_per_share_ttm * self.dividend_fx_rate)

    @property
    def income_ttm_nok(self) -> Decimal:
        if self.actual_income_ttm_nok is not None:
            return money(self.actual_income_ttm_nok)
        return self.projected_annual_income_nok

    @property
    def current_yield(self) -> Decimal:
        return percent(self.projected_annual_income_nok, self.market_value_nok)

    @property
    def day_change_nok(self) -> Decimal:
        if self.previous_close is None or self.quantity == 0:
            return ZERO
        return money((self.price - self.previous_close) * self.quantity * self.fx_rate)

    @property
    def average_cost_nok(self) -> Decimal:
        return safe_div(self.cost_basis_nok, self.quantity, ZERO)

    @property
    def yield_on_cost(self) -> Decimal:
        return percent(self.income_ttm_nok, self.cost_basis_nok)


@dataclass(frozen=True)
class AllocationSlice:
    label: str
    value_nok: Decimal
    weight: Decimal


@dataclass(frozen=True)
class PortfolioMetrics:
    holdings_value_nok: Decimal
    cash_nok: Decimal
    total_value_nok: Decimal
    cost_basis_nok: Decimal
    unrealized_pl_nok: Decimal
    unrealized_pct: Decimal
    realized_pl_nok: Decimal
    income_ttm_nok: Decimal
    current_yield: Decimal
    yield_on_cost: Decimal
    weights: dict[str, Decimal]
    sector_weights: dict[str, Decimal]
    country_weights: dict[str, Decimal]
    currency_weights: dict[str, Decimal]
    largest_weight: Decimal
    largest_ticker: str | None
    hhi: Decimal
    holdings_count: int
    foreign_currency_weight: Decimal
    cash_weight: Decimal
    health_counts: dict[str, int] = field(default_factory=dict)
    holdings: tuple[HoldingValuation, ...] = ()
    cash_slices: tuple[AllocationSlice, ...] = ()


def compute_portfolio_metrics(
    holdings: Sequence[HoldingValuation], cash_nok: Decimal
) -> PortfolioMetrics:
    active = tuple(h for h in holdings if h.quantity > 0)
    holdings_value = money(sum((h.market_value_nok for h in active), ZERO))
    cash = money(cash_nok)
    total = money(holdings_value + cash)
    cost_basis = money(sum((h.cost_basis_nok for h in active), ZERO))
    unrealized = money(sum((h.unrealized_pl_nok for h in active), ZERO))
    realized = money(sum((h.realized_pl_nok for h in active), ZERO))
    income = money(sum((h.income_ttm_nok for h in active), ZERO))

    weights: dict[str, Decimal] = {}
    sectors: dict[str, Decimal] = {}
    countries: dict[str, Decimal] = {}
    currencies: dict[str, Decimal] = {}
    for holding in active:
        base = holdings_value
        w = percent(holding.market_value_nok, base)
        weights[holding.ticker] = weights.get(holding.ticker, ZERO) + w
        sector = holding.sector or "Unclassified"
        country = holding.country or "Unknown"
        currency = holding.currency or "NOK"
        sectors[sector] = sectors.get(sector, ZERO) + w
        countries[country] = countries.get(country, ZERO) + w
        currencies[currency] = currencies.get(currency, ZERO) + w

    largest_ticker = max(weights, key=lambda key: weights[key]) if weights else None
    largest = weights[largest_ticker] if largest_ticker else ZERO
    hhi = sum((w * w for w in weights.values()), ZERO)
    foreign = sum((h.market_value_nok for h in active if h.currency != "NOK"), ZERO)
    foreign_weight = percent(foreign, holdings_value)

    health_counts: dict[str, int] = {status.value: 0 for status in HealthStatus}
    for holding in active:
        health_counts[holding.health_status] = health_counts.get(holding.health_status, 0) + 1

    cash_weight = percent(cash, total)
    cash_slices = (AllocationSlice("Cash", cash, percent(cash, total)),) if cash > 0 else ()

    return PortfolioMetrics(
        holdings_value_nok=holdings_value,
        cash_nok=cash,
        total_value_nok=total,
        cost_basis_nok=cost_basis,
        unrealized_pl_nok=unrealized,
        unrealized_pct=percent(unrealized, cost_basis),
        realized_pl_nok=realized,
        income_ttm_nok=income,
        current_yield=percent(income, holdings_value),
        yield_on_cost=percent(income, cost_basis),
        weights=weights,
        sector_weights=sectors,
        country_weights=countries,
        currency_weights=currencies,
        largest_weight=largest,
        largest_ticker=largest_ticker,
        hhi=hhi,
        holdings_count=len([h for h in active if not h.is_etf]),
        foreign_currency_weight=foreign_weight,
        cash_weight=cash_weight,
        health_counts=health_counts,
        holdings=active,
        cash_slices=cash_slices,
    )


def income_by_month(
    payments: Iterable[tuple[date, Decimal]], start: date, end: date
) -> list[dict[str, object]]:
    """Sum income by calendar month, filling months without payments with zero."""
    if start > end:
        return []
    buckets: dict[str, Decimal] = {}
    cursor_year, cursor_month = start.year, start.month
    while (cursor_year, cursor_month) <= (end.year, end.month):
        buckets[f"{cursor_year:04d}-{cursor_month:02d}"] = ZERO
        cursor_month += 1
        if cursor_month == 13:
            cursor_month = 1
            cursor_year += 1
    for paid_on, amount in payments:
        if start <= paid_on <= end:
            key = f"{paid_on.year:04d}-{paid_on.month:02d}"
            buckets[key] = buckets.get(key, ZERO) + amount
    return [{"month": key, "amount_nok": money(value)} for key, value in sorted(buckets.items())]


def dividend_growth_rate(
    full_year_totals: dict[int, Decimal], as_of_year: int, years: int = 5
) -> tuple[Decimal | None, int]:
    """Five-year CAGR from complete positive calendar-year dividend totals.

    Returns ``(rate or None, number_of_comparable_years)``. The current (incomplete) year is
    excluded. Rates are capped to ±50% to prevent a tiny base from creating absurd inputs.
    """
    completed = [year for year in sorted(full_year_totals) if year < as_of_year]
    completed = [y for y in completed if full_year_totals[y] > 0]
    usable = completed[-(years + 1) :]
    if len(usable) < 2:
        return None, len(usable)
    first, last = usable[0], usable[-1]
    period = last - first
    if period <= 0:
        return None, len(usable)
    ratio = full_year_totals[last] / full_year_totals[first]
    growth = Decimal(str(float(ratio) ** (1.0 / period) - 1.0))
    growth = max(Decimal("-0.5"), min(Decimal("0.5"), growth))
    return growth, len(usable)


def concentration_label(weight: Decimal) -> str:
    if weight >= Decimal("0.4"):
        return "High concentration"
    if weight >= Decimal("0.25"):
        return "Elevated weight"
    return "Balanced"


def total_return_estimate(
    contributions: Decimal, current_value: Decimal, income: Decimal, realized: Decimal
) -> Decimal:
    """Simple lifetime gain relative to net contributions (not annualised)."""
    if contributions <= 0:
        return ZERO
    return safe_div(current_value + income + realized - contributions, contributions)
