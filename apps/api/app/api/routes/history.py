"""History, time-travel and suggestion outcome scorecard routes."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import (
    HistoryOverviewOut,
    HistoryScorecardOut,
    HistorySnapshotsOut,
    HistorySummaryOut,
)
from app.db import get_db
from app.services.history_service import (
    build_history_overview,
    build_scorecard,
    history_summary,
    list_snapshots,
)

router = APIRouter(prefix="/history", tags=["history"])


@router.get("/overview", response_model=HistoryOverviewOut)
def overview(
    snapshot_limit: int = Query(default=120, ge=1, le=500),
    db: Session = Depends(get_db),
) -> HistoryOverviewOut:
    return build_history_overview(db, snapshot_limit=snapshot_limit)


@router.get("/snapshots", response_model=HistorySnapshotsOut)
def snapshots(
    limit: int = Query(default=100, ge=1, le=500),
    kind: str | None = Query(default=None, pattern="^(EVENT|MONTHLY)$"),
    db: Session = Depends(get_db),
) -> HistorySnapshotsOut:
    return list_snapshots(db, limit=limit, kind=kind)


@router.get("/summary", response_model=HistorySummaryOut)
def summary(
    as_of: date = Query(description="ISO date to reconstruct"),
    db: Session = Depends(get_db),
) -> HistorySummaryOut:
    try:
        return history_summary(db, as_of)
    except Exception as exc:
        raise HTTPException(
            status_code=422, detail=f"Could not reconstruct that date: {exc}"
        ) from exc


@router.get("/scorecard", response_model=list[HistoryScorecardOut])
def scorecard(
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[HistoryScorecardOut]:
    return build_scorecard(db, limit=limit)
