"""Assemble engine inputs from the database and persist plan suggestions."""

from __future__ import annotations

import dataclasses
import hashlib
import json
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import (
    MonthlyPlanOut,
    PlanActionOut,
    SuggestionHistoryItemOut,
    SuggestionListOut,
    SuggestionOut,
)
from app.db import utcnow
from app.domain.allocation import (
    AllocationConstraints,
    AllocationInput,
    AllocationPlan,
    Candidate,
    HoldingSnapshot,
    build_monthly_plan,
)
from app.domain.fees import FeeSchedule as DomainFeeSchedule
from app.domain.money import ZERO, dec, money, percent
from app.models import (
    Dividend,
    FundamentalsSnapshot,
    HealthScore,
    Instrument,
    Price,
    Suggestion,
    WatchlistItem,
)
from app.services.portfolio_service import _latest_fx_for, load_portfolio_summary
from app.services.settings_service import get_user_settings

PLAN_HASH = "plan_hash"


def _latest_health_rows(db: Session, instrument_ids: list[int]) -> dict[int, HealthScore]:
    if not instrument_ids:
        return {}
    rows = db.scalars(
        select(HealthScore)
        .where(HealthScore.instrument_id.in_(instrument_ids))
        .order_by(HealthScore.as_of.desc())
    ).all()
    out: dict[int, HealthScore] = {}
    for row in rows:
        out.setdefault(row.instrument_id, row)
    return out


def _latest_fundamentals(db: Session, instrument_ids: list[int]) -> dict[int, dict[str, Any]]:
    if not instrument_ids:
        return {}
    rows = db.scalars(
        select(FundamentalsSnapshot)
        .where(FundamentalsSnapshot.instrument_id.in_(instrument_ids))
        .order_by(FundamentalsSnapshot.as_of.desc())
    ).all()
    out: dict[int, dict[str, Any]] = {}
    for row in rows:
        out.setdefault(row.instrument_id, row.payload or {})
    return out


def _ttm_dps(db: Session, instrument_ids: list[int], cutoff: date) -> dict[int, Decimal]:
    if not instrument_ids:
        return {}
    start = cutoff - timedelta(days=365)
    rows = db.scalars(
        select(Dividend).where(
            Dividend.instrument_id.in_(instrument_ids),
            Dividend.status == "PAID",
            Dividend.ex_date >= start,
            Dividend.ex_date <= cutoff,
        )
    ).all()
    out: dict[int, Decimal] = {}
    for row in rows:
        out[row.instrument_id] = out.get(row.instrument_id, ZERO) + row.amount
    return out


def _price_for(db: Session, instrument_id: int) -> Price | None:
    return db.scalar(
        select(Price)
        .where(Price.instrument_id == instrument_id)
        .order_by(Price.date.desc())
        .limit(1)
    )


def _fee_schedule(settings: Any) -> DomainFeeSchedule:
    fee = settings.fee_schedule
    return DomainFeeSchedule(
        entered_by_user=fee.entered_by_user,
        fixed_fee=fee.fixed_fee,
        rate_bps=fee.rate_bps,
        minimum_fee=fee.minimum_fee,
        maximum_fee=fee.maximum_fee,
    )


def _to_plan_out(plan: AllocationPlan) -> MonthlyPlanOut:
    return MonthlyPlanOut.model_validate(plan.as_dict())


def _suggestion_out(row: Suggestion) -> SuggestionOut:
    payload = row.plan or {}
    base = MonthlyPlanOut.model_validate(payload)
    return SuggestionOut(
        **base.model_dump(),
        id=row.id,
        created_at=row.created_at,
        account_id=row.account_id,
        followed=row.followed,
        followed_notes=row.followed_notes,
        followed_at=row.followed_at,
    )


def generate_plan(
    db: Session,
    *,
    budget_override: Decimal | None = None,
    requested_cash: Decimal = ZERO,
    account_id: int | None = None,
) -> SuggestionOut:
    settings = get_user_settings(db)
    portfolio = load_portfolio_summary(db, account_id=account_id)
    budget = money(budget_override if budget_override is not None else settings.monthly_budget)
    available_cash = max(ZERO, portfolio.cash_nok)
    cash = min(max(ZERO, money(requested_cash)), available_cash)
    notes: list[str] = []
    if cash < requested_cash:
        notes.append(
            f"Requested cash exceeded the available balance; capped at {available_cash:.2f} NOK."
        )

    held_ids = [holding.instrument_id for holding in portfolio.holdings]
    watchlist_instruments = list(
        db.scalars(
            select(Instrument)
            .join(WatchlistItem, WatchlistItem.instrument_id == Instrument.id)
            .order_by(Instrument.ticker)
        ).all()
    )
    extra_core: list[Instrument] = []
    core_ticker = settings.constraints.core.ticker if settings.constraints.core.enabled else None
    if core_ticker:
        core = db.scalar(select(Instrument).where(Instrument.ticker == core_ticker))
        if core is not None and core.id not in held_ids and core not in watchlist_instruments:
            extra_core.append(core)
    all_instruments = {i.id: i for i in [*watchlist_instruments, *extra_core]}
    missing_held_ids = [i for i in held_ids if i not in all_instruments]
    if missing_held_ids:
        for instrument in db.scalars(
            select(Instrument).where(Instrument.id.in_(missing_held_ids))
        ).all():
            all_instruments[instrument.id] = instrument
    instrument_ids = list(all_instruments)
    prices = {instrument_id: _price_for(db, instrument_id) for instrument_id in instrument_ids}
    health = _latest_health_rows(db, instrument_ids)
    fundamentals = _latest_fundamentals(db, instrument_ids)
    dps = _ttm_dps(db, instrument_ids, date.today())
    latest_fx: dict[str, Decimal] = {}

    def fx_for(currency: str) -> Decimal:
        if currency not in latest_fx:
            latest_fx[currency] = _latest_fx_for(db, currency, date.today()) or Decimal("1")
        return latest_fx[currency]

    candidates: list[Candidate] = []
    price_snapshot: dict[str, dict[str, Any]] = {}
    for instrument_id, instrument in all_instruments.items():
        price_row = prices[instrument_id]
        if price_row is None:
            continue
        fx = fx_for(price_row.currency)
        health_row = health.get(instrument_id)
        per_share = dps.get(instrument_id)
        if per_share is None:
            fallback = fundamentals.get(instrument_id, {}).get("dividend_yield")
            per_share = price_row.close * dec(fallback) if fallback is not None else ZERO
        dividend_yield = percent(per_share, price_row.close)
        candidates.append(
            Candidate(
                instrument_id=instrument.id,
                ticker=instrument.ticker,
                name=instrument.name,
                sector=instrument.sector,
                country=instrument.country,
                currency=price_row.currency,
                price_native=price_row.close,
                fx_rate=fx,
                health_status=(health_row.status if health_row else "INSUFFICIENT_DATA"),
                health_score=health_row.score if health_row else None,
                dividend_yield=dividend_yield,
                is_etf=instrument.is_etf,
                price_date=price_row.date,
                liquidity_ok=True,
                dividend_policy=instrument.dividend_policy_flag,  # type: ignore[arg-type]
            )
        )
        price_snapshot[instrument.ticker] = {
            "price_native": str(price_row.close),
            "currency": price_row.currency,
            "fx_rate": str(fx),
            "price_date": price_row.date.isoformat(),
        }

    holdings = tuple(
        HoldingSnapshot(
            instrument_id=holding.instrument_id,
            ticker=holding.ticker,
            name=holding.name,
            sector=holding.sector,
            country=holding.country,
            currency=holding.currency,
            market_value_nok=holding.market_value_nok,
            health_status=holding.health_status,
            health_score=holding.health_score,
            dividend_yield=(
                percent(holding.projected_income_nok, holding.market_value_nok)
                if holding.market_value_nok > 0
                else ZERO
            ),
            is_etf=holding.is_etf,
        )
        for holding in portfolio.holdings
    )
    constraints = AllocationConstraints(
        max_stock_weight=settings.constraints.max_stock_weight,
        max_sector_weight=settings.constraints.max_sector_weight,
        max_foreign_currency_weight=settings.constraints.max_foreign_currency_weight,
        min_holdings=settings.constraints.min_holdings,
        min_health_to_add=settings.constraints.min_health_to_add.value,
        allow_split=True,
        core_enabled=settings.constraints.core.enabled,
        core_ticker=settings.constraints.core.ticker,
        core_target_weight=settings.constraints.core.target_weight,
    )
    input_ = AllocationInput(
        as_of=date.today(),
        budget_nok=budget,
        cash_nok=cash,
        holdings=holdings,
        candidates=tuple(candidates),
        constraints=constraints,
        fee_schedule=_fee_schedule(settings),
    )
    plan = build_monthly_plan(input_)
    if notes:
        plan = dataclasses.replace(plan, notes=plan.notes + tuple(notes))
    plan_payload = plan.as_dict()
    plan_hash = hashlib.sha256(
        json.dumps(
            {
                "account_id": account_id or portfolio.active_account.id
                if portfolio.active_account
                else None,
                "plan": plan_payload,
            },
            sort_keys=True,
            default=str,
        ).encode()
    ).hexdigest()

    recent = db.scalars(select(Suggestion).order_by(Suggestion.created_at.desc()).limit(40)).all()
    for row in recent:
        if (row.inputs or {}).get(PLAN_HASH) == plan_hash:
            return _suggestion_out(row)

    now = utcnow()
    account_for_suggestion = account_id or (
        portfolio.active_account.id if portfolio.active_account else None
    )
    recommendation = plan.recommended
    row = Suggestion(
        created_at=now,
        account_id=account_for_suggestion,
        budget=money(budget),
        cash_available=money(available_cash),
        plan=plan_payload,
        inputs={
            PLAN_HASH: plan_hash,
            "budget_override": str(budget_override) if budget_override is not None else None,
            "requested_cash": str(requested_cash),
            "cash_deployed": str(cash),
            "constraints": {
                "max_stock_weight": str(settings.constraints.max_stock_weight),
                "max_sector_weight": str(settings.constraints.max_sector_weight),
                "max_foreign_currency_weight": str(
                    settings.constraints.max_foreign_currency_weight
                ),
                "min_holdings": settings.constraints.min_holdings,
                "min_health_to_add": settings.constraints.min_health_to_add.value,
            },
            "fee_schedule": settings.fee_schedule.model_dump(mode="json"),
            "prices": price_snapshot,
            "portfolio_total_nok": str(portfolio.total_value_nok),
        },
        rules_fired=recommendation.as_dict()["rules_fired"],
        alternatives=plan_payload.get("alternatives", []),
        price_at_suggestion=price_snapshot,
        followed="UNKNOWN",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _suggestion_out(row)


def list_suggestions(db: Session, limit: int = 50) -> SuggestionListOut:
    rows = db.scalars(select(Suggestion).order_by(Suggestion.created_at.desc()).limit(limit)).all()
    return SuggestionListOut(
        items=[_suggestion_out(row) for row in rows],
        total=len(rows),
    )


def update_followed(
    db: Session, suggestion_id: int, status: str, notes: str | None
) -> SuggestionOut:
    row = db.get(Suggestion, suggestion_id)
    if row is None:
        raise KeyError("Suggestion not found")
    row.followed = status
    row.followed_notes = notes
    row.followed_at = utcnow()
    db.commit()
    db.refresh(row)
    return _suggestion_out(row)


def suggestion_history(db: Session, limit: int = 50) -> list[SuggestionHistoryItemOut]:
    rows = db.scalars(select(Suggestion).order_by(Suggestion.created_at.desc()).limit(limit)).all()
    output: list[SuggestionHistoryItemOut] = []
    for row in rows:
        plan = row.plan or {}
        recommendation = plan.get("recommended", {})
        output.append(
            SuggestionHistoryItemOut(
                id=row.id,
                created_at=row.created_at,
                action=str(recommendation.get("action", "UNKNOWN")),
                title=str(recommendation.get("title", "Plan")),
                primary_ticker=recommendation.get("primary_ticker"),
                budget_nok=row.budget,
                followed=row.followed,
                followed_notes=row.followed_notes,
                followed_at=row.followed_at,
                score=dec(recommendation.get("score", "0")),
            )
        )
    return output


def latest_action_proposal(row: Suggestion) -> PlanActionOut | None:
    if not row.plan:
        return None
    recommendation = row.plan.get("recommended")
    if not isinstance(recommendation, dict):
        return None
    return PlanActionOut.model_validate(recommendation)
