"""Assemble portfolio views from transactions, cached market data and domain calculations."""

from __future__ import annotations

import itertools
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, DivisionByZero
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (
    AccountOut,
    AlertOut,
    BenchmarkComparisonOut,
    DataQualityOut,
    HealthCountsOut,
    HoldingOut,
    IncomeMonthOut,
    PortfolioSummaryOut,
    ProviderStatusOut,
    TaxSummaryOut,
    TimelinePointOut,
)
from app.config import get_settings
from app.db import utcnow
from app.domain.enums import AccountType, HealthStatus, TransactionType
from app.domain.metrics import (
    HoldingValuation,
    compute_portfolio_metrics,
    income_by_month,
)
from app.domain.money import ZERO, money, percent
from app.domain.positions import TransactionRecord, rebuild_positions
from app.domain.returns import CashFlow, ReturnPeriod, time_weighted_return, xirr
from app.domain.tax import TaxParameters, estimate_tax
from app.models import (
    Account,
    Dividend,
    FxRate,
    HealthScore,
    Instrument,
    PortfolioSnapshot,
    Position,
    Price,
    ProviderStatus,
    Transaction,
)
from app.services.settings_service import get_active_account, get_user_settings

STALE_AFTER_DAYS = 7
FRAUDULENT_PRICE_NOTE = "Price unavailable; position is excluded from market value."


def _first_of_month(value: date) -> date:
    return date(value.year, value.month, 1)


def _add_months(value: date, months: int) -> date:
    index = value.year * 12 + value.month - 1 + months
    year, month_zero = divmod(index, 12)
    return date(year, month_zero + 1, 1)


def _as_transaction_record(txn: Transaction) -> TransactionRecord:
    return TransactionRecord(
        id=txn.id,
        account_id=txn.account_id,
        instrument_id=txn.instrument_id,
        type=txn.type,
        trade_date=txn.trade_date,
        quantity=txn.quantity,
        price=txn.price,
        currency=txn.currency,
        fee=txn.fee,
        fee_currency=txn.fee_currency,
        fx_rate=txn.fx_rate,
        total=txn.total,
        tax_withheld=txn.tax_withheld,
    )


def rebuild_and_store_positions(db: Session) -> tuple[int, list[str]]:
    """Rebuild materialized positions for every account from transaction history."""
    transactions = db.scalars(
        select(Transaction).order_by(Transaction.trade_date, Transaction.id)
    ).all()
    records = [_as_transaction_record(t) for t in transactions]
    result = rebuild_positions(records)
    db.query(Position).delete()
    now = utcnow()
    accounts = {a.id: a for a in db.scalars(select(Account)).all()}
    instruments = {i.id: i for i in db.scalars(select(Instrument)).all()}
    for (account_id, instrument_id), pos in result.positions.items():
        account = accounts.get(account_id)
        instrument = instruments.get(instrument_id)
        if account is None or instrument is None:
            continue
        fx = _latest_fx_for(db, instrument.currency, now.date())
        average_cost = (
            money(pos.cost_basis_nok / pos.quantity / (fx or Decimal("1")))
            if pos.quantity
            else ZERO
        )
        db.add(
            Position(
                account_id=account_id,
                instrument_id=instrument_id,
                quantity=pos.quantity,
                average_cost=average_cost,
                cost_basis=pos.cost_basis_nok,
                realized_pl=pos.realized_pl_nok,
                updated_at=now,
            )
        )
    db.commit()
    return len(result.positions), result.warnings


def _latest_fx_for(db: Session, currency: str, cutoff: date) -> Decimal | None:
    if currency == "NOK":
        return Decimal("1")
    row = db.scalar(
        select(FxRate)
        .where(
            FxRate.base == currency,
            FxRate.quote == "NOK",
            FxRate.date <= cutoff,
        )
        .order_by(FxRate.date.desc())
        .limit(1)
    )
    return row.rate if row else None


def _latest_prices(db: Session, instrument_ids: list[int], cutoff: date) -> dict[int, list[Price]]:
    output: dict[int, list[Price]] = {}
    for instrument_id in instrument_ids:
        rows = db.scalars(
            select(Price)
            .where(Price.instrument_id == instrument_id, Price.date <= cutoff)
            .order_by(Price.date.desc())
            .limit(2)
        ).all()
        output[instrument_id] = list(rows)
    return output


def _latest_health(
    db: Session, instrument_ids: list[int], cutoff: datetime
) -> dict[int, HealthScore]:
    if not instrument_ids:
        return {}
    rows = db.scalars(
        select(HealthScore)
        .where(
            HealthScore.instrument_id.in_(instrument_ids),
            HealthScore.as_of <= cutoff,
        )
        .order_by(HealthScore.as_of.desc())
    ).all()
    output: dict[int, HealthScore] = {}
    for row in rows:
        output.setdefault(row.instrument_id, row)
    return output


def _ttm_dividend_data(
    db: Session,
    instrument_ids: list[int],
    cutoff: date,
    account_ids: set[int],
) -> tuple[dict[int, Decimal], dict[int, Decimal], Decimal]:
    """Return (per-share TTM by instrument, actual gross NOK by instrument, withholding NOK)."""
    start = cutoff - timedelta(days=365)
    per_share: dict[int, Decimal] = defaultdict(lambda: ZERO)
    actual: dict[int, Decimal] = defaultdict(lambda: ZERO)
    withholding = ZERO
    if instrument_ids:
        rows = db.scalars(
            select(Dividend).where(
                Dividend.instrument_id.in_(instrument_ids),
                Dividend.status == "PAID",
                Dividend.ex_date >= start,
                Dividend.ex_date <= cutoff,
            )
        ).all()
        for row in rows:
            per_share[row.instrument_id] += row.amount
        txn_query = select(Transaction).where(
            Transaction.type == TransactionType.DIVIDEND.value,
            Transaction.trade_date >= start,
            Transaction.trade_date <= cutoff,
        )
        if account_ids:
            txn_query = txn_query.where(Transaction.account_id.in_(account_ids))
        txns = db.scalars(txn_query).all()
        for txn in txns:
            if txn.instrument_id is None:
                continue
            fx = txn.fx_rate or Decimal("1")
            actual[txn.instrument_id] += money((txn.total or ZERO) * fx)
            withholding += money(txn.tax_withheld * fx)
    return dict(per_share), dict(actual), money(withholding)


def _timeline(
    db: Session,
    account_ids: set[int],
    cutoff: datetime,
    current_total: Decimal,
    current_contributions: Decimal,
    current_cost_basis: Decimal,
    current_cash: Decimal,
    current_invested: Decimal,
) -> list[TimelinePointOut]:
    snapshots = db.scalars(
        select(PortfolioSnapshot)
        .where(PortfolioSnapshot.kind == "MONTHLY", PortfolioSnapshot.as_of < cutoff)
        .order_by(PortfolioSnapshot.as_of)
    ).all()
    points: list[TimelinePointOut] = []
    for snap in snapshots:
        if account_ids and snap.accounts and not (set(snap.accounts) & account_ids):
            continue
        metrics = snap.metrics or {}
        points.append(
            TimelinePointOut(
                date=snap.as_of.date(),
                total_value_nok=money(snap.total_value),
                invested_nok=money(Decimal(str(metrics.get("invested_nok", "0")))),
                cash_nok=money(snap.cash),
                contributions_nok=money(
                    Decimal(str(metrics.get("contributions_nok", snap.cost_basis)))
                ),
                cost_basis_nok=money(snap.cost_basis),
            )
        )
    points.append(
        TimelinePointOut(
            date=cutoff.date(),
            total_value_nok=money(current_total),
            invested_nok=money(current_invested),
            cash_nok=money(current_cash),
            contributions_nok=money(current_contributions),
            cost_basis_nok=money(current_cost_basis),
        )
    )
    return points


def _snapshot_twr(
    points: list[TimelinePointOut],
) -> tuple[Decimal | None, date | None]:
    if len(points) < 2:
        return None, None
    periods: list[ReturnPeriod] = []
    for previous, current in itertools.pairwise(points):
        contribution = current.contributions_nok - previous.contributions_nok
        periods.append(
            ReturnPeriod(
                start_value=previous.total_value_nok,
                end_value=current.total_value_nok,
                contribution_at_start=contribution,
            )
        )
    return time_weighted_return(periods), points[0].date


def _benchmark_comparison(
    db: Session,
    *,
    benchmark_ticker: str | None,
    benchmark_name: str | None,
    cutoff: date,
    twr: Decimal | None,
    period_start: date | None,
) -> BenchmarkComparisonOut | None:
    if not benchmark_ticker:
        return None
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == benchmark_ticker))
    if instrument is None:
        return None
    start = period_start or (cutoff - timedelta(days=365))
    prices = db.scalars(
        select(Price)
        .where(
            Price.instrument_id == instrument.id,
            Price.date >= start,
            Price.date <= cutoff,
        )
        .order_by(Price.date)
    ).all()
    if len(prices) < 2:
        return BenchmarkComparisonOut(
            ticker=instrument.ticker,
            name=benchmark_name or instrument.name,
            portfolio_twr=twr,
            benchmark_return=None,
            excess_return=None,
            period_start=start,
            period_end=cutoff,
            data_as_of=prices[-1].date if prices else None,
            note="Insufficient benchmark history. Not a forecast.",
        )
    first = prices[0]
    last = prices[-1]
    try:
        first_value = first.adj_close or first.close
        last_value = last.adj_close or last.close
        benchmark_return = (last_value - first_value) / first_value
    except DivisionByZero:  # pragma: no cover - defensive
        benchmark_return = None
    excess = twr - benchmark_return if twr is not None and benchmark_return is not None else None
    return BenchmarkComparisonOut(
        ticker=instrument.ticker,
        name=benchmark_name or instrument.name,
        portfolio_twr=twr,
        benchmark_return=benchmark_return,
        excess_return=excess,
        period_start=prices[0].date,
        period_end=cutoff,
        data_as_of=last.date,
        note=(
            "Portfolio time-weighted return from monthly snapshots vs the selected "
            "benchmark's adjusted-close price return. Scenario reporting, not a forecast."
        ),
    )


def _tax_summary(
    *,
    settings: Any,
    active_account: Account | None,
    gross_dividends: Decimal,
    withholding: Decimal,
    cost_basis: Decimal,
    total_value: Decimal,
    contributions: Decimal,
) -> TaxSummaryOut | None:
    if active_account is None:
        return None
    try:
        param = settings.tax.for_year(settings.tax.active_year)
    except KeyError:
        return None
    params = TaxParameters(
        general_rate=param.general_rate,
        adjustment_factor=param.adjustment_factor,
        shielding_rate=param.shielding_rate,
        withholding_rate_default=param.withholding_rate_default,
        year=param.year,
        provisional=param.provisional,
        source_label=param.source_label,
        source_url=param.source_url,
    )
    estimate = estimate_tax(
        account_type=AccountType(active_account.type),
        params=params,
        gross_dividends_nok=gross_dividends,
        shielding_base_nok=cost_basis,
        portfolio_value_nok=total_value,
        net_contributions_nok=contributions,
        foreign_withholding_nok=withholding,
    )
    return TaxSummaryOut(**estimate.as_dict())


def load_portfolio_summary(
    db: Session,
    *,
    as_of: datetime | None = None,
    account_id: int | None = None,
) -> PortfolioSummaryOut:
    settings = get_user_settings(db)
    now = utcnow()
    effective_as_of = as_of or now
    if effective_as_of.tzinfo is None:
        effective_as_of = effective_as_of.replace(tzinfo=UTC)
    cutoff = effective_as_of.date()

    accounts_query = select(Account).where(Account.archived.is_(False)).order_by(Account.id)
    if account_id is not None:
        accounts_query = accounts_query.where(Account.id == account_id)
    accounts = list(db.scalars(accounts_query).all())
    account_ids = {a.id for a in accounts}
    active_account = get_active_account(db, settings)
    if account_id is not None:
        active_account = next((a for a in accounts if a.id == account_id), active_account)

    txn_query = select(Transaction).where(Transaction.trade_date <= cutoff)
    if account_ids:
        txn_query = txn_query.where(Transaction.account_id.in_(account_ids))
    else:
        txn_query = txn_query.where(Transaction.account_id == -1)
    transactions = list(
        db.scalars(txn_query.order_by(Transaction.trade_date, Transaction.id)).all()
    )
    records = [_as_transaction_record(t) for t in transactions]
    rebuilt = rebuild_positions(records)
    cash = money(sum(rebuilt.cash_by_account.values(), ZERO))
    contributions = money(
        sum(
            (
                amount
                for account, amount in rebuilt.contributions_by_account.items()
                if account in account_ids
            ),
            ZERO,
        )
    )

    instrument_ids = sorted({t.instrument_id for t in transactions if t.instrument_id is not None})
    instruments = (
        {
            i.id: i
            for i in db.scalars(select(Instrument).where(Instrument.id.in_(instrument_ids))).all()
        }
        if instrument_ids
        else {}
    )
    prices = _latest_prices(db, instrument_ids, cutoff)
    health = _latest_health(db, instrument_ids, effective_as_of)
    dps_by_instrument, actual_income_by_instrument, withholding_ttm = _ttm_dividend_data(
        db, instrument_ids, cutoff, account_ids
    )

    holdings: list[HoldingValuation] = []
    holding_extras: dict[int, dict[str, Any]] = {}
    missing_prices: set[str] = set()
    fx_missing: set[str] = set()

    for (acct_id, instrument_id), pos in sorted(rebuilt.positions.items()):
        if acct_id not in account_ids:
            continue
        instrument = instruments.get(instrument_id)
        if instrument is None:
            continue
        price_rows = prices.get(instrument_id, [])
        latest = price_rows[0] if price_rows else None
        previous = price_rows[1] if len(price_rows) > 1 else None
        price_date = latest.date if latest else None
        price = latest.close if latest else ZERO
        price_currency = latest.currency if latest else instrument.currency
        fx = _latest_fx_for(db, price_currency, cutoff)
        if fx is None:
            fx_missing.add(price_currency)
            fx = Decimal("1")
        if latest is None:
            missing_prices.add(instrument.ticker)
        health_row = health.get(instrument_id)
        per_share = dps_by_instrument.get(instrument_id, ZERO)
        actual_income = actual_income_by_instrument.get(instrument_id, ZERO)
        holding = HoldingValuation(
            instrument_id=instrument.id,
            ticker=instrument.ticker,
            name=instrument.name,
            sector=instrument.sector,
            country=instrument.country,
            currency=price_currency,
            quantity=pos.quantity,
            price=price,
            fx_rate=fx,
            average_cost=(
                money(pos.cost_basis_nok / pos.quantity / fx) if pos.quantity and fx else ZERO
            ),
            cost_basis_nok=money(pos.cost_basis_nok),
            realized_pl_nok=money(pos.realized_pl_nok),
            dividend_per_share_ttm=per_share,
            dividend_fx_rate=fx,
            actual_income_ttm_nok=actual_income,
            health_score=health_row.score if health_row else None,
            health_status=health_row.status if health_row else HealthStatus.INSUFFICIENT_DATA.value,
            is_etf=instrument.is_etf,
            price_date=price_date,
            previous_close=previous.close if previous else None,
        )
        holdings.append(holding)
        individual_warnings: list[str] = []
        if latest is None:
            individual_warnings.append(FRAUDULENT_PRICE_NOTE)
        elif (cutoff - latest.date).days > STALE_AFTER_DAYS:
            individual_warnings.append(f"Price is {(cutoff - latest.date).days} days old.")
        if health_row is None:
            individual_warnings.append("No health assessment yet.")
        holding_extras[instrument.id] = {
            "warnings": individual_warnings,
            "health_confidence": health_row.confidence if health_row else None,
        }

    metrics = compute_portfolio_metrics(holdings, cash)
    total_value = metrics.total_value_nok
    projected_income = money(sum((h.projected_annual_income_nok for h in holdings), ZERO))
    holdings_out: list[HoldingOut] = []
    for holding in sorted(holdings, key=lambda h: h.market_value_nok, reverse=True):
        extra = holding_extras.get(holding.instrument_id, {})
        holdings_out.append(
            HoldingOut(
                instrument_id=holding.instrument_id,
                ticker=holding.ticker,
                name=holding.name,
                sector=holding.sector,
                country=holding.country,
                currency=holding.currency,
                is_etf=holding.is_etf,
                quantity=holding.quantity,
                price=holding.price,
                price_currency=holding.currency,
                price_date=holding.price_date,
                average_cost_nok=holding.average_cost_nok,
                cost_basis_nok=holding.cost_basis_nok,
                market_value_nok=holding.market_value_nok,
                weight=metrics.weights.get(holding.ticker, ZERO),
                unrealized_pl_nok=holding.unrealized_pl_nok,
                unrealized_pct=holding.unrealized_pct,
                realized_pl_nok=holding.realized_pl_nok,
                income_ttm_nok=holding.income_ttm_nok,
                projected_income_nok=holding.projected_annual_income_nok,
                current_yield=holding.current_yield,
                yield_on_cost=holding.yield_on_cost,
                day_change_nok=holding.day_change_nok,
                health_score=holding.health_score,
                health_status=holding.health_status,
                health_confidence=extra.get("health_confidence"),
                data_warnings=extra.get("warnings", []),
            )
        )

    # External cash flows and lifetime return.
    flows: list[CashFlow] = []
    withdrawals = ZERO
    for txn in transactions:
        base_fx = txn.fx_rate or Decimal("1")
        amount = money((txn.total or ZERO) * base_fx)
        if txn.type == TransactionType.DEPOSIT.value:
            flows.append(CashFlow(txn.trade_date, -amount))
        elif txn.type == TransactionType.WITHDRAWAL.value:
            flows.append(CashFlow(txn.trade_date, amount))
            withdrawals += amount
    if flows:
        flows.append(CashFlow(cutoff, total_value))
    money_weighted = xirr(flows)
    total_return = money(total_value - contributions)
    total_return_pct = percent(total_return, contributions)

    timeline = _timeline(
        db,
        account_ids,
        effective_as_of,
        total_value,
        contributions,
        metrics.cost_basis_nok,
        cash,
        metrics.holdings_value_nok,
    )
    twr, twr_start = _snapshot_twr(timeline)

    month_start = _first_of_month(cutoff)
    previous_month_snap = db.scalar(
        select(PortfolioSnapshot)
        .where(
            PortfolioSnapshot.kind == "MONTHLY",
            PortfolioSnapshot.as_of < datetime.combine(month_start, time(0, 0), tzinfo=UTC),
        )
        .order_by(PortfolioSnapshot.as_of.desc())
        .limit(1)
    )
    month_change: Decimal | None = None
    month_return: Decimal | None = None
    if previous_month_snap is not None:
        month_contributions = ZERO
        for txn in transactions:
            if txn.trade_date >= month_start and txn.account_id in account_ids:
                if txn.type == TransactionType.DEPOSIT.value:
                    month_contributions += money(
                        (txn.total or ZERO) * (txn.fx_rate or Decimal("1"))
                    )
                elif txn.type == TransactionType.WITHDRAWAL.value:
                    month_contributions -= money(
                        (txn.total or ZERO) * (txn.fx_rate or Decimal("1"))
                    )
        month_change = money(total_value - previous_month_snap.total_value - month_contributions)
        month_return = percent(month_change, previous_month_snap.total_value)

    income_window_start = _add_months(month_start, -11)
    income_month_rows: list[tuple[date, Decimal]] = []
    for txn in transactions:
        if (
            txn.type == TransactionType.DIVIDEND.value
            and income_window_start <= txn.trade_date <= cutoff
        ):
            income_month_rows.append(
                (txn.trade_date, money((txn.total or ZERO) * (txn.fx_rate or Decimal("1"))))
            )
    months = income_by_month(income_month_rows, income_window_start, cutoff)

    benchmark_row = _benchmark_comparison(
        db,
        benchmark_ticker=settings.benchmark.ticker if settings.benchmark.enabled else None,
        benchmark_name=settings.benchmark.name,
        cutoff=cutoff,
        twr=twr,
        period_start=twr_start,
    )

    day_change = money(sum((h.day_change_nok for h in holdings), ZERO))
    day_base = total_value - day_change
    day_change_pct = percent(day_change, day_base)
    health_counts = HealthCountsOut(
        healthy=metrics.health_counts.get(HealthStatus.HEALTHY.value, 0),
        watch=metrics.health_counts.get(HealthStatus.WATCH.value, 0),
        red_flag=metrics.health_counts.get(HealthStatus.RED_FLAG.value, 0),
        insufficient_data=metrics.health_counts.get(HealthStatus.INSUFFICIENT_DATA.value, 0),
    )
    weighted_score: Decimal | None = None
    scored_value = ZERO
    scored_points = ZERO
    for holding in holdings:
        if holding.health_score is not None:
            scored_value += holding.market_value_nok
            scored_points += holding.market_value_nok * Decimal(holding.health_score)
    if scored_value > 0:
        weighted_score = (scored_points / scored_value).quantize(Decimal("0.1"))

    provider_rows = list(db.scalars(select(ProviderStatus).order_by(ProviderStatus.provider)).all())
    stale = any(
        h.price_date is not None and (cutoff - h.price_date).days > STALE_AFTER_DAYS
        for h in holdings
    )
    price_dates = [h.price_date for h in holdings if h.price_date is not None]
    prices_as_of = max(price_dates) if price_dates else None
    price_age = (cutoff - prices_as_of).days if prices_as_of else None
    dq_warnings: list[str] = []
    if missing_prices:
        dq_warnings.append("Missing prices for: " + ", ".join(sorted(missing_prices)))
    if fx_missing:
        dq_warnings.append("Missing FX rates for: " + ", ".join(sorted(fx_missing)))
    if stale:
        dq_warnings.append("At least one holding price is older than seven days.")
    if any(h.health_score is None for h in holdings):
        dq_warnings.append("Some holdings have no health score.")
    for warning in rebuilt.warnings:
        if warning not in dq_warnings:
            dq_warnings.append(warning)
    data_quality = DataQualityOut(
        complete=not missing_prices and not fx_missing,
        stale=stale,
        price_age_days=price_age,
        prices_as_of=prices_as_of,
        warnings=dq_warnings,
        providers=[
            ProviderStatusOut(
                provider=row.provider,
                last_attempt=row.last_attempt,
                last_success=row.last_success,
                last_error=row.last_error,
                calls=row.calls,
            )
            for row in provider_rows
        ],
        demo_data=any(account.is_demo for account in accounts),
    )

    alerts: list[AlertOut] = []
    if metrics.largest_weight > settings.constraints.max_stock_weight:
        alerts.append(
            AlertOut(
                id="concentration-stock",
                severity="warning",
                category="Concentration",
                title=f"{metrics.largest_ticker} is above your stock cap",
                message=(
                    f"Its weight is {metrics.largest_weight:.1%} versus a "
                    f"{settings.constraints.max_stock_weight:.0%} cap. No new money should "
                    "increase it."
                ),
                action_label="Review constraints",
                action_href="/settings#constraints",
            )
        )
    for sector, weight in sorted(
        metrics.sector_weights.items(), key=lambda item: item[1], reverse=True
    ):
        if weight > settings.constraints.max_sector_weight:
            alerts.append(
                AlertOut(
                    id=f"sector-{sector}",
                    severity="warning",
                    category="Concentration",
                    title=f"{sector} sector above cap",
                    message=(
                        f"{sector} is {weight:.1%} of invested value against a "
                        f"{settings.constraints.max_sector_weight:.0%} cap."
                    ),
                    action_label="Open plan",
                    action_href="/plan",
                )
            )
            break
    red_flags = [h for h in holdings if h.health_status == HealthStatus.RED_FLAG.value]
    if red_flags:
        alerts.append(
            AlertOut(
                id="red-flags",
                severity="critical",
                category="Dividend health",
                title="Red-flagged dividend health",
                message=(
                    "No new money will be added to "
                    + ", ".join(h.ticker for h in red_flags)
                    + ". Review coverage and leverage."
                ),
                action_label="View portfolio",
                action_href="/portfolio",
            )
        )
    if stale:
        alerts.append(
            AlertOut(
                id="stale-prices",
                severity="warning",
                category="Data",
                title="Some prices are stale",
                message="Refresh market data before acting; recommendations use cached prices.",
                action_label="Data status",
                action_href="/settings#data",
            )
        )
    if settings.tax.for_year(settings.tax.active_year).provisional:
        alerts.append(
            AlertOut(
                id="provisional-tax",
                severity="info",
                category="Tax",
                title="A tax parameter is provisional",
                message=(
                    "The shielding-rate estimate for the active tax year is not final. "
                    "Tax figures are informational estimates."
                ),
                action_label="Review tax settings",
                action_href="/settings#tax",
            )
        )

    concentration_warnings: list[str] = []
    if metrics.largest_weight >= Decimal("0.35"):
        concentration_warnings.append(
            f"Largest holding {metrics.largest_ticker} is "
            f"{metrics.largest_weight:.0%} of invested value."
        )
    for sector, weight in metrics.sector_weights.items():
        if weight >= Decimal("0.45"):
            concentration_warnings.append(f"{sector} accounts for {weight:.0%} of invested value.")
    if metrics.foreign_currency_weight >= Decimal("0.55"):
        concentration_warnings.append(
            f"Foreign-currency exposure is {metrics.foreign_currency_weight:.0%}."
        )

    tax_view = _tax_summary(
        settings=settings,
        active_account=active_account,
        gross_dividends=metrics.income_ttm_nok,
        withholding=withholding_ttm,
        cost_basis=metrics.cost_basis_nok,
        total_value=total_value,
        contributions=contributions,
    )

    return PortfolioSummaryOut(
        as_of=now,
        currency="NOK",
        demo_mode=get_settings().demo_mode or any(a.is_demo for a in accounts),
        total_value_nok=total_value,
        holdings_value_nok=metrics.holdings_value_nok,
        cash_nok=cash,
        cost_basis_nok=metrics.cost_basis_nok,
        unrealized_pl_nok=metrics.unrealized_pl_nok,
        unrealized_pct=metrics.unrealized_pct,
        realized_pl_nok=money(sum(rebuilt.realized_pl_by_account.values(), ZERO)),
        income_ttm_nok=metrics.income_ttm_nok,
        projected_income_nok=projected_income,
        current_yield=metrics.current_yield,
        yield_on_cost=metrics.yield_on_cost,
        day_change_nok=day_change,
        day_change_pct=day_change_pct,
        month_change_nok=month_change,
        month_return_pct=month_return,
        total_return_nok=money(total_return),
        total_return_pct=total_return_pct,
        since_inception_xirr=money_weighted,
        time_weighted_return=twr,
        contributions_nok=contributions,
        withdrawals_nok=money(withdrawals),
        holdings_count=len(holdings),
        largest_ticker=metrics.largest_ticker,
        largest_weight=metrics.largest_weight,
        hhi=metrics.hhi,
        foreign_currency_weight=metrics.foreign_currency_weight,
        cash_weight=metrics.cash_weight,
        health_counts=health_counts,
        weighted_health_score=weighted_score,
        holdings=holdings_out,
        weights=metrics.weights,
        sector_weights=metrics.sector_weights,
        country_weights=metrics.country_weights,
        currency_weights=metrics.currency_weights,
        timeline=timeline,
        income_by_month=[IncomeMonthOut(**row) for row in months],
        data_quality=data_quality,
        benchmark=benchmark_row,
        tax=tax_view,
        alerts=alerts,
        concentration_warnings=concentration_warnings,
        accounts=[AccountOut.model_validate(account) for account in accounts],
        active_account=AccountOut.model_validate(active_account) if active_account else None,
    )


def empty_portfolio_summary(db: Session) -> PortfolioSummaryOut:
    now = utcnow()
    metrics = compute_portfolio_metrics([], ZERO)
    return PortfolioSummaryOut(
        as_of=now,
        currency="NOK",
        demo_mode=False,
        total_value_nok=ZERO,
        holdings_value_nok=ZERO,
        cash_nok=ZERO,
        cost_basis_nok=ZERO,
        unrealized_pl_nok=ZERO,
        unrealized_pct=ZERO,
        realized_pl_nok=ZERO,
        income_ttm_nok=ZERO,
        projected_income_nok=ZERO,
        current_yield=ZERO,
        yield_on_cost=ZERO,
        day_change_nok=ZERO,
        day_change_pct=ZERO,
        month_change_nok=None,
        month_return_pct=None,
        total_return_nok=ZERO,
        total_return_pct=ZERO,
        since_inception_xirr=None,
        time_weighted_return=None,
        contributions_nok=ZERO,
        withdrawals_nok=ZERO,
        holdings_count=0,
        largest_ticker=None,
        largest_weight=ZERO,
        hhi=ZERO,
        foreign_currency_weight=ZERO,
        cash_weight=ZERO,
        health_counts=HealthCountsOut(),
        weighted_health_score=None,
        holdings=[],
        weights=metrics.weights,
        sector_weights={},
        country_weights={},
        currency_weights={},
        timeline=[],
        income_by_month=[],
        data_quality=DataQualityOut(
            complete=True,
            stale=False,
            price_age_days=None,
            prices_as_of=None,
            warnings=[],
            providers=[
                ProviderStatusOut(
                    provider=row.provider,
                    last_attempt=row.last_attempt,
                    last_success=row.last_success,
                    last_error=row.last_error,
                    calls=row.calls,
                )
                for row in db.scalars(select(ProviderStatus)).all()
            ],
            demo_data=False,
        ),
        benchmark=None,
        tax=None,
        alerts=[],
        concentration_warnings=[],
        accounts=[
            AccountOut.model_validate(account)
            for account in db.scalars(select(Account).where(Account.archived.is_(False))).all()
        ],
        active_account=None,
    )
