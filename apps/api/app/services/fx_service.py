"""FX cache refresh and on-demand rate lookup against Norges Bank."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.fx import FxError, FxObservation, FxProvider, build_fx_provider
from app.db import utcnow
from app.models import FxRate, ProviderStatus
from app.services.settings_service import get_user_settings


def _status(db: Session, provider: str) -> ProviderStatus:
    row = db.scalar(select(ProviderStatus).where(ProviderStatus.provider == provider))
    if row is None:
        row = ProviderStatus(provider=provider, calls=0)
        db.add(row)
        db.flush()
    return row


def _provider(db: Session) -> FxProvider:
    settings = get_user_settings(db)
    return build_fx_provider(settings.providers.fx)


def _upsert_observations(db: Session, observations: list[FxObservation], provider: str) -> int:
    if not observations:
        return 0
    currencies = {o.base for o in observations}
    existing_rows = db.scalars(
        select(FxRate).where(
            FxRate.base.in_(currencies),
            FxRate.quote == "NOK",
            FxRate.date >= min(o.date for o in observations),
            FxRate.date <= max(o.date for o in observations),
        )
    ).all()
    existing = {(row.date, row.base): row for row in existing_rows}
    count = 0
    for observation in observations:
        row = existing.get((observation.date, observation.base))
        if row is None:
            db.add(
                FxRate(
                    date=observation.date,
                    base=observation.base,
                    quote="NOK",
                    rate=observation.rate,
                    provider=provider,
                    fetched_at=utcnow(),
                )
            )
            count += 1
        else:
            row.rate = observation.rate
            row.provider = provider
            row.fetched_at = utcnow()
    db.commit()
    return count


def refresh_fx(
    db: Session,
    currencies: set[str],
    *,
    start: date | None = None,
    end: date | None = None,
) -> dict[str, object]:
    currencies = {currency.upper() for currency in currencies if currency.upper() != "NOK"}
    if not currencies:
        return {"updated": 0, "warnings": []}
    provider = _provider(db)
    warning_messages: list[str] = []
    total = 0
    status = _status(db, provider.name)
    for currency in sorted(currencies):
        status.last_attempt = utcnow()
        status.calls += 1
        try:
            observations = provider.get_rates(
                currency,
                start or (date.today() - timedelta(days=730)),
                end or date.today(),
            )
            total += _upsert_observations(db, observations, provider.name)
            status.last_success = utcnow()
            status.last_error = None
        except FxError as exc:
            status.last_error = str(exc)[:500]
            warning_messages.append(f"{currency}: {exc}")
        db.commit()
    return {
        "provider": provider.name,
        "updated": total,
        "warnings": warning_messages,
    }


def ensure_fx_rate(db: Session, currency: str, on_date: date) -> Decimal | None:
    """Return a cached rate, fetching a short window from Norges Bank if needed."""
    currency = currency.upper()
    if currency == "NOK":
        return Decimal("1")
    cached = db.scalar(
        select(FxRate)
        .where(
            FxRate.base == currency,
            FxRate.quote == "NOK",
            FxRate.date <= on_date,
        )
        .order_by(FxRate.date.desc())
        .limit(1)
    )
    if cached is not None and (on_date - cached.date).days <= 7:
        return cached.rate
    provider = _provider(db)
    status = _status(db, provider.name)
    status.last_attempt = utcnow()
    status.calls += 1
    try:
        observations = provider.get_rates(
            currency,
            on_date - timedelta(days=14),
            on_date,
        )
        _upsert_observations(db, observations, provider.name)
        status.last_success = utcnow()
        status.last_error = None
    except FxError as exc:
        status.last_error = str(exc)[:500]
        db.commit()
        return cached.rate if cached is not None else None
    db.commit()
    latest = db.scalar(
        select(FxRate)
        .where(
            FxRate.base == currency,
            FxRate.quote == "NOK",
            FxRate.date <= on_date,
        )
        .order_by(FxRate.date.desc())
        .limit(1)
    )
    return latest.rate if latest is not None else None


def latest_fx_rate(db: Session, currency: str, on_date: date | None = None) -> Decimal:
    currency = currency.upper()
    if currency == "NOK":
        return Decimal("1")
    cutoff = on_date or date.today()
    row = db.scalar(
        select(FxRate)
        .where(FxRate.base == currency, FxRate.quote == "NOK", FxRate.date <= cutoff)
        .order_by(FxRate.date.desc())
        .limit(1)
    )
    if row is not None:
        return row.rate
    fetched = ensure_fx_rate(db, currency, cutoff)
    return fetched or Decimal("0")
