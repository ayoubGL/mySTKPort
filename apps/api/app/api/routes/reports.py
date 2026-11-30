"""Holding detail and dividend reporting routes."""

from __future__ import annotations

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import DividendEntryOut, DividendsPageOut, HoldingDetailOut
from app.db import get_db
from app.services.reporting_service import (
    build_dividends_page,
    dividend_calendar,
    get_holding_detail,
)

router = APIRouter(tags=["reports"])


@router.get("/portfolio/holdings/{ticker}", response_model=HoldingDetailOut)
def holding_detail(
    ticker: str,
    range: str = Query(default="2y", pattern="^(1m|3m|1y|2y|5y|all)$"),
    db: Session = Depends(get_db),
) -> HoldingDetailOut:
    detail = get_holding_detail(db, ticker, range_label=range)
    if detail is None:
        raise HTTPException(status_code=404, detail="Holding not found in the current portfolio")
    return detail


@router.get("/dividends", response_model=DividendsPageOut)
def dividends(db: Session = Depends(get_db)) -> DividendsPageOut:
    return build_dividends_page(db)


@router.get("/dividends/calendar", response_model=list[DividendEntryOut])
def calendar(
    from_date: date | None = Query(default=None, alias="from"),
    to_date: date | None = Query(default=None, alias="to"),
    db: Session = Depends(get_db),
) -> list[DividendEntryOut]:
    start = from_date or date.today().replace(day=1)
    end = to_date or (start + timedelta(days=365))
    if end < start:
        raise HTTPException(status_code=422, detail="The end date must be after the start date")
    if (end - start).days > 1200:
        raise HTTPException(status_code=422, detail="Calendar range is limited to 1,200 days")
    return dividend_calendar(db, start, end)
