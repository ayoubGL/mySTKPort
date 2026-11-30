"""Watchlist candidates and gap analysis."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import CandidateListOut, CandidateOut, PortfolioSummaryOut, WatchlistCreate
from app.domain.money import ZERO, money, percent
from app.models import (
    Dividend,
    FundamentalsSnapshot,
    HealthScore,
    Instrument,
    Price,
    WatchlistItem,
)
from app.services.portfolio_service import load_portfolio_summary
from app.services.settings_service import get_user_settings

WATCHED_SECTORS = {
    "Energy",
    "Financials",
    "Consumer Staples",
    "Health Care",
    "Industrials",
    "Materials",
    "Information Technology",
    "Communication Services",
    "Utilities",
    "Real Estate",
}


class WatchlistProblem(Exception):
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


def _ttm_dps(db: Session, instrument_id: int) -> Decimal | None:
    start = date.today() - timedelta(days=365)
    rows = db.scalars(
        select(Dividend).where(
            Dividend.instrument_id == instrument_id,
            Dividend.status == "PAID",
            Dividend.ex_date >= start,
            Dividend.ex_date <= date.today(),
        )
    ).all()
    if not rows:
        return None
    return sum((row.amount for row in rows), ZERO)


def _one_year_return(db: Session, instrument_id: int) -> Decimal | None:
    start = date.today() - timedelta(days=365)
    rows = db.scalars(
        select(Price).where(
            Price.instrument_id == instrument_id,
            Price.date >= start,
            Price.date <= date.today(),
        )
    ).all()
    if len(rows) < 2:
        return None
    ordered = sorted(rows, key=lambda row: row.date)
    first = ordered[0].adj_close or ordered[0].close
    last = ordered[-1].adj_close or ordered[-1].close
    if first <= 0:
        return None
    return (last - first) / first


def _candidate(
    db: Session,
    item: WatchlistItem,
    instrument: Instrument,
    summary: PortfolioSummaryOut,
    sector_weights: dict[str, Decimal],
    held_values: dict[str, Decimal],
    max_sector_weight: Decimal,
) -> CandidateOut:
    price_row = _latest_price(db, instrument.id)
    price = price_row.close if price_row else ZERO
    currency = price_row.currency if price_row else instrument.currency
    dps = _ttm_dps(db, instrument.id)
    fundamentals = db.scalar(
        select(FundamentalsSnapshot)
        .where(FundamentalsSnapshot.instrument_id == instrument.id)
        .order_by(FundamentalsSnapshot.as_of.desc())
        .limit(1)
    )
    if not dps and fundamentals is not None:
        value = (fundamentals.payload or {}).get("dividend_yield")
        if value is not None:
            try:
                dps = price * Decimal(str(value))
            except Exception:
                dps = None
    current_yield = percent(dps or ZERO, price)
    health = db.scalar(
        select(HealthScore)
        .where(HealthScore.instrument_id == instrument.id)
        .order_by(HealthScore.as_of.desc())
        .limit(1)
    )
    sector = instrument.sector or "Unclassified"
    sector_weight = sector_weights.get(sector, ZERO)
    ticker = instrument.ticker
    held = ticker in held_values
    current_weight = (
        held_values.get(ticker, ZERO) / summary.holdings_value_nok
        if summary.holdings_value_nok > 0
        else ZERO
    )
    if not held and sector_weight == 0:
        gap = f"Fills a missing sector: {sector}"
    elif sector_weight < Decimal("0.05"):
        gap = f"Adds scarce {sector} exposure ({sector_weight:.1%})"
    elif sector_weight > max_sector_weight * Decimal("0.8"):
        gap = f"Deepens {sector} concentration ({sector_weight:.1%})"
    else:
        gap = f"Adds to {sector} exposure ({sector_weight:.1%})"
    return CandidateOut(
        watchlist_id=item.id,
        instrument_id=instrument.id,
        ticker=instrument.ticker,
        name=instrument.name,
        sector=instrument.sector,
        country=instrument.country,
        currency=currency,
        price=price,
        price_date=price_row.date if price_row else None,
        is_etf=instrument.is_etf,
        held=held,
        current_weight=current_weight,
        current_yield=current_yield,
        one_year_return=_one_year_return(db, instrument.id),
        health_score=health.score if health else None,
        health_status=health.status if health else "INSUFFICIENT_DATA",
        health_confidence=health.confidence if health else None,
        health_flags=list(health.flags or [])[:4] if health else [],
        sector_weight=sector_weight,
        sector_gap=gap,
        income_per_1000_nok=money(Decimal("1000") * current_yield),
        note=item.note,
        target_sector=item.target_sector,
    )


def list_candidates(db: Session) -> CandidateListOut:
    summary = load_portfolio_summary(db)
    settings = get_user_settings(db)
    sector_weights = {
        sector: Decimal(str(weight)) for sector, weight in summary.sector_weights.items()
    }
    held_values = {
        holding.ticker: Decimal(str(holding.market_value_nok)) for holding in summary.holdings
    }
    held_sectors = {holding.sector for holding in summary.holdings if holding.sector}
    items = list(
        db.scalars(
            select(WatchlistItem)
            .join(Instrument, Instrument.id == WatchlistItem.instrument_id)
            .order_by(WatchlistItem.created_at)
        ).all()
    )
    instruments = {instrument.id: instrument for instrument in db.scalars(select(Instrument)).all()}
    candidates = [
        _candidate(
            db,
            item,
            instruments[item.instrument_id],
            summary,
            sector_weights,
            held_values,
            settings.constraints.max_sector_weight,
        )
        for item in items
        if item.instrument_id in instruments
    ]
    status_order = {"HEALTHY": 0, "WATCH": 1, "INSUFFICIENT_DATA": 2, "RED_FLAG": 3}
    candidates.sort(
        key=lambda candidate: (
            status_order.get(candidate.health_status, 4),
            -(candidate.health_score or 0),
            -candidate.current_yield,
            candidate.ticker,
        )
    )
    all_watch_sectors = {
        candidate.sector for candidate in candidates if candidate.sector and not candidate.held
    }
    missing = sorted(all_watch_sectors - held_sectors)
    notes = [
        "Health scores use the same deterministic model as holdings. Candidate yield is not a "
        "reason to buy on its own.",
        "Missing sectors are based on your current holdings and the sectors represented on the "
        "watchlist, not a universal target allocation.",
    ]
    if not candidates:
        notes.append(
            "Add a candidate to begin screening. No provider search is performed automatically."
        )
    return CandidateListOut(
        items=candidates,
        total=len(candidates),
        sectors_held=sorted(sector for sector in held_sectors if sector),
        missing_sectors=[sector for sector in missing if sector in WATCHED_SECTORS],
        notes=notes,
    )


def add_watchlist_item(db: Session, payload: WatchlistCreate) -> CandidateOut:
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == payload.ticker.upper()))
    if instrument is None:
        if not payload.name:
            raise WatchlistProblem(
                "A name is required when creating a security that does not exist locally."
            )
        instrument = Instrument(
            ticker=payload.ticker.strip().upper(),
            name=payload.name.strip(),
            currency=(payload.currency or "NOK").upper(),
            sector=payload.sector,
            country=payload.country,
            exchange=payload.exchange
            or (payload.ticker.rsplit(".", 1)[-1] if "." in payload.ticker else ""),
            dividend_policy_flag=payload.dividend_policy_flag,
            is_etf=payload.is_etf,
            active=True,
        )
        db.add(instrument)
        db.flush()
    existing = db.scalar(select(WatchlistItem).where(WatchlistItem.instrument_id == instrument.id))
    if existing is not None:
        raise WatchlistProblem(f"{instrument.ticker} is already on the watchlist.", status_code=409)
    item = WatchlistItem(
        instrument_id=instrument.id,
        note=payload.note,
        target_sector=payload.target_sector or payload.sector,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    candidates = list_candidates(db)
    candidate = next(
        (candidate for candidate in candidates.items if candidate.watchlist_id == item.id),
        None,
    )
    if candidate is None:
        raise WatchlistProblem("Watchlist item was created but could not be read.", status_code=500)
    return candidate


def remove_watchlist_item(db: Session, watchlist_id: int) -> dict[str, object]:
    item = db.get(WatchlistItem, watchlist_id)
    if item is None:
        raise WatchlistProblem("Watchlist item not found.", status_code=404)
    ticker = db.get(Instrument, item.instrument_id)
    db.delete(item)
    db.commit()
    return {
        "removed": 1,
        "watchlist_id": watchlist_id,
        "ticker": ticker.ticker if ticker else None,
    }
