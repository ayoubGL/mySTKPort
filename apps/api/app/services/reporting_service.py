"""Holding detail and dividend reporting views."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (
    DividendEntryOut,
    DividendsPageOut,
    FundamentalsOut,
    HealthComponentOut,
    HealthDetailOut,
    HealthHistoryPointOut,
    HoldingDetailOut,
    IncomeYearOut,
    PricePointOut,
    TransactionOut,
)
from app.db import utcnow
from app.domain.money import ZERO, money
from app.models import (
    Account,
    Dividend,
    FundamentalsSnapshot,
    HealthScore,
    Instrument,
    Price,
    Transaction,
)
from app.services.portfolio_service import _latest_fx_for, load_portfolio_summary

RANGE_DAYS = {"1m": 31, "3m": 92, "1y": 366, "2y": 731, "5y": 1827, "all": 10_000}


def _dedupe_dividends(rows: list[Dividend]) -> list[Dividend]:
    chosen: dict[tuple[int, date], Dividend] = {}
    for row in rows:
        key = (row.instrument_id, row.ex_date)
        current = chosen.get(key)
        if current is None:
            chosen[key] = row
            continue
        if (
            (current.transaction_id is None and row.transaction_id is not None)
            or (current.status != "PAID" and row.status == "PAID")
            or current.amount < row.amount
        ):
            chosen[key] = row
    return sorted(chosen.values(), key=lambda row: (row.ex_date, row.instrument_id))


def _dividend_entries(
    db: Session,
    *,
    rows: list[Dividend],
    instruments: dict[int, Instrument],
    quantities: dict[int, Decimal],
    from_date: date | None = None,
    to_date: date | None = None,
) -> list[DividendEntryOut]:
    entries: list[DividendEntryOut] = []
    transaction_ids = [row.transaction_id for row in rows if row.transaction_id]
    transactions = (
        {
            txn.id: txn
            for txn in db.scalars(
                select(Transaction).where(Transaction.id.in_(transaction_ids))
            ).all()
        }
        if transaction_ids
        else {}
    )
    for row in _dedupe_dividends(rows):
        if from_date and row.ex_date < from_date:
            continue
        if to_date and row.ex_date > to_date:
            continue
        instrument = instruments.get(row.instrument_id)
        if instrument is None:
            continue
        fx = _latest_fx_for(db, row.currency, date.today()) or Decimal("1")
        estimated = True
        if row.transaction_id and row.transaction_id in transactions:
            txn = transactions[row.transaction_id]
            txn_fx = txn.fx_rate or Decimal("1")
            cash = money((txn.total or ZERO) * txn_fx)
            estimated = False
        else:
            quantity = quantities.get(row.instrument_id, ZERO)
            cash = money(row.amount * quantity * fx)
        entries.append(
            DividendEntryOut(
                id=row.id,
                instrument_id=instrument.id,
                ticker=instrument.ticker,
                name=instrument.name,
                ex_date=row.ex_date,
                pay_date=row.pay_date,
                amount_per_share=row.amount,
                currency=row.currency,
                cash_nok=cash,
                status=row.status,
                type=row.type,
                provider=row.provider,
                estimated_cash=estimated,
            )
        )
    return entries


def build_dividends_page(db: Session) -> DividendsPageOut:
    summary = load_portfolio_summary(db)
    today = date.today()
    instruments: dict[int, Instrument] = {}
    for holding in summary.holdings:
        instrument = db.get(Instrument, holding.instrument_id)
        if instrument is not None:
            instruments[holding.instrument_id] = instrument
    quantities = {holding.instrument_id: holding.quantity for holding in summary.holdings}
    if instruments:
        rows = list(
            db.scalars(
                select(Dividend)
                .where(Dividend.instrument_id.in_(list(instruments)))
                .order_by(Dividend.ex_date)
            ).all()
        )
    else:
        rows = []
    entries = _dividend_entries(db, rows=rows, instruments=instruments, quantities=quantities)
    window_start = today - timedelta(days=365)
    recent = [entry for entry in entries if window_start <= entry.ex_date <= today]
    upcoming = [entry for entry in entries if today < entry.ex_date <= today + timedelta(days=365)]
    next_12m = money(sum((entry.cash_nok for entry in upcoming), ZERO))
    if next_12m == 0:
        next_12m = money(summary.projected_income_nok)

    account_ids = {account.id for account in summary.accounts}
    txn_query = select(Transaction).where(
        Transaction.type == "DIVIDEND",
        Transaction.trade_date >= date(today.year - 4, 1, 1),
        Transaction.trade_date <= today,
    )
    if account_ids:
        txn_query = txn_query.where(Transaction.account_id.in_(account_ids))
    dividend_txns = list(db.scalars(txn_query).all())
    annual: dict[int, Decimal] = defaultdict(lambda: ZERO)
    for txn in dividend_txns:
        annual[txn.trade_date.year] += money((txn.total or ZERO) * (txn.fx_rate or Decimal("1")))
    income_by_year = [
        IncomeYearOut(
            year=year,
            amount_nok=money(annual.get(year, ZERO)),
            complete=year < today.year,
        )
        for year in range(today.year - 4, today.year + 1)
    ]
    notes = [
        "Recorded dividends come from imported/manual transactions. Future payments are "
        "estimates based on current shares and the stored dividend calendar.",
        "Pay dates and amounts can change. This calendar is not a payment guarantee.",
    ]
    if not upcoming:
        notes.append(
            "No upcoming events are stored. Refresh provider data or declare expected "
            "dividends manually; the estimate falls back to current projected income."
        )
    return DividendsPageOut(
        as_of=utcnow(),
        demo_mode=summary.demo_mode,
        income_ttm_nok=summary.income_ttm_nok,
        projected_income_nok=summary.projected_income_nok,
        current_yield=summary.current_yield,
        yield_on_cost=summary.yield_on_cost,
        monthly_average_nok=money(summary.income_ttm_nok / Decimal("12")),
        next_12m_estimate_nok=money(next_12m),
        income_by_month=summary.income_by_month,
        income_by_year=income_by_year,
        upcoming=upcoming,
        recent=recent,
        tax=summary.tax,
        notes=notes,
    )


def dividend_calendar(db: Session, from_date: date, to_date: date) -> list[DividendEntryOut]:
    summary = load_portfolio_summary(db)
    ids = [holding.instrument_id for holding in summary.holdings]
    if not ids:
        return []
    instruments = {
        instrument.id: instrument
        for instrument in db.scalars(select(Instrument).where(Instrument.id.in_(ids))).all()
    }
    quantities = {holding.instrument_id: holding.quantity for holding in summary.holdings}
    rows = list(
        db.scalars(
            select(Dividend).where(Dividend.instrument_id.in_(ids)).order_by(Dividend.ex_date)
        ).all()
    )
    return _dividend_entries(
        db,
        rows=rows,
        instruments=instruments,
        quantities=quantities,
        from_date=from_date,
        to_date=to_date,
    )


def get_holding_detail(
    db: Session, ticker: str, *, range_label: str = "2y"
) -> HoldingDetailOut | None:
    summary = load_portfolio_summary(db)
    holding = next(
        (item for item in summary.holdings if item.ticker.upper() == ticker.upper()),
        None,
    )
    if holding is None:
        return None
    instrument = db.get(Instrument, holding.instrument_id)
    if instrument is None:
        return None
    days = RANGE_DAYS.get(range_label, RANGE_DAYS["2y"])
    cutoff = date.today()
    start = cutoff - timedelta(days=days)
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
    dividends = list(
        db.scalars(
            select(Dividend)
            .where(Dividend.instrument_id == instrument.id)
            .order_by(Dividend.ex_date.desc())
        ).all()
    )
    entries = _dividend_entries(
        db,
        rows=dividends,
        instruments={instrument.id: instrument},
        quantities={instrument.id: holding.quantity},
    )
    entries.sort(key=lambda entry: entry.ex_date, reverse=True)
    health_row = db.scalar(
        select(HealthScore)
        .where(HealthScore.instrument_id == instrument.id)
        .order_by(HealthScore.as_of.desc())
        .limit(1)
    )
    health: HealthDetailOut | None = None
    if health_row is not None:
        components = [
            HealthComponentOut.model_validate(component)
            for component in (health_row.components or [])
        ]
        health = HealthDetailOut(
            as_of=health_row.as_of,
            score=health_row.score,
            status=health_row.status,
            confidence=health_row.confidence,
            components=components,
            flags=list(health_row.flags or []),
            policy_note=str((health_row.inputs or {}).get("policy_note", "")),
        )
    history_rows = list(
        db.scalars(
            select(HealthScore)
            .where(HealthScore.instrument_id == instrument.id)
            .order_by(HealthScore.as_of.desc())
            .limit(24)
        ).all()
    )
    health_history = [
        HealthHistoryPointOut(as_of=row.as_of, score=row.score, status=row.status)
        for row in reversed(history_rows)
    ]
    fundamentals_row = db.scalar(
        select(FundamentalsSnapshot)
        .where(FundamentalsSnapshot.instrument_id == instrument.id)
        .order_by(FundamentalsSnapshot.as_of.desc())
        .limit(1)
    )
    fundamentals = (
        FundamentalsOut(
            as_of=fundamentals_row.as_of,
            provider=fundamentals_row.provider,
            payload=fundamentals_row.payload,
        )
        if fundamentals_row is not None
        else None
    )
    account_ids = {account.id for account in summary.accounts}
    txn_query = select(Transaction).where(Transaction.instrument_id == instrument.id)
    if account_ids:
        txn_query = txn_query.where(Transaction.account_id.in_(account_ids))
    account_map = {account.id: account for account in db.scalars(select(Account)).all()}
    transactions: list[TransactionOut] = []
    for txn in db.scalars(txn_query.order_by(Transaction.trade_date.desc()).limit(50)).all():
        account = account_map.get(txn.account_id)
        transactions.append(
            TransactionOut(
                id=txn.id,
                account_id=txn.account_id,
                account_name=account.name if account else "",
                instrument_id=instrument.id,
                ticker=instrument.ticker,
                instrument_name=instrument.name,
                type=txn.type,
                trade_date=txn.trade_date,
                quantity=txn.quantity,
                price=txn.price,
                currency=txn.currency,
                fee=txn.fee,
                fx_rate=txn.fx_rate,
                total=txn.total,
                tax_withheld=txn.tax_withheld,
                source=txn.source,
                notes=txn.notes,
                import_batch_id=txn.import_batch_id,
                created_at=txn.created_at,
            )
        )
    return HoldingDetailOut(
        as_of=utcnow(),
        holding=holding,
        price_history=[
            PricePointOut(
                date=row.date,
                close=row.close,
                adj_close=row.adj_close,
                currency=row.currency,
            )
            for row in prices
        ],
        dividends=entries,
        health=health,
        health_history=health_history,
        fundamentals=fundamentals,
        transactions=transactions,
        range_label=range_label,
        tax=summary.tax,
    )
