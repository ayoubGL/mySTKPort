"""Portfolio read routes. Write/import routes live alongside in later milestones."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import PortfolioSummaryOut
from app.db import get_db
from app.models import Account
from app.services.portfolio_service import empty_portfolio_summary, load_portfolio_summary

router = APIRouter(tags=["portfolio"])


@router.get("/portfolio/summary", response_model=PortfolioSummaryOut)
def portfolio_summary(
    as_of: datetime | None = None,
    account_id: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
) -> PortfolioSummaryOut:
    if db.scalar(select(Account.id).limit(1)) is None:
        return empty_portfolio_summary(db)
    return load_portfolio_summary(db, as_of=as_of, account_id=account_id)
