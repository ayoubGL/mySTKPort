"""Deterministic, clearly labelled demo data.

Nothing in this module runs when demo mode is off. Prices, fundamentals and dividends are
fictional and generated for interface review; the account name and UI banner say so.
"""

from __future__ import annotations

import calendar
import hashlib
import math
import random
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.db import Base, utcnow
from app.demo_data import DEMO_INSTRUMENTS, JOURNAL_ENTRIES, PINNED_FACTS, DemoInstrument
from app.domain.enums import (
    AccountType,
    DataSource,
    DividendStatus,
    DividendType,
    ImportStatus,
    SnapshotKind,
    TransactionType,
)
from app.domain.health import HealthInput, assess_dividend_health
from app.domain.money import ZERO, money, quantity
from app.domain.positions import TransactionRecord, rebuild_positions
from app.models import (
    Account,
    Dividend,
    FundamentalsSnapshot,
    FxRate,
    Goal,
    HealthScore,
    ImportBatch,
    Instrument,
    JournalEntry,
    PinnedFact,
    PortfolioSnapshot,
    Position,
    Price,
    ProviderStatus,
    Setting,
    Suggestion,
    Transaction,
    WatchlistItem,
)
from app.services.fingerprint import transaction_fingerprint
from app.services.settings_service import SETTINGS_KEY
from app.settings_schema import (
    BenchmarkSettings,
    FeeSchedule,
    ProjectionSettings,
    ProviderSettings,
    TaxParameter,
    TaxSettings,
    UserSettings,
)

DEMO_FEE_NOTE = (
    "Sample demo schedule: 0 NOK so recommendations are easy to inspect. "
    "Replace it with your real Nordnet schedule."
)


@dataclass
class SeedResult:
    seeded: bool
    reason: str = ""
    instruments: int = 0
    transactions: int = 0
    dividends: int = 0
    snapshots: int = 0


def _d(value: object | None) -> Decimal | None:
    if value is None:
        return None
    return Decimal(str(value))


def _as_int(value: object | None) -> int | None:
    if value is None:
        return None
    try:
        return int(float(str(value)))
    except (TypeError, ValueError):
        return None


def _business_day(value: date) -> date:
    while value.weekday() >= 5:
        value += timedelta(days=1)
    return value


def _business_days(start: date, end: date) -> list[date]:
    days: list[date] = []
    cursor = start
    while cursor <= end:
        if cursor.weekday() < 5:
            days.append(cursor)
        cursor += timedelta(days=1)
    return days


def _first_business_day(year: int, month: int) -> date:
    return _business_day(date(year, month, 1))


def _month_add(value: date, months: int) -> date:
    index = value.year * 12 + value.month - 1 + months
    year, month_index = divmod(index, 12)
    month = month_index + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def _last_business_day_of_month(year: int, month: int) -> date:
    day = calendar.monthrange(year, month)[1]
    value = date(year, month, day)
    while value.weekday() >= 5:
        value -= timedelta(days=1)
    return value


def _ticker_seed(ticker: str) -> int:
    return int(hashlib.sha256(ticker.encode()).hexdigest()[:8], 16)


def _generate_prices(
    instruments: list[Instrument],
    start: date,
    end: date,
    now: datetime,
) -> tuple[list[Price], dict[int, list[tuple[date, Decimal]]]]:
    days = _business_days(start, end)
    rows: list[Price] = []
    series: dict[int, list[tuple[date, Decimal]]] = {}
    demo_by_ticker = {d.ticker: d for d in DEMO_INSTRUMENTS}
    for instrument in instruments:
        demo = demo_by_ticker[instrument.ticker]
        rng = random.Random(_ticker_seed(instrument.ticker))
        last = demo.last_price
        trend = demo.trend_18m
        start_price = last / (Decimal("1") + trend)
        phase = rng.random() * math.tau
        local: list[tuple[date, Decimal]] = []
        for index, day in enumerate(days):
            progress = index / max(1, len(days) - 1)
            trended = start_price + (last - start_price) * Decimal(str(round(progress, 8)))
            wiggle = (
                1
                + Decimal(str(round(math.sin(index / 21.0 + phase) * 0.018, 8)))
                + Decimal(str(round(math.sin(index / 6.7 + phase * 1.7) * 0.007, 8)))
                + Decimal(str(round(rng.uniform(-0.0035, 0.0035) * (1 - progress), 8)))
            )
            close = money(trended * wiggle)
            if index == len(days) - 1:
                close = last
            dividend_drag = min(
                Decimal("0.12"),
                demo.dividend_per_share
                * Decimal("4")
                / max(Decimal("1"), close)
                * Decimal(str(1 - progress)),
            )
            adj = money(close * (Decimal("1") - dividend_drag * Decimal("0.8")))
            row = Price(
                instrument_id=instrument.id,
                date=day,
                close=close,
                adj_close=adj,
                currency=instrument.currency,
                provider="demo",
                fetched_at=now,
            )
            rows.append(row)
            local.append((day, close))
        series[instrument.id] = local
    return rows, series


def _generate_fx(
    start: date, end: date, now: datetime
) -> tuple[list[FxRate], dict[tuple[date, str], Decimal]]:
    days = _business_days(start, end)
    rates: dict[str, tuple[Decimal, Decimal]] = {
        "USD": (Decimal("9.8562"), Decimal("10.45")),
        "CHF": (Decimal("12.31"), Decimal("11.95")),
        "EUR": (Decimal("11.43"), Decimal("11.68")),
        "GBP": (Decimal("13.01"), Decimal("13.25")),
    }
    rows: list[FxRate] = []
    lookup: dict[tuple[date, str], Decimal] = {}
    for index, day in enumerate(days):
        progress = index / max(1, len(days) - 1)
        for base, (last, start_rate) in rates.items():
            rng = random.Random(_ticker_seed(base) + index)
            wiggle = Decimal(str(round(math.sin(index / 33 + len(base)) * 0.009, 8)))
            value = start_rate + (last - start_rate) * Decimal(str(round(progress, 8)))
            value = money(
                value * (Decimal("1") + wiggle + Decimal(str(rng.uniform(-0.001, 0.001))))
            )
            if index == len(days) - 1:
                value = last
            rows.append(
                FxRate(
                    date=day,
                    base=base,
                    quote="NOK",
                    rate=value,
                    provider="demo",
                    fetched_at=now,
                )
            )
            lookup[(day, base)] = value
    return rows, lookup


def _latest_price(series: list[tuple[date, Decimal]], target: date) -> Decimal | None:
    best: Decimal | None = None
    for day, value in series:
        if day <= target:
            best = value
        else:
            break
    return best


def _latest_fx(
    rate_lookup: dict[tuple[date, str], Decimal], target: date, currency: str
) -> Decimal:
    if currency == "NOK":
        return Decimal("1")
    found: Decimal | None = None
    cursor = target
    for _ in range(10):
        found = rate_lookup.get((cursor, currency))
        if found is not None:
            return found
        cursor -= timedelta(days=1)
    return Decimal("1")


def seed_demo(
    db: Session,
    *,
    reset: bool = False,
    if_empty: bool = False,
) -> SeedResult:
    existing = db.scalar(select(Account.id).limit(1))
    if existing is not None and if_empty and not reset:
        return SeedResult(False, "Database already contains an account")
    if not reset:
        reset = True
    if reset:
        for table in reversed(Base.metadata.sorted_tables):
            if table.name == "alembic_version":
                continue
            db.execute(delete(table))
        db.commit()

    now = utcnow()
    today = date.today()
    first_month_index = today.year * 12 + today.month - 1 - 18
    start_year, month_zero = divmod(first_month_index, 12)
    start = _first_business_day(start_year, month_zero + 1)
    history_start_month = _month_add(date(start.year, start.month, 1), -3)
    history_start = date(history_start_month.year, history_start_month.month, 1)

    account = Account(
        name="Demo portfolio · ASK",
        type=AccountType.ASK.value,
        base_currency="NOK",
        is_demo=True,
    )
    db.add(account)
    db.flush()

    instrument_by_ticker: dict[str, Instrument] = {}
    demo_by_ticker = {d.ticker: d for d in DEMO_INSTRUMENTS}
    for demo in DEMO_INSTRUMENTS:
        instrument = Instrument(
            ticker=demo.ticker,
            exchange=demo.exchange,
            name=demo.name,
            isin=demo.isin,
            currency=demo.currency,
            sector=demo.sector,
            industry=demo.industry,
            country=demo.country,
            dividend_policy_flag=demo.policy.value,
            is_etf=demo.is_etf,
            active=True,
        )
        db.add(instrument)
        db.flush()
        instrument_by_ticker[demo.ticker] = instrument

    instruments = list(instrument_by_ticker.values())
    prices, price_series = _generate_prices(instruments, history_start, today, now)
    db.add_all(prices)
    fx_rows, fx_lookup = _generate_fx(history_start, today, now)
    db.add_all(fx_rows)
    db.flush()

    import_batch = ImportBatch(
        filename="demo-nordnet-transactions.csv",
        sha256=hashlib.sha256(b"dividend-compass-demo-v1").hexdigest(),
        format_detected="Console demo seed",
        row_count=0,
        status=ImportStatus.COMMITTED.value,
        mapping={"source": "demo", "note": "Fictional data, not a real broker export"},
        account_id=account.id,
        imported_at=now,
    )
    db.add(import_batch)
    db.flush()

    transactions: list[Transaction] = []

    def add_transaction(
        *,
        instrument: Instrument | None,
        type: TransactionType,
        trade_date: date,
        total: Decimal,
        currency: str = "NOK",
        quantity_value: Decimal | None = None,
        price: Decimal | None = None,
        fee: Decimal = ZERO,
        text: str,
        external_ref: str,
        tax_withheld: Decimal = ZERO,
    ) -> Transaction:
        trade_date = _business_day(trade_date)
        fx = _latest_fx(fx_lookup, trade_date, currency)
        txn = Transaction(
            account_id=account.id,
            instrument_id=instrument.id if instrument else None,
            type=type.value,
            trade_date=trade_date,
            quantity=quantity(quantity_value) if quantity_value is not None else None,
            price=money(price) if price is not None else None,
            currency=currency,
            fee=money(fee),
            fee_currency="NOK",
            fx_rate=fx,
            total=money(total),
            tax_withheld=money(tax_withheld),
            source=DataSource.DEMO.value,
            import_batch_id=import_batch.id,
            external_ref=external_ref,
            notes=text,
            fingerprint=transaction_fingerprint(
                account_id=account.id,
                type=type.value,
                trade_date=trade_date,
                instrument_key=instrument.isin if instrument else "CASH",
                quantity=quantity_value,
                total=total,
                currency=currency,
                external_ref=external_ref,
                tax_withheld=tax_withheld,
            ),
        )
        transactions.append(txn)
        return txn

    add_transaction(
        type=TransactionType.DEPOSIT,
        instrument=None,
        trade_date=start,
        total=Decimal("30000"),
        text="Demo opening contribution",
        external_ref="demo-deposit-initial",
    )
    for demo in DEMO_INSTRUMENTS:
        if demo.initial_shares <= 0:
            continue
        instrument = instrument_by_ticker[demo.ticker]
        price = _latest_price(price_series[instrument.id], start)
        if price is None:
            continue
        native_total = money(price * demo.initial_shares)
        add_transaction(
            instrument=instrument,
            type=TransactionType.BUY,
            trade_date=start,
            total=native_total,
            currency=demo.currency,
            quantity_value=demo.initial_shares,
            price=price,
            text=f"Initial demo purchase of {demo.name}",
            external_ref=f"demo-initial-buy-{demo.ticker}",
        )

    rotation = ["EQNR.OL", "DNB.OL", "TEL.OL", "MOWI.OL", "GSF.OL", "FRO.OL", "NESN.SW"]
    for month_offset in range(1, 19):
        absolute_month = first_month_index + month_offset
        year, month_index = divmod(absolute_month, 12)
        month_date = _first_business_day(year, month_index + 1)
        if month_date > today:
            break
        add_transaction(
            type=TransactionType.DEPOSIT,
            instrument=None,
            trade_date=month_date,
            total=Decimal("1000"),
            text="Demo monthly contribution",
            external_ref=f"demo-monthly-deposit-{month_date.isoformat()}",
        )
        ticker = rotation[(month_offset - 1) % len(rotation)]
        demo = demo_by_ticker[ticker]
        instrument = instrument_by_ticker[ticker]
        price = _latest_price(price_series[instrument.id], month_date)
        if price is None:
            continue
        fx = _latest_fx(fx_lookup, month_date, demo.currency)
        price_nok = price * fx
        shares = int(Decimal("1000") / price_nok) if price_nok > 0 else 0
        if shares <= 0:
            continue
        native_total = money(price * shares)
        add_transaction(
            instrument=instrument,
            type=TransactionType.BUY,
            trade_date=month_date,
            total=native_total,
            currency=demo.currency,
            quantity_value=Decimal(shares),
            price=price,
            text=f"Monthly demo purchase of {demo.name}",
            external_ref=f"demo-monthly-buy-{month_date.isoformat()}",
        )
        if month_offset == 9:
            gsf = instrument_by_ticker["GSF.OL"]
            gsf_price = _latest_price(price_series[gsf.id], month_date)
            gsf_demo = demo_by_ticker["GSF.OL"]
            if gsf_price is not None:
                held = ZERO
                for txn in transactions:
                    if txn.instrument_id != gsf.id:
                        continue
                    if txn.type == TransactionType.BUY.value:
                        held += txn.quantity or ZERO
                    elif txn.type == TransactionType.SELL.value:
                        held -= txn.quantity or ZERO
                sell_qty = min(Decimal("10"), held)
                if sell_qty > 0:
                    add_transaction(
                        instrument=gsf,
                        type=TransactionType.SELL,
                        trade_date=month_date + timedelta(days=2),
                        total=money(gsf_price * sell_qty),
                        currency=gsf_demo.currency,
                        quantity_value=sell_qty,
                        price=gsf_price,
                        text="Trimmed after cash-coverage warning",
                        external_ref=f"demo-sell-{month_date.isoformat()}",
                    )

    holding_tickers = [d.ticker for d in DEMO_INSTRUMENTS if d.initial_shares > 0]
    dividend_events: list[dict[str, Any]] = []
    for demo in DEMO_INSTRUMENTS:
        if demo.ticker not in holding_tickers:
            continue
        instrument = instrument_by_ticker[demo.ticker]
        for year in (today.year - 1, today.year):
            for month in demo.dividend_months:
                ex_date = _business_day(date(year, month, 12))
                pay_date = _business_day(ex_date + timedelta(days=20))
                if pay_date > today or ex_date < start:
                    continue
                records = [
                    TransactionRecord(
                        id=t.id,
                        account_id=t.account_id,
                        instrument_id=t.instrument_id,
                        type=t.type,
                        trade_date=t.trade_date,
                        quantity=t.quantity,
                        price=t.price,
                        currency=t.currency,
                        fee=t.fee,
                        fee_currency=t.fee_currency,
                        fx_rate=t.fx_rate,
                        total=t.total,
                        tax_withheld=t.tax_withheld,
                    )
                    for t in transactions
                    if t.trade_date <= ex_date
                ]
                rebuilt = rebuild_positions(records)
                pos = rebuilt.positions.get((account.id, instrument.id))
                if not pos or pos.quantity <= 0:
                    continue
                entitled_shares = pos.quantity
                gross = money(demo.dividend_per_share * entitled_shares)
                withholding = money(gross * Decimal("0.15")) if demo.currency == "CHF" else ZERO
                ref = f"demo-dividend-{demo.ticker}-{ex_date.isoformat()}"
                txn = add_transaction(
                    instrument=instrument,
                    type=TransactionType.DIVIDEND,
                    trade_date=pay_date,
                    total=gross,
                    currency=demo.currency,
                    quantity_value=entitled_shares,
                    price=demo.dividend_per_share,
                    text=f"{demo.name} dividend paid",
                    external_ref=ref,
                    tax_withheld=withholding,
                )
                dividend_events.append(
                    {
                        "demo": demo,
                        "instrument": instrument,
                        "ex_date": ex_date,
                        "pay_date": pay_date,
                        "shares": entitled_shares,
                        "gross": gross,
                        "withholding": withholding,
                        "ref": ref,
                        "txn": txn,
                    }
                )

    # Future declared/estimated entries make the calendar useful.
    for demo in DEMO_INSTRUMENTS:
        if demo.ticker not in holding_tickers:
            continue
        instrument = instrument_by_ticker[demo.ticker]
        records = [
            TransactionRecord(
                id=t.id,
                account_id=t.account_id,
                instrument_id=t.instrument_id,
                type=t.type,
                trade_date=t.trade_date,
                quantity=t.quantity,
                price=t.price,
                currency=t.currency,
                fx_rate=t.fx_rate,
                total=t.total,
                tax_withheld=t.tax_withheld,
            )
            for t in transactions
        ]
        rebuilt = rebuild_positions(records)
        pos = rebuilt.positions.get((account.id, instrument.id))
        current_shares = pos.quantity if pos else ZERO
        if current_shares <= 0:
            continue
        for offset in range(0, 15):
            target_month = today.month + offset
            target_year = today.year + (target_month - 1) // 12
            target_month = (target_month - 1) % 12 + 1
            if target_month not in demo.dividend_months:
                continue
            ex_date = _business_day(date(target_year, target_month, 12))
            pay_date = _business_day(ex_date + timedelta(days=20))
            if ex_date <= today:
                continue
            db.add(
                Dividend(
                    instrument_id=instrument.id,
                    ex_date=ex_date,
                    pay_date=pay_date,
                    amount=demo.dividend_per_share,
                    currency=demo.currency,
                    type=(
                        DividendType.VARIABLE.value
                        if demo.policy.value in ("VARIABLE", "SPECIAL", "MIXED")
                        else DividendType.REGULAR.value
                    ),
                    status=DividendStatus.EXPECTED.value,
                    provider="demo",
                )
            )

    db.add_all(transactions)
    db.flush()

    for event in dividend_events:
        event_demo: DemoInstrument = event["demo"]
        event_ref: str = event["ref"]
        txn = next(t for t in transactions if t.external_ref == event_ref)
        db.add(
            Dividend(
                instrument_id=event["instrument"].id,
                ex_date=event["ex_date"],
                pay_date=event["pay_date"],
                amount=event_demo.dividend_per_share,
                currency=event_demo.currency,
                type=(
                    DividendType.VARIABLE.value
                    if demo.policy.value in ("VARIABLE", "SPECIAL", "MIXED")
                    else DividendType.REGULAR.value
                ),
                status=DividendStatus.PAID.value,
                provider="demo",
                transaction_id=txn.id,
                import_batch_id=import_batch.id,
            )
        )

    all_records = [
        TransactionRecord(
            id=t.id,
            account_id=t.account_id,
            instrument_id=t.instrument_id,
            type=t.type,
            trade_date=t.trade_date,
            quantity=t.quantity,
            price=t.price,
            currency=t.currency,
            fee=t.fee,
            fee_currency=t.fee_currency,
            fx_rate=t.fx_rate,
            total=t.total,
            tax_withheld=t.tax_withheld,
        )
        for t in transactions
    ]
    rebuilt = rebuild_positions(all_records)
    latest_fx = {
        currency: _latest_fx(fx_lookup, today, currency)
        for currency in {currency for (_day, currency) in fx_lookup}
    }
    for (_, instrument_id), pos in rebuilt.positions.items():
        held_instrument = db.get(Instrument, instrument_id)
        if held_instrument is None:
            continue
        avg_native = money(
            pos.cost_basis_nok
            / pos.quantity
            / latest_fx.get(held_instrument.currency, Decimal("1"))
            if pos.quantity
            else ZERO
        )
        db.add(
            Position(
                account_id=account.id,
                instrument_id=instrument_id,
                quantity=pos.quantity,
                average_cost=avg_native,
                cost_basis=pos.cost_basis_nok,
                realized_pl=pos.realized_pl_nok,
            )
        )

    # Fundamentals and health.
    health_by_instrument: dict[int, tuple[int | None, str]] = {}
    for demo in DEMO_INSTRUMENTS:
        instrument = instrument_by_ticker[demo.ticker]
        payload = {
            "source": "demo",
            "fictional": True,
            "dividend_policy": demo.policy.value,
            **demo.fundamentals,
        }
        db.add(
            FundamentalsSnapshot(
                instrument_id=instrument.id,
                as_of=now,
                payload=payload,
                provider="demo",
                fetched_at=now,
            )
        )
        if demo.benchmark:
            continue
        factors = demo.fundamentals
        inp = HealthInput(
            instrument_id=instrument.id,
            ticker=demo.ticker,
            as_of=today,
            dividend_policy=demo.policy,
            sector=demo.sector,
            is_etf=demo.is_etf,
            payout_ratio_earnings=_d(factors.get("payout_ratio_earnings")),
            payout_ratio_fcf=_d(factors.get("payout_ratio_fcf")),
            dividend_growth_years=_as_int(factors.get("dividend_growth_years")),
            years_since_last_cut=_d(factors.get("years_since_last_cut")),
            cuts_last_10_years=_as_int(factors.get("cuts_last_10_years")),
            net_debt_ebitda=_d(factors.get("net_debt_ebitda")),
            interest_coverage=_d(factors.get("interest_coverage")),
            earnings_volatility=_d(factors.get("earnings_volatility")),
            cash_flow_volatility=_d(factors.get("cash_flow_volatility")),
            pe_ratio=_d(factors.get("pe_ratio")),
            sector_pe_median=_d(factors.get("sector_pe_median")),
            dividend_yield=_d(factors.get("dividend_yield")),
            dividend_yield_5y_average=_d(factors.get("dividend_yield_5y_average")),
            data_age_days=0,
        )
        assessment = assess_dividend_health(inp)
        health_by_instrument[instrument.id] = (assessment.score, assessment.status.value)
        db.add(
            HealthScore(
                instrument_id=instrument.id,
                as_of=now,
                score=assessment.score,
                status=assessment.status.value,
                confidence=assessment.confidence,
                components=[component.as_dict() for component in assessment.components],
                flags=list(assessment.flags),
                inputs={**payload, "policy_note": assessment.policy_note},
            )
        )

    for demo in DEMO_INSTRUMENTS:
        if not demo.watchlist:
            continue
        db.add(
            WatchlistItem(
                instrument_id=instrument_by_ticker[demo.ticker].id,
                note=demo.watch_note,
                target_sector=demo.sector,
            )
        )

    # Monthly snapshots + a current event snapshot.
    snapshot_count = 0
    for month_offset in range(0, 19):
        year = start_year
        month = month_zero + 1 + month_offset
        year += (month - 1) // 12
        month = (month - 1) % 12 + 1
        as_of_date = _last_business_day_of_month(year, month)
        if as_of_date < start or as_of_date > today:
            continue
        snap = _build_snapshot(
            db=db,
            account=account,
            as_of=datetime.combine(as_of_date, time(18, 0), tzinfo=UTC),
            transactions=all_records,
            price_series=price_series,
            fx_lookup=fx_lookup,
            instrument_by_id={i.id: i for i in instruments},
            health_by_instrument=health_by_instrument,
            kind=SnapshotKind.MONTHLY,
        )
        if snap:
            db.add(snap)
            snapshot_count += 1
    current_snap = _build_snapshot(
        db=db,
        account=account,
        as_of=now,
        transactions=all_records,
        price_series=price_series,
        fx_lookup=fx_lookup,
        instrument_by_id={i.id: i for i in instruments},
        health_by_instrument=health_by_instrument,
        kind=SnapshotKind.EVENT,
    )
    if current_snap:
        db.add(current_snap)
        snapshot_count += 1

    for entry in JOURNAL_ENTRIES:
        entry_date = _month_add(today, -(_as_int(entry["months_ago"]) or 0))
        db.add(
            JournalEntry(
                date=entry_date,
                title=str(entry["title"]),
                body=str(entry["body"]),
                tags=str(entry["tags"]),
            )
        )
    for fact in PINNED_FACTS:
        db.add(
            PinnedFact(key=str(fact["key"]), value=str(fact["value"]), source=str(fact["source"]))
        )

    db.add(
        Goal(
            name="Monthly dividend income",
            target_monthly_income=Decimal("1500"),
            target_year=2035,
            monthly_contribution=Decimal("1000"),
            active=True,
        )
    )

    _seed_historical_suggestions(
        db,
        account=account,
        today=today,
        instruments=instruments,
        price_series=price_series,
        fx_lookup=fx_lookup,
        health_by_instrument=health_by_instrument,
    )

    settings = UserSettings(
        active_account_id=account.id,
        onboarding_completed=True,
        monthly_budget=Decimal("1000"),
        benchmark=BenchmarkSettings(
            enabled=True,
            ticker="SCHD",
            name="Schwab U.S. Dividend Equity ETF",
        ),
        fee_schedule=FeeSchedule(
            entered_by_user=True,
            fixed_fee=ZERO,
            rate_bps=ZERO,
            minimum_fee=ZERO,
            notes=DEMO_FEE_NOTE,
        ),
        providers=ProviderSettings(market_data="fake", fx="fake", auto_refresh=False),
        projections=ProjectionSettings(),
        tax=TaxSettings(
            active_year=2026,
            parameters=[
                TaxParameter(
                    year=2025,
                    shielding_rate=Decimal("0.036"),
                    provisional=False,
                    notes="Final 2025 shielding rate (3.6%).",
                ),
                TaxParameter(
                    year=2026,
                    shielding_rate=Decimal("0.034"),
                    provisional=True,
                    notes=(
                        "Provisional 3.4% estimate; the official 2026 rate is published "
                        "in January 2027. Edit when confirmed."
                    ),
                ),
            ],
        ),
    )
    db.add(Setting(key=SETTINGS_KEY, value=settings.model_dump(mode="json")))
    db.add(
        ProviderStatus(
            provider="demo",
            last_attempt=now,
            last_success=now,
            calls=1,
        )
    )
    import_batch.row_count = len(transactions)
    import_batch.imported_count = len(transactions)
    import_batch.skipped_count = 0
    import_batch.failed_count = 0

    db.commit()
    return SeedResult(
        True,
        "Demo data seeded",
        instruments=len(instruments),
        transactions=len(transactions),
        dividends=len(dividend_events),
        snapshots=snapshot_count,
    )


def _seed_historical_suggestions(
    db: Session,
    *,
    account: Account,
    today: date,
    instruments: list[Instrument],
    price_series: dict[int, list[tuple[date, Decimal]]],
    fx_lookup: dict[tuple[date, str], Decimal],
    health_by_instrument: dict[int, tuple[int | None, str]],
) -> None:
    """Fictional, clearly labelled plan history so the outcome scorecard is reviewable."""

    by_ticker = {instrument.ticker: instrument for instrument in instruments}
    specs = [
        (18, "EQNR.OL", "YES", "Added the proposed lot."),
        (11, "DNB.OL", "NO", "Held cash instead; wanted a larger cash buffer."),
        (6, "AKRBP.OL", "YES", "Bought the proposed lot."),
        (3, "ORK.OL", "PARTIAL", "Bought a smaller lot than proposed."),
    ]
    for months_ago, ticker, followed, note in specs:
        instrument = by_ticker.get(ticker)
        if instrument is None:
            continue
        created_day = _month_add(today, -months_ago)
        price = _latest_price(price_series.get(instrument.id, []), created_day)
        if price is None or price <= 0:
            continue
        fx = _latest_fx(fx_lookup, created_day, instrument.currency)
        price_nok = money(price * fx)
        shares = int(Decimal("1000") / price_nok) if price_nok > 0 else 0
        if shares <= 0:
            continue
        gross = money(price_nok * shares)
        if gross <= 0:
            continue
        created_at = datetime.combine(created_day, time(18, 0), tzinfo=UTC)
        _score, status = health_by_instrument.get(instrument.id, (None, "INSUFFICIENT_DATA"))
        action = "ADD" if ticker in {"EQNR.OL", "DNB.OL", "AKRBP.OL"} else "OPEN"
        title = (
            f"Add to {instrument.name}"
            if action == "ADD"
            else f"Open a position in {instrument.name}"
        )
        allocation = {
            "instrument_id": instrument.id,
            "ticker": instrument.ticker,
            "name": instrument.name,
            "kind": "ETF" if instrument.is_etf else "STOCK",
            "shares": shares,
            "price_nok": str(price_nok),
            "gross_nok": str(gross),
            "fee_nok": "0",
            "total_nok": str(gross),
            "current_weight": "0",
            "target_weight": "0.04",
            "sector": instrument.sector,
            "country": instrument.country,
            "currency": instrument.currency,
            "health_status": status,
        }
        recommendation = {
            "action": action,
            "title": title,
            "summary": (
                f"Demo history: {shares} share(s) of {ticker} for {gross} NOK. "
                "A fictional suggestion used to review the outcome scorecard."
            ),
            "allocations": [allocation],
            "gross_nok": str(gross),
            "fees_nok": "0",
            "leftover_nok": str(money(Decimal("1000") - gross)),
            "fee_drag": "0",
            "score": "0.78",
            "objective_before": "0.6",
            "objective_after": "0.65",
            "score_breakdown": {
                "diversification": "Demo",
                "quality": f"Stored health {status}",
                "income": "Demo",
                "headroom": "Demo",
            },
            "before": {
                "current_yield": "0.034",
                "largest_weight": "0.19",
                "hhi": "0.16",
            },
            "after": {
                "current_yield": "0.035",
                "largest_weight": "0.18",
                "hhi": "0.15",
            },
            "rules_fired": [
                {
                    "code": "DEMO_HISTORY",
                    "kind": "info",
                    "message": "Fictional demo suggestion, generated for history review.",
                }
            ],
            "what_would_change": [
                "A health score below WATCH would exclude the name.",
                "A higher fee schedule could make holding cash preferable.",
            ],
            "primary_ticker": ticker,
        }
        plan = {
            "as_of": created_day.isoformat(),
            "budget_nok": "1000",
            "cash_nok": "0",
            "deployable_nok": "1000",
            "recommended": recommendation,
            "alternatives": [],
            "target_weights": {ticker: "0.04"},
            "target_cash_weight": "0.02",
            "excluded": [],
            "fee_schedule_configured": True,
            "notes": ["Fictional historical suggestion for the demo scorecard."],
            "candidate_count": 1,
            "objective_weights": {
                "diversification": "35%",
                "quality": "25%",
                "income": "25%",
                "headroom": "15%",
            },
        }
        db.add(
            Suggestion(
                created_at=created_at,
                account_id=account.id,
                budget=Decimal("1000"),
                cash_available=ZERO,
                plan=plan,
                inputs={"demo": True, "outcome_months": months_ago},
                rules_fired=recommendation["rules_fired"],
                alternatives=[],
                price_at_suggestion={
                    ticker: {
                        "price_native": str(price),
                        "currency": instrument.currency,
                        "fx_rate": str(fx),
                        "price_date": created_day.isoformat(),
                    }
                },
                followed=followed,
                followed_notes=note,
                followed_at=created_at + timedelta(days=1),
            )
        )


def _build_snapshot(
    *,
    db: Session,
    account: Account,
    as_of: datetime,
    transactions: list[TransactionRecord],
    price_series: dict[int, list[tuple[date, Decimal]]],
    fx_lookup: dict[tuple[date, str], Decimal],
    instrument_by_id: dict[int, Instrument],
    health_by_instrument: dict[int, tuple[int | None, str]] | None,
    kind: SnapshotKind,
) -> PortfolioSnapshot | None:
    target = as_of.date()
    eligible = [t for t in transactions if t.trade_date <= target]
    rebuilt = rebuild_positions(eligible)
    holdings_json: list[dict[str, Any]] = []
    total = ZERO
    cost = ZERO
    income_ttm = ZERO
    for (account_id, instrument_id), pos in rebuilt.positions.items():
        if account_id != account.id:
            continue
        instrument = instrument_by_id.get(instrument_id)
        if instrument is None:
            continue
        series = price_series.get(instrument_id, [])
        price = _latest_price(series, target)
        if price is None:
            price = pos.average_cost_nok
        fx = _latest_fx(fx_lookup, target, instrument.currency)
        value = money(pos.quantity * price * fx)
        total += value
        cost += pos.cost_basis_nok
        score, status = (health_by_instrument or {}).get(instrument.id, (None, "INSUFFICIENT_DATA"))
        holdings_json.append(
            {
                "instrument_id": instrument.id,
                "ticker": instrument.ticker,
                "name": instrument.name,
                "quantity": str(pos.quantity),
                "price": str(price),
                "currency": instrument.currency,
                "fx_rate": str(fx),
                "value_nok": str(value),
                "cost_basis_nok": str(pos.cost_basis_nok),
                "sector": instrument.sector,
                "country": instrument.country,
                "health_score": score,
                "health_status": status,
            }
        )
    cash = rebuilt.cash_by_account.get(account.id, ZERO)
    window_start = target - timedelta(days=365)
    for txn in eligible:
        if (
            txn.instrument_id is not None
            and txn.type == TransactionType.DIVIDEND.value
            and window_start <= txn.trade_date <= target
        ):
            fx = txn.fx_rate or Decimal("1")
            income_ttm += money((txn.total or ZERO) * fx)
    if not holdings_json and cash == 0:
        return None
    total_portfolio = money(total + cash)
    for holding in holdings_json:
        holding["weight"] = str(_safe_weight(Decimal(holding["value_nok"]), total_portfolio))
    largest = max(
        holdings_json,
        key=lambda item: Decimal(str(item.get("weight") or "0")),
        default=None,
    )
    counts = {"healthy": 0, "watch": 0, "red_flag": 0, "insufficient_data": 0}
    for holding in holdings_json:
        status = str(holding.get("health_status") or "").lower()
        if status == "healthy":
            counts["healthy"] += 1
        elif status == "watch":
            counts["watch"] += 1
        elif status == "red_flag":
            counts["red_flag"] += 1
        else:
            counts["insufficient_data"] += 1
    return PortfolioSnapshot(
        as_of=as_of,
        kind=kind.value,
        total_value=total_portfolio,
        cash=money(cash),
        cost_basis=money(cost),
        dividend_yield=income_ttm / total if total > 0 else None,
        income_ttm=money(income_ttm),
        holdings=holdings_json,
        metrics={
            "invested_nok": str(money(total)),
            "holdings_count": len(holdings_json),
            "contributions_nok": str(money(rebuilt.contributions_by_account.get(account.id, ZERO))),
            "realized_pl_nok": str(money(rebuilt.realized_pl_by_account.get(account.id, ZERO))),
            "income_ttm_nok": str(money(income_ttm)),
            "largest_ticker": largest.get("ticker") if largest else None,
            "largest_weight": largest.get("weight") if largest else None,
            "health_counts": counts,
            "demo": True,
        },
        accounts=[account.id],
    )


def _safe_weight(value: Decimal, total: Decimal) -> Decimal:
    if total == 0:
        return ZERO
    return value / total
