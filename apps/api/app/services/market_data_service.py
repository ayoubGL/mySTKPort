"""Refresh cached market data, dividends and fundamentals.

The service is deliberately failure-tolerant: each instrument is refreshed independently and
the response reports stale/degraded state instead of aborting the run.
"""

from __future__ import annotations

import logging
import time
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.market_data import (
    MarketDataProvider,
    ProviderError,
    build_market_provider,
)
from app.db import utcnow
from app.domain.enums import DividendStatus
from app.models import (
    Account,
    Dividend,
    FundamentalsSnapshot,
    Instrument,
    Position,
    Price,
    ProviderStatus,
    WatchlistItem,
)
from app.services.fx_service import refresh_fx
from app.services.health_service import recompute_health
from app.services.settings_service import get_user_settings

logger = logging.getLogger(__name__)


def _provider_status(db: Session, provider: str) -> ProviderStatus:
    row = db.scalar(select(ProviderStatus).where(ProviderStatus.provider == provider))
    if row is None:
        row = ProviderStatus(provider=provider, calls=0)
        db.add(row)
        db.flush()
    return row


def _target_instruments(db: Session) -> list[Instrument]:
    settings = get_user_settings(db)
    position_ids = set(db.scalars(select(Position.instrument_id)).all())
    watchlist_ids = set(db.scalars(select(WatchlistItem.instrument_id)).all())
    ids = position_ids | watchlist_ids
    if settings.benchmark.enabled and settings.benchmark.ticker:
        benchmark = db.scalar(
            select(Instrument).where(Instrument.ticker == settings.benchmark.ticker)
        )
        if benchmark is not None:
            ids.add(benchmark.id)
    if not ids:
        return []
    return list(
        db.scalars(
            select(Instrument)
            .where(Instrument.id.in_(ids), Instrument.active.is_(True))
            .order_by(Instrument.ticker)
        ).all()
    )


def _upsert_prices(db: Session, instrument: Instrument, bars: list[Any], provider: str) -> int:
    if not bars:
        return 0
    dates = [bar.date for bar in bars]
    existing = db.scalars(
        select(Price).where(
            Price.instrument_id == instrument.id,
            Price.date >= min(dates),
            Price.date <= max(dates),
        )
    ).all()
    by_date = {row.date: row for row in existing}
    updated = 0
    now = utcnow()
    for bar in bars:
        row = by_date.get(bar.date)
        if row is None:
            db.add(
                Price(
                    instrument_id=instrument.id,
                    date=bar.date,
                    close=bar.close,
                    adj_close=bar.adj_close,
                    currency=bar.currency or instrument.currency,
                    provider=provider,
                    fetched_at=now,
                )
            )
            updated += 1
        else:
            row.close = bar.close
            row.adj_close = bar.adj_close
            row.currency = bar.currency or row.currency
            row.provider = provider
            row.fetched_at = now
            updated += 1
    return updated


def _upsert_dividends(db: Session, instrument: Instrument, events: list[Any], provider: str) -> int:
    if not events:
        return 0
    dates = [event.ex_date for event in events]
    existing = db.scalars(
        select(Dividend).where(
            Dividend.instrument_id == instrument.id,
            Dividend.provider == provider,
            Dividend.ex_date >= min(dates),
            Dividend.ex_date <= max(dates),
        )
    ).all()
    by_date = {row.ex_date: row for row in existing}
    changed = 0
    for event in events:
        row = by_date.get(event.ex_date)
        status = (
            DividendStatus.PAID.value
            if event.ex_date <= date.today()
            else DividendStatus.EXPECTED.value
        )
        if row is None:
            db.add(
                Dividend(
                    instrument_id=instrument.id,
                    ex_date=event.ex_date,
                    pay_date=event.pay_date,
                    amount=event.amount,
                    currency=event.currency or instrument.currency,
                    type=event.type,
                    status=status,
                    provider=provider,
                )
            )
            changed += 1
        else:
            row.amount = event.amount
            row.currency = event.currency or row.currency
            row.type = event.type
            row.pay_date = event.pay_date or row.pay_date
            row.status = status
            changed += 1
    return changed


def _fill_instrument_metadata(instrument: Instrument, data: Any) -> None:
    if data is None:
        return
    if data.name and (not instrument.name or instrument.name == instrument.ticker):
        instrument.name = data.name
    if data.sector and not instrument.sector:
        instrument.sector = data.sector
    if data.industry and not instrument.industry:
        instrument.industry = data.industry
    if data.country and not instrument.country:
        instrument.country = data.country
    if data.exchange and not instrument.exchange:
        instrument.exchange = data.exchange
    if data.is_etf and not instrument.is_etf:
        instrument.is_etf = True


def refresh_market_data(
    db: Session,
    *,
    provider: MarketDataProvider | None = None,
    include_fx: bool = True,
    history_days: int = 730,
    dividend_years: int = 12,
    instrument_ids: set[int] | None = None,
) -> dict[str, Any]:
    settings = get_user_settings(db)
    started = utcnow()
    if provider is None:
        provider = build_market_provider(settings.providers.market_data)
    instruments = _target_instruments(db)
    if instrument_ids is not None:
        instruments = [item for item in instruments if item.id in instrument_ids]
    warnings: list[str] = []
    result: dict[str, Any] = {
        "status": "completed",
        "provider": provider.name,
        "started_at": started.isoformat(),
        "finished_at": None,
        "instruments": len(instruments),
        "prices": 0,
        "dividends": 0,
        "fundamentals": 0,
        "health_scores": 0,
        "fx_updated": 0,
        "warnings": warnings,
    }
    if provider.name == "fake":
        result["status"] = "skipped"
        warnings.append(
            "The deterministic fake provider is active. Switch to Yahoo in Settings to refresh "
            "live market data."
        )
        result["finished_at"] = utcnow().isoformat()
        return result
    status = _provider_status(db, provider.name)
    status.last_attempt = started
    status.calls += len(instruments)
    today = date.today()
    history_start = today - timedelta(days=history_days)
    dividend_start = today - timedelta(days=365 * dividend_years)
    currencies: set[str] = set()
    attempted = 0
    succeeded = 0
    for instrument in instruments:
        attempted += 1
        try:
            bars = provider.get_history(instrument.ticker, history_start, today)
            result["prices"] += _upsert_prices(db, instrument, bars, provider.name)
            if not bars:
                warnings.append(f"{instrument.ticker}: no price history returned.")
            currencies.add(instrument.currency)
            events = provider.get_dividends(instrument.ticker, dividend_start, today)
            result["dividends"] += _upsert_dividends(db, instrument, events, provider.name)
            fundamentals = provider.get_fundamentals(instrument.ticker)
            if fundamentals is not None:
                _fill_instrument_metadata(instrument, fundamentals)
                currencies.add(fundamentals.currency)
                db.add(
                    FundamentalsSnapshot(
                        instrument_id=instrument.id,
                        as_of=fundamentals.as_of,
                        payload=fundamentals.payload,
                        provider=provider.name,
                        fetched_at=utcnow(),
                    )
                )
                result["fundamentals"] += 1
            else:
                warnings.append(f"{instrument.ticker}: fundamentals unavailable.")
            db.commit()
            succeeded += 1
        except ProviderError as exc:
            db.rollback()
            warnings.append(str(exc))
            logger.warning(
                "Market data refresh failed",
                extra={"provider": provider.name},
            )
        except Exception as exc:  # defensive: one bad ticker should not sink the refresh
            db.rollback()
            warnings.append(f"{instrument.ticker}: refresh failed ({exc}).")
            logger.exception("Unexpected market-data refresh error")
        time.sleep(0.15)
    if succeeded:
        status.last_success = utcnow()
    if succeeded < attempted:
        status.last_error = warnings[-1][:500] if warnings else "Some instruments failed"
    else:
        status.last_error = None
    db.commit()

    if include_fx and currencies:
        fx_result = refresh_fx(db, currencies)
        result["fx_updated"] = fx_result.get("updated", 0)
        fx_warnings = fx_result.get("warnings", [])
        if isinstance(fx_warnings, list):
            warnings.extend(str(item) for item in fx_warnings)
    try:
        health_count, health_warnings = recompute_health(db)
        result["health_scores"] = health_count
        warnings.extend(health_warnings)
    except Exception as exc:
        warnings.append(f"Health scores could not be recomputed: {exc}")
    result["finished_at"] = utcnow().isoformat()
    if succeeded == 0 and instruments:
        result["status"] = "failed"
    elif succeeded < len(instruments):
        result["status"] = "partial"
    return result


def refresh_for_import_if_configured(db: Session) -> dict[str, Any]:
    """Best-effort refresh after an import, never raising into the import commit."""
    settings = get_user_settings(db)
    if settings.providers.market_data == "fake":
        return {"status": "skipped", "warnings": []}
    return refresh_market_data(db)


def account_currency(db: Session) -> str:
    account = db.scalar(select(Account).order_by(Account.id).limit(1))
    return account.base_currency if account else "NOK"


def latest_price(db: Session, instrument_id: int, cutoff: date | None = None) -> Price | None:
    query = select(Price).where(Price.instrument_id == instrument_id)
    if cutoff:
        query = query.where(Price.date <= cutoff)
    return db.scalar(query.order_by(Price.date.desc()).limit(1))
