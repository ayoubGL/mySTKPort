"""Ephemeral what-if calculations. Never persists a scenario."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import WhatIfMetricsOut, WhatIfRequest, WhatIfResultOut
from app.domain.money import ZERO, money, percent
from app.models import Dividend, FundamentalsSnapshot, HealthScore, Instrument, Price
from app.services.portfolio_service import _latest_fx_for, load_portfolio_summary


class SandboxProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _latest_price(db: Session, instrument_id: int) -> Price | None:
    return db.scalar(
        select(Price)
        .where(Price.instrument_id == instrument_id, Price.date <= date.today())
        .order_by(Price.date.desc())
        .limit(1)
    )


def _candidate_metrics(db: Session, ticker: str) -> tuple[Instrument, Decimal, Decimal]:
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker.upper()))
    if instrument is None:
        raise SandboxProblem(f"Instrument {ticker} not found.", status_code=404)
    price_row = _latest_price(db, instrument.id)
    if price_row is None or price_row.close <= 0:
        raise SandboxProblem(f"No price is cached for {ticker}. Refresh market data first.")
    fx = _latest_fx_for(db, price_row.currency, date.today()) or Decimal("1")
    return instrument, price_row.close, fx


def _yield_for(db: Session, instrument: Instrument, price: Decimal) -> Decimal:
    dps_rows = db.scalars(
        select(Dividend).where(
            Dividend.instrument_id == instrument.id,
            Dividend.status == "PAID",
            Dividend.ex_date >= date.today().replace(year=date.today().year - 1),
        )
    ).all()
    if dps_rows and price > 0:
        per_share = sum((row.amount for row in dps_rows), ZERO)
        return per_share / price
    fundamentals = db.scalar(
        select(FundamentalsSnapshot)
        .where(FundamentalsSnapshot.instrument_id == instrument.id)
        .order_by(FundamentalsSnapshot.as_of.desc())
        .limit(1)
    )
    if fundamentals and price > 0:
        value = (fundamentals.payload or {}).get("dividend_yield")
        if value is not None:
            return Decimal(str(value))
    return ZERO


def _health_for(db: Session, instrument_id: int) -> tuple[int | None, str, Decimal | None]:
    row = db.scalar(
        select(HealthScore)
        .where(HealthScore.instrument_id == instrument_id)
        .order_by(HealthScore.as_of.desc())
        .limit(1)
    )
    if row is None:
        return None, "INSUFFICIENT_DATA", None
    return row.score, row.status, row.confidence


def _metrics(
    *,
    holdings: dict[str, dict[str, Any]],
    cash: Decimal,
) -> WhatIfMetricsOut:
    invested = sum((Decimal(str(item["value"])) for item in holdings.values()), ZERO)
    total = invested + cash
    sector_weights: dict[str, Decimal] = {}
    weights: dict[str, Decimal] = {}
    income = ZERO
    quality_points = ZERO
    quality_value = ZERO
    for ticker, item in holdings.items():
        value = Decimal(str(item["value"]))
        if value <= 0:
            continue
        weights[ticker] = percent(value, invested)
        sector = item.get("sector") or "Unclassified"
        sector_weights[sector] = sector_weights.get(sector, ZERO) + weights[ticker]
        income += value * Decimal(str(item.get("dividend_yield", "0")))
        health = item.get("health_score")
        if health is not None:
            quality_points += value * Decimal(int(health))
            quality_value += value
    hhi = sum((weight * weight for weight in weights.values()), ZERO)
    largest_ticker = max(weights, key=lambda key: weights[key]) if weights else None
    return WhatIfMetricsOut(
        total_value_nok=money(total),
        invested_nok=money(invested),
        cash_nok=money(cash),
        income_nok=money(income),
        current_yield=percent(income, invested),
        largest_ticker=largest_ticker,
        largest_weight=weights.get(largest_ticker or "", ZERO),
        hhi=hhi,
        sector_weights=sector_weights,
        weights=weights,
        health_score=(quality_points / quality_value) if quality_value > 0 else None,
    )


def run_what_if(db: Session, payload: WhatIfRequest) -> WhatIfResultOut:
    summary = load_portfolio_summary(db)
    holdings: dict[str, dict[str, Any]] = {}
    for holding in summary.holdings:
        holdings[holding.ticker] = {
            "value": str(holding.market_value_nok),
            "sector": holding.sector,
            "dividend_yield": str(holding.current_yield),
            "health_score": holding.health_score,
        }
    before = _metrics(
        holdings=holdings,
        cash=Decimal(str(summary.cash_nok)),
    )
    allocations: list[dict[str, str]] = []
    notes: list[str] = [
        "Scenario only. Nothing here is saved or sent to a broker.",
        "Additions are modelled as external capital; removals move proceeds into cash. "
        "Fees are not applied to this rough comparison.",
    ]
    after_holdings = {key: {**value} for key, value in holdings.items()}
    cash = Decimal(str(summary.cash_nok))
    for addition in payload.additions:
        instrument, price, fx = _candidate_metrics(db, addition.ticker)
        amount = money(addition.amount_nok)
        dividend_yield = _yield_for(db, instrument, price)
        health_score, _, _ = _health_for(db, instrument.id)
        current = after_holdings.get(instrument.ticker)
        if current is None:
            after_holdings[instrument.ticker] = {
                "value": str(amount),
                "sector": instrument.sector,
                "dividend_yield": str(dividend_yield),
                "health_score": health_score,
            }
        else:
            current["value"] = str(Decimal(str(current["value"])) + amount)
        allocations.append(
            {
                "ticker": instrument.ticker,
                "name": instrument.name,
                "type": "ADD",
                "amount_nok": str(amount),
                "price": str(price),
                "currency": instrument.currency,
                "fx_rate": str(fx),
            }
        )
    for removal in payload.removals:
        ticker = removal.ticker.upper()
        if ticker not in after_holdings:
            raise SandboxProblem(f"You don't hold {ticker}.", status_code=422)
        item = after_holdings[ticker]
        current_value = Decimal(str(item["value"]))
        amount = min(money(removal.amount_nok), current_value)
        item["value"] = str(current_value - amount)
        cash += amount
        allocations.append(
            {
                "ticker": ticker,
                "name": ticker,
                "type": "SELL",
                "amount_nok": str(amount),
                "price": "",
                "currency": "",
                "fx_rate": "1",
            }
        )
        if amount < removal.amount_nok:
            notes.append(f"Removal of {ticker} was capped at its current simulated value.")
    after = _metrics(holdings=after_holdings, cash=cash)
    deltas = {
        "total_value_nok": str(after.total_value_nok - before.total_value_nok),
        "invested_nok": str(after.invested_nok - before.invested_nok),
        "cash_nok": str(after.cash_nok - before.cash_nok),
        "income_nok": str(after.income_nok - before.income_nok),
        "current_yield": str(after.current_yield - before.current_yield),
        "largest_weight": str(after.largest_weight - before.largest_weight),
        "hhi": str(after.hhi - before.hhi),
        "health_score": str((after.health_score or ZERO) - (before.health_score or ZERO)),
    }
    return WhatIfResultOut(
        before=before,
        after=after,
        deltas=deltas,
        allocations=allocations,
        notes=notes,
        persisted=False,
    )
