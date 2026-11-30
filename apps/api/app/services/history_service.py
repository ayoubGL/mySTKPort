"""History snapshots, time-travel summaries, and suggestion outcome scorecards.

Outcomes are deliberately labelled hypothetical, price-plus-recorded-dividend, pre-tax
computations. They are not forecasts and do not pretend a past recommendation was certain.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any

from dateutil.relativedelta import relativedelta
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (
    HealthCountsOut,
    HistoryOutcomePeriodOut,
    HistoryOverviewOut,
    HistoryScorecardOut,
    HistorySnapshotOut,
    HistorySnapshotsOut,
    HistorySummaryOut,
    ImportBatchOut,
    JournalEntryOut,
    PinnedFactOut,
    PortfolioSummaryOut,
)
from app.domain.money import ZERO, money, percent
from app.models import (
    Dividend,
    FxRate,
    Instrument,
    PortfolioSnapshot,
    Price,
    Suggestion,
)
from app.services.import_service import list_batches
from app.services.journal_service import list_entries, list_facts
from app.services.portfolio_service import load_portfolio_summary
from app.services.settings_service import get_user_settings

PERIODS = (3, 6, 12)


def _add_months(day: date, months: int) -> date:
    return day + relativedelta(months=months)


def _snapshot_tickers(snapshot: PortfolioSnapshot) -> set[str]:
    return {
        str(item.get("ticker"))
        for item in (snapshot.holdings or [])
        if isinstance(item, dict) and item.get("ticker")
    }


def _health_counts(snapshot: PortfolioSnapshot) -> HealthCountsOut:
    raw = (snapshot.metrics or {}).get("health_counts") or {}
    if not isinstance(raw, dict):
        raw = {}
    return HealthCountsOut(
        healthy=int(raw.get("healthy", 0) or 0),
        watch=int(raw.get("watch", 0) or 0),
        red_flag=int(raw.get("red_flag", 0) or 0),
        insufficient_data=int(raw.get("insufficient_data", 0) or 0),
    )


def _derive_change(
    snapshot: PortfolioSnapshot,
    previous: PortfolioSnapshot | None,
) -> tuple[Decimal | None, Decimal | None, list[str], list[str]]:
    if previous is None:
        return None, None, [], []
    change = money(snapshot.total_value - previous.total_value)
    change_pct = percent(change, previous.total_value) if previous.total_value != ZERO else None
    current_tickers = _snapshot_tickers(snapshot)
    previous_tickers = _snapshot_tickers(previous)
    return (
        change,
        change_pct,
        sorted(current_tickers - previous_tickers),
        sorted(previous_tickers - current_tickers),
    )


def _snapshot_out(
    snapshot: PortfolioSnapshot,
    previous: PortfolioSnapshot | None,
) -> HistorySnapshotOut:
    metrics = snapshot.metrics or {}
    change, change_pct, added, removed = _derive_change(snapshot, previous)
    holdings_count = int(metrics.get("holdings_count", len(snapshot.holdings or [])) or 0)
    largest_weight = metrics.get("largest_weight")
    return HistorySnapshotOut(
        id=snapshot.id,
        as_of=snapshot.as_of,
        kind=snapshot.kind,
        total_value_nok=snapshot.total_value,
        cash_nok=snapshot.cash,
        cost_basis_nok=snapshot.cost_basis,
        income_ttm_nok=snapshot.income_ttm,
        dividend_yield=snapshot.dividend_yield,
        holdings_count=holdings_count,
        largest_ticker=metrics.get("largest_ticker"),
        largest_weight=Decimal(str(largest_weight)) if largest_weight is not None else None,
        health_counts=_health_counts(snapshot),
        change_nok=change,
        change_pct=change_pct,
        new_tickers=added,
        removed_tickers=removed,
    )


def list_snapshots(
    db: Session, *, limit: int = 100, kind: str | None = None
) -> HistorySnapshotsOut:
    query = select(PortfolioSnapshot).order_by(PortfolioSnapshot.as_of.asc())
    if kind:
        query = query.where(PortfolioSnapshot.kind == kind)
    rows = list(db.scalars(query).all())
    total = len(rows)
    # Include one extra predecessor so the first displayed snapshot still has a delta.
    window = rows[-(limit + 1) :] if limit else rows
    output: list[HistorySnapshotOut] = []
    for index, snapshot in enumerate(window):
        previous = window[index - 1] if index > 0 else None
        output.append(_snapshot_out(snapshot, previous))
    items = output[-limit:] if limit else output
    return HistorySnapshotsOut(items=items, total=total)


def nearest_snapshot(db: Session, requested: date) -> PortfolioSnapshot | None:
    cutoff = datetime.combine(requested, time(23, 59, 59), tzinfo=UTC)
    return db.scalar(
        select(PortfolioSnapshot)
        .where(PortfolioSnapshot.as_of <= cutoff)
        .order_by(PortfolioSnapshot.as_of.desc())
        .limit(1)
    )


def history_summary(db: Session, requested: date) -> HistorySummaryOut:
    cutoff = datetime.combine(requested, time(23, 59, 59), tzinfo=UTC)
    summary = load_portfolio_summary(db, as_of=cutoff)
    snapshot = nearest_snapshot(db, requested)
    nearest = None
    if snapshot is not None:
        previous = db.scalar(
            select(PortfolioSnapshot)
            .where(
                PortfolioSnapshot.as_of < snapshot.as_of,
                PortfolioSnapshot.kind == snapshot.kind,
            )
            .order_by(PortfolioSnapshot.as_of.desc())
            .limit(1)
        )
        nearest = _snapshot_out(snapshot, previous)
    return HistorySummaryOut(
        requested_date=requested,
        summary=summary,
        nearest_snapshot=nearest,
    )


# ---------------------------------------------------------------------------
# Outcome scorecard
# ---------------------------------------------------------------------------


def _latest_price(db: Session, instrument_id: int, as_of: date) -> Price | None:
    return db.scalar(
        select(Price)
        .where(Price.instrument_id == instrument_id, Price.date <= as_of)
        .order_by(Price.date.desc(), Price.id.desc())
        .limit(1)
    )


def _fx_rate(db: Session, currency: str, as_of: date) -> Decimal:
    if currency == "NOK":
        return Decimal("1")
    row = db.scalar(
        select(FxRate)
        .where(
            FxRate.base == currency,
            FxRate.quote == "NOK",
            FxRate.date <= as_of,
        )
        .order_by(FxRate.date.desc(), FxRate.id.desc())
        .limit(1)
    )
    return row.rate if row is not None else Decimal("1")


def _price_nok(db: Session, instrument_id: int, as_of: date) -> tuple[Decimal, date] | None:
    price = _latest_price(db, instrument_id, as_of)
    if price is None:
        return None
    return price.close * _fx_rate(db, price.currency, price.date), price.date


def _recorded_dividends_nok(
    db: Session,
    instrument_id: int,
    shares: Decimal,
    start: date,
    end: date,
) -> Decimal:
    rows = list(
        db.scalars(
            select(Dividend)
            .where(
                Dividend.instrument_id == instrument_id,
                Dividend.ex_date > start,
                Dividend.ex_date <= end,
            )
            .order_by(Dividend.ex_date)
        ).all()
    )
    total = ZERO
    for row in rows:
        total += row.amount * shares * _fx_rate(db, row.currency, row.ex_date)
    return total


def _benchmark_return(
    db: Session, ticker: str | None, start: date, end: date
) -> tuple[Decimal | None, date | None, str | None]:
    if not ticker:
        return None, None, None
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
    if instrument is None:
        return None, None, ticker
    start_price = _price_nok(db, instrument.id, start)
    end_price = _price_nok(db, instrument.id, end)
    if start_price is None or end_price is None or start_price[0] <= 0:
        return None, end_price[1] if end_price else None, ticker
    dividends = _recorded_dividends_nok(db, instrument.id, Decimal("1"), start, end)
    total_return = (end_price[0] + dividends) / start_price[0] - Decimal("1")
    return total_return, end_price[1], ticker


def _allocation_period(
    db: Session,
    row: Suggestion,
    allocation: dict[str, Any],
    start: date,
    end: date,
) -> tuple[Decimal | None, Decimal | None, Decimal, date | None, int | None, str | None]:
    ticker = str(allocation.get("ticker") or "")
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
    if instrument is None:
        return None, None, ZERO, None, None, f"No local instrument data for {ticker}."
    try:
        shares = Decimal(str(allocation.get("shares") or "0"))
        invested = Decimal(str(allocation.get("total_nok") or allocation.get("gross_nok") or "0"))
    except Exception:
        return None, None, ZERO, None, None, f"Invalid allocation values for {ticker}."
    if shares <= 0 or invested <= 0:
        return None, None, ZERO, None, None, f"Allocation for {ticker} has no invested capital."
    horizon = _price_nok(db, instrument.id, end)
    if horizon is None:
        return None, None, ZERO, None, None, f"No price available for {ticker} by the target date."
    dividends = _recorded_dividends_nok(db, instrument.id, shares, start, end)
    value = shares * horizon[0]
    gap = (end - horizon[1]).days
    return value, invested, dividends, horizon[1], gap, None


def _period_outcome(
    db: Session,
    row: Suggestion,
    months: int,
    benchmark_ticker: str | None,
    benchmark_enabled: bool,
) -> HistoryOutcomePeriodOut:
    start = row.created_at.date()
    target = _add_months(start, months)
    if target > date.today():
        return HistoryOutcomePeriodOut(
            months=months,
            target_date=target,
            status="PENDING",
            note="The outcome window has not elapsed yet.",
        )
    plan = row.plan or {}
    recommendation = plan.get("recommended") or {}
    allocations = recommendation.get("allocations") or []
    if not allocations:
        return HistoryOutcomePeriodOut(
            months=months,
            target_date=target,
            status="INSUFFICIENT_DATA",
            note="This stored suggestion has no allocations to evaluate.",
        )

    total_value = ZERO
    total_invested = ZERO
    total_dividends = ZERO
    latest_price_date: date | None = None
    max_gap = 0
    problems: list[str] = []
    for allocation in allocations:
        if not isinstance(allocation, dict):
            continue
        value, invested, dividends, price_date, gap, problem = _allocation_period(
            db, row, allocation, start, target
        )
        if problem:
            problems.append(problem)
            continue
        if value is None or invested is None:
            continue
        total_value += value
        total_invested += invested
        total_dividends += dividends
        if price_date is not None:
            latest_price_date = max(latest_price_date or price_date, price_date)
            max_gap = max(max_gap, gap or 0)
    if total_invested <= 0 or problems:
        return HistoryOutcomePeriodOut(
            months=months,
            target_date=target,
            status="INSUFFICIENT_DATA",
            prices_as_of=latest_price_date,
            data_gap_days=max_gap or None,
            note=" ".join(problems) or "No usable price data for this allocation.",
        )

    total = total_value + total_dividends
    basket_return = percent(total - total_invested, total_invested)
    benchmark_return = None
    benchmark_label = benchmark_ticker if benchmark_enabled else None
    if benchmark_enabled:
        benchmark_return, _, benchmark_label = _benchmark_return(
            db, benchmark_ticker, start, target
        )
    excess = basket_return - benchmark_return if benchmark_return is not None else None
    note = (
        "Hypothetical: the plan was bought at its recorded prices and held; "
        "price change plus gross recorded dividends, no reinvestment, before tax. "
        "Past outcomes are not forecasts."
    )
    if max_gap > 7:
        note += " The last price used is more than a week before the target date."
    if not benchmark_enabled or benchmark_return is None:
        note += " No usable benchmark comparison is configured."
    return HistoryOutcomePeriodOut(
        months=months,
        target_date=target,
        status="AVAILABLE",
        invested_nok=money(total_invested),
        basket_value_nok=money(total_value),
        dividends_nok=money(total_dividends),
        basket_return_pct=basket_return,
        benchmark_ticker=benchmark_label,
        benchmark_return_pct=benchmark_return,
        excess_return_pct=excess,
        prices_as_of=latest_price_date,
        data_gap_days=max_gap or None,
        note=note,
    )


def _scorecard_out(
    db: Session, row: Suggestion, benchmark_ticker: str | None, benchmark_enabled: bool
) -> HistoryScorecardOut:
    plan = row.plan or {}
    recommendation = plan.get("recommended") or {}
    periods = [
        _period_outcome(db, row, months, benchmark_ticker, benchmark_enabled) for months in PERIODS
    ]
    return HistoryScorecardOut(
        suggestion_id=row.id,
        created_at=row.created_at,
        title=str(recommendation.get("title") or "Monthly plan"),
        action=str(recommendation.get("action") or "UNKNOWN"),
        primary_ticker=recommendation.get("primary_ticker"),
        followed=row.followed,
        followed_at=row.followed_at,
        budget_nok=row.budget,
        periods=periods,
        note=(
            "Scorecard measures the hypothetical plan, not your actual trades. "
            "It compares with cash (0%) and, when configured, your benchmark."
        ),
    )


def build_scorecard(db: Session, limit: int = 20) -> list[HistoryScorecardOut]:
    settings = get_user_settings(db)
    benchmark_ticker = settings.benchmark.ticker if settings.benchmark.enabled else None
    rows = list(
        db.scalars(select(Suggestion).order_by(Suggestion.created_at.desc()).limit(limit)).all()
    )
    output: list[HistoryScorecardOut] = []
    now = datetime.now(UTC)
    for row in rows:
        try:
            output.append(_scorecard_out(db, row, benchmark_ticker, settings.benchmark.enabled))
            row.outcome = {
                "checked_at": now.isoformat(),
                "periods": [period.model_dump(mode="json") for period in output[-1].periods],
            }
            row.outcome_checked_at = now
        except Exception as exc:
            output.append(
                HistoryScorecardOut(
                    suggestion_id=row.id,
                    created_at=row.created_at,
                    title="Unavailable",
                    action="UNKNOWN",
                    primary_ticker=None,
                    followed=row.followed,
                    followed_at=row.followed_at,
                    budget_nok=row.budget,
                    periods=[],
                    note=f"This suggestion could not be evaluated: {type(exc).__name__}.",
                )
            )
    db.commit()
    return output


def build_history_overview(db: Session, *, snapshot_limit: int = 120) -> HistoryOverviewOut:
    snapshots = list_snapshots(db, limit=snapshot_limit).items
    scorecard = build_scorecard(db)
    notes = [
        "Snapshots are event-driven and monthly; a missing month is not interpolation.",
        "Scorecard outcomes are hypothetical price-plus-dividend outcomes, not forecasts.",
        "Import history lists committed batches only; previews are separate.",
    ]
    imports = list_batches(db)[:30]
    journal = list_entries(db, limit=80)
    facts = list_facts(db)
    return HistoryOverviewOut(
        generated_at=datetime.now(UTC),
        snapshots=snapshots,
        scorecard=scorecard,
        imports=imports,
        journal=journal,
        pinned_facts=facts,
        notes=notes,
    )


__all__ = [
    "build_history_overview",
    "build_scorecard",
    "history_summary",
    "list_snapshots",
    "nearest_snapshot",
]

# Type re-exports used by route annotations.
HistoryImports = list[ImportBatchOut]
HistoryJournal = list[JournalEntryOut]
HistoryFacts = list[PinnedFactOut]
PortfolioSummary = PortfolioSummaryOut
_ = (datetime, timedelta)
