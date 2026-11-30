"""System, meta, and health routes."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.schemas import AccountOut, HealthOut, MetaOut, ProviderStatusOut
from app.config import get_settings
from app.db import get_db, get_engine, has_fts5
from app.models import Account, Price, ProviderStatus
from app.scheduler import scheduler_status
from app.services.settings_service import get_user_settings

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthOut)
def health(db: Session = Depends(get_db)) -> HealthOut:
    settings = get_settings()
    db.execute(text("SELECT 1"))
    fts = has_fts5(get_engine())
    return HealthOut(
        status="ok",
        database="ok",
        fts=fts,
        version=settings.app_version,
        time=datetime.now(UTC),
    )


@router.get("/meta", response_model=MetaOut)
def meta(db: Session = Depends(get_db)) -> MetaOut:
    settings = get_settings()
    user_settings = get_user_settings(db)
    return MetaOut(
        app_name=settings.app_name,
        version=settings.app_version,
        demo_mode=settings.demo_mode,
        onboarding_completed=user_settings.onboarding_completed,
        llm_configured=settings.llm_configured,
        llm_model=settings.llm_model,
        demo_assistant_available=settings.demo_assistant,
        api_time=datetime.now(UTC),
        base_currency=user_settings.base_currency,
        locale=user_settings.locale,
        database_fts=has_fts5(get_engine()),
    )


@router.get("/data/status")
def data_status(db: Session = Depends(get_db)) -> dict[str, object]:
    settings = get_settings()
    providers = [
        ProviderStatusOut(
            provider=row.provider,
            last_attempt=row.last_attempt,
            last_success=row.last_success,
            last_error=row.last_error,
            calls=row.calls,
        ).model_dump()
        for row in db.scalars(select(ProviderStatus).order_by(ProviderStatus.provider)).all()
    ]
    latest_price = db.scalar(select(func.max(Price.date)))
    accounts = [
        AccountOut.model_validate(account).model_dump()
        for account in db.scalars(select(Account).order_by(Account.id)).all()
    ]
    return {
        "demo_mode": settings.demo_mode or any(a["is_demo"] for a in accounts),
        "providers": providers,
        "latest_price_date": latest_price.isoformat() if latest_price else None,
        "market_data_provider": settings.market_data_provider,
        "fx_provider": settings.fx_provider,
        "llm_configured": settings.llm_configured,
        "scheduler": scheduler_status(),
        "accounts": accounts,
    }
