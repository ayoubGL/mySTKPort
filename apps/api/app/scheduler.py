"""Small in-process scheduler for daily refreshes and monthly snapshots."""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime, time
from typing import Any

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy import select

from app.config import Settings
from app.db import get_session_factory
from app.domain.enums import SnapshotKind
from app.models import Account, PortfolioSnapshot
from app.services.market_data_service import refresh_market_data
from app.services.settings_service import get_user_settings
from app.services.snapshot_service import create_event_snapshot

logger = logging.getLogger(__name__)
_scheduler: BackgroundScheduler | None = None


def _daily_refresh() -> None:
    settings = Settings()
    if settings.demo_mode:
        logger.info("Scheduled refresh skipped: demo mode is on")
        return
    session_factory = get_session_factory()
    with session_factory() as db:
        user = get_user_settings(db)
        if not user.providers.auto_refresh or user.providers.market_data == "fake":
            logger.info("Scheduled refresh skipped by local settings")
            return
        try:
            result = refresh_market_data(db)
            logger.info(
                "Scheduled market refresh finished",
                extra={
                    "provider": settings.market_data_provider,
                    "status": str(getattr(result, "status", "unknown")),
                },
            )
        except Exception:
            logger.exception("Scheduled market refresh failed; continuing")


def _monthly_snapshot() -> None:
    settings = Settings()
    if settings.demo_mode:
        logger.info("Scheduled monthly snapshot skipped: demo mode is on")
        return
    session_factory = get_session_factory()
    with session_factory() as db:
        if db.scalar(select(Account.id).limit(1)) is None:
            return
        now = datetime.now(UTC)
        month_start = datetime.combine(date(now.year, now.month, 1), time.min, tzinfo=UTC)
        existing = db.scalar(
            select(PortfolioSnapshot.id)
            .where(
                PortfolioSnapshot.kind == SnapshotKind.MONTHLY.value,
                PortfolioSnapshot.as_of >= month_start,
            )
            .limit(1)
        )
        if existing is not None:
            logger.info("Scheduled monthly snapshot already exists for this month")
            return
        try:
            snapshot = create_event_snapshot(db, kind=SnapshotKind.MONTHLY)
            logger.info(
                "Scheduled monthly snapshot created",
                extra={"path": f"snapshot:{snapshot.id}"},
            )
        except Exception:
            logger.exception("Scheduled monthly snapshot failed; continuing")


def start_scheduler(settings: Settings) -> BackgroundScheduler | None:
    global _scheduler
    if settings.app_env == "test":
        return None
    if _scheduler is not None and _scheduler.running:
        return _scheduler
    try:
        scheduler = BackgroundScheduler(timezone=settings.timezone, daemon=True)
        scheduler.add_job(
            _daily_refresh,
            trigger=CronTrigger(
                day_of_week="mon-fri",
                hour=settings.refresh_hour,
                minute=settings.refresh_minute,
                timezone=settings.timezone,
            ),
            id="daily_market_refresh",
            replace_existing=True,
            coalesce=True,
            max_instances=1,
            misfire_grace_time=3600,
        )
        scheduler.add_job(
            _monthly_snapshot,
            trigger=CronTrigger(
                day=1,
                hour=6,
                minute=5,
                timezone=settings.timezone,
            ),
            id="monthly_snapshot",
            replace_existing=True,
            coalesce=True,
            max_instances=1,
            misfire_grace_time=86_400,
        )
        scheduler.start()
        _scheduler = scheduler
        logger.info("Scheduler started")
        return scheduler
    except Exception:
        logger.exception("Scheduler could not start; the app remains available")
        return None


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        try:
            _scheduler.shutdown(wait=False)
        except Exception:
            logger.exception("Scheduler shutdown failed")
        _scheduler = None


def scheduler_status() -> dict[str, Any]:
    if _scheduler is None or not _scheduler.running:
        return {"running": False, "jobs": []}
    jobs = []
    for job in _scheduler.get_jobs():
        jobs.append(
            {
                "id": job.id,
                "next_run": job.next_run_time.isoformat() if job.next_run_time else None,
            }
        )
    return {"running": True, "jobs": jobs}


__all__ = ["scheduler_status", "start_scheduler", "stop_scheduler"]
