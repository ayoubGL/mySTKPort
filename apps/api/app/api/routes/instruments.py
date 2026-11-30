"""Instrument lookup for resolution, watchlists and manual entry."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.schemas import InstrumentMatchOut
from app.db import get_db
from app.models import Instrument, InstrumentAlias

router = APIRouter(prefix="/instruments", tags=["instruments"])


@router.get("/search", response_model=list[InstrumentMatchOut])
def search_instruments(
    q: str = Query(min_length=1, max_length=80),
    limit: int = Query(default=12, ge=1, le=50),
    db: Session = Depends(get_db),
) -> list[InstrumentMatchOut]:
    pattern = f"%{q.strip()}%"
    rows = db.scalars(
        select(Instrument)
        .outerjoin(InstrumentAlias, InstrumentAlias.instrument_id == Instrument.id)
        .where(
            or_(
                Instrument.ticker.ilike(pattern),
                Instrument.name.ilike(pattern),
                Instrument.isin.ilike(pattern),
                InstrumentAlias.alias.ilike(pattern),
            ),
            Instrument.active.is_(True),
        )
        .distinct()
        .order_by(Instrument.ticker)
        .limit(limit)
    ).all()
    return [
        InstrumentMatchOut(
            id=instrument.id,
            ticker=instrument.ticker,
            name=instrument.name,
            currency=instrument.currency,
            isin=instrument.isin,
        )
        for instrument in rows
    ]
