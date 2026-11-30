"""Build health-score inputs from stored fundamentals and dividend history."""

from __future__ import annotations

import itertools
from collections import defaultdict
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import utcnow
from app.domain.enums import DividendPolicy, HealthStatus
from app.domain.health import HealthInput, assess_dividend_health
from app.models import Dividend, FundamentalsSnapshot, HealthScore, Instrument


def _optional_decimal(payload: dict[str, Any], key: str) -> Decimal | None:
    value = payload.get(key)
    if value is None:
        return None
    try:
        return Decimal(str(value))
    except Exception:
        return None


def _optional_int(payload: dict[str, Any], key: str) -> int | None:
    value = payload.get(key)
    if value is None:
        return None
    try:
        return int(float(str(value)))
    except (TypeError, ValueError):
        return None


def dividend_history_metrics(
    db: Session, instrument_id: int, as_of: date
) -> tuple[int | None, int | None, Decimal | None, DividendPolicy | None]:
    """Derive growth years, cut count, last-cut age and observable policy from per-share rows."""
    rows = db.scalars(
        select(Dividend)
        .where(
            Dividend.instrument_id == instrument_id,
            Dividend.status.in_(("PAID", "EXPECTED")),
            Dividend.ex_date <= as_of,
        )
        .order_by(Dividend.ex_date)
    ).all()
    if not rows:
        return None, None, None, None
    # The same event can exist from an import and a provider. Keep one per ex-date.
    per_date: dict[date, Decimal] = {}
    for row in rows:
        per_date[row.ex_date] = max(per_date.get(row.ex_date, Decimal("0")), row.amount)
    annual: dict[int, Decimal] = defaultdict(lambda: Decimal("0"))
    for ex_date, amount in per_date.items():
        annual[ex_date.year] += amount
    completed_years = sorted(year for year in annual if year < as_of.year and annual[year] > 0)
    growth_years = 0
    cut_count = 0
    last_cut_year: int | None = None
    if len(completed_years) >= 2:
        for previous, current in itertools.pairwise(completed_years):
            if annual[current] > annual[previous] * Decimal("1.005"):
                growth_years += 1
            elif annual[current] < annual[previous] * Decimal("0.9"):
                cut_count += 1
                last_cut_year = current
    years_since_cut = (
        Decimal(as_of.year) - Decimal(last_cut_year) if last_cut_year is not None else None
    )
    values = [annual[year] for year in completed_years[-5:]]
    policy: DividendPolicy | None = None
    if len(values) >= 3:
        mean = sum(values) / Decimal(len(values))
        if mean > 0:
            variance = sum((value - mean) ** 2 for value in values) / Decimal(len(values))
            variation = variance.sqrt() / mean
            if variation > Decimal("0.35"):
                policy = DividendPolicy.VARIABLE
    return (
        min(growth_years, 10) if completed_years else None,
        cut_count if completed_years else None,
        years_since_cut,
        policy,
    )


def compute_health_for_instrument(
    db: Session,
    instrument: Instrument,
    *,
    payload: dict[str, Any] | None = None,
    as_of: datetime | None = None,
) -> HealthScore:
    now = as_of or utcnow()
    snapshot = db.scalar(
        select(FundamentalsSnapshot)
        .where(FundamentalsSnapshot.instrument_id == instrument.id)
        .order_by(FundamentalsSnapshot.as_of.desc())
        .limit(1)
    )
    data = payload if payload is not None else (snapshot.payload if snapshot else {})
    data_as_of = snapshot.as_of if snapshot is not None else now
    data_age = max(0, (now.date() - data_as_of.date()).days)
    growth_years, cuts, years_since_cut, inferred_policy = dividend_history_metrics(
        db, instrument.id, now.date()
    )
    policy = DividendPolicy(instrument.dividend_policy_flag)
    policy_note_extra = ""
    if policy == DividendPolicy.UNKNOWN and inferred_policy is not None:
        policy = inferred_policy
        policy_note_extra = " Policy inferred from dividend variability."
    inp = HealthInput(
        instrument_id=instrument.id,
        ticker=instrument.ticker,
        as_of=now.date(),
        dividend_policy=policy,
        sector=instrument.sector,
        is_etf=instrument.is_etf,
        payout_ratio_earnings=_optional_decimal(data, "payout_ratio_earnings"),
        payout_ratio_fcf=_optional_decimal(data, "payout_ratio_fcf"),
        dividend_growth_years=(
            _optional_int(data, "dividend_growth_years")
            if _optional_int(data, "dividend_growth_years") is not None
            else growth_years
        ),
        years_since_last_cut=(
            _optional_decimal(data, "years_since_last_cut")
            if _optional_decimal(data, "years_since_last_cut") is not None
            else years_since_cut
        ),
        cuts_last_10_years=(
            _optional_int(data, "cuts_last_10_years")
            if _optional_int(data, "cuts_last_10_years") is not None
            else cuts
        ),
        net_debt_ebitda=_optional_decimal(data, "net_debt_ebitda"),
        interest_coverage=_optional_decimal(data, "interest_coverage"),
        earnings_volatility=_optional_decimal(data, "earnings_volatility"),
        cash_flow_volatility=_optional_decimal(data, "cash_flow_volatility"),
        pe_ratio=_optional_decimal(data, "pe_ratio"),
        sector_pe_median=_optional_decimal(data, "sector_pe_median"),
        dividend_yield=_optional_decimal(data, "dividend_yield"),
        dividend_yield_5y_average=_optional_decimal(data, "dividend_yield_5y_average"),
        data_age_days=data_age,
    )
    assessment = assess_dividend_health(inp)
    flags = list(assessment.flags)
    if policy_note_extra:
        flags.append(policy_note_extra.strip())
    score = HealthScore(
        instrument_id=instrument.id,
        as_of=now,
        score=assessment.score,
        status=assessment.status.value,
        confidence=assessment.confidence,
        components=[component.as_dict() for component in assessment.components],
        flags=flags,
        inputs={
            **data,
            "policy_note": assessment.policy_note,
            "data_age_days": data_age,
            "dividend_history_years": growth_years,
            "dividend_cuts_observed": cuts,
            "source": data.get("raw_source", "stored fundamentals"),
        },
    )
    db.add(score)
    return score


def recompute_health(db: Session, instrument_ids: list[int] | None = None) -> tuple[int, list[str]]:
    query = select(Instrument).where(Instrument.active.is_(True))
    if instrument_ids:
        query = query.where(Instrument.id.in_(instrument_ids))
    instruments = list(db.scalars(query).all())
    count = 0
    warnings: list[str] = []
    for instrument in instruments:
        has_fundamentals = db.scalar(
            select(FundamentalsSnapshot.id)
            .where(FundamentalsSnapshot.instrument_id == instrument.id)
            .limit(1)
        )
        has_dividends = db.scalar(
            select(Dividend.id).where(Dividend.instrument_id == instrument.id).limit(1)
        )
        if not has_fundamentals and not has_dividends and not instrument.is_etf:
            continue
        try:
            compute_health_for_instrument(db, instrument)
            count += 1
        except Exception as exc:
            warnings.append(f"{instrument.ticker}: health score failed ({exc})")
    db.commit()
    return count, warnings


def latest_health_for_ticker(db: Session, ticker: str) -> tuple[Instrument, HealthScore] | None:
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
    if instrument is None:
        return None
    health = db.scalar(
        select(HealthScore)
        .where(HealthScore.instrument_id == instrument.id)
        .order_by(HealthScore.as_of.desc())
        .limit(1)
    )
    if health is None:
        return None
    return instrument, health


def health_status_rank(status: str) -> int:
    order = {
        HealthStatus.RED_FLAG.value: 0,
        HealthStatus.INSUFFICIENT_DATA.value: 0,
        HealthStatus.WATCH.value: 1,
        HealthStatus.HEALTHY.value: 2,
    }
    return order.get(status, 0)
