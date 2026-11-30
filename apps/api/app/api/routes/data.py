"""Market-data refresh endpoint."""

from __future__ import annotations

import threading

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.schemas import DataRefreshOut
from app.db import get_db
from app.services.market_data_service import refresh_market_data

router = APIRouter(prefix="/data", tags=["data"])
_refresh_lock = threading.Lock()


@router.post("/refresh", response_model=DataRefreshOut)
def refresh(db: Session = Depends(get_db)) -> DataRefreshOut:
    if not _refresh_lock.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="A market-data refresh is already running")
    try:
        result = refresh_market_data(db)
        return DataRefreshOut.model_validate(result)
    finally:
        _refresh_lock.release()
