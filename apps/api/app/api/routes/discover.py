"""Watchlist and candidate screening routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.schemas import CandidateListOut, CandidateOut, WatchlistCreate
from app.db import get_db
from app.services.discover_service import (
    WatchlistProblem,
    add_watchlist_item,
    list_candidates,
    remove_watchlist_item,
)

router = APIRouter(tags=["discover"])


@router.get("/watchlist", response_model=CandidateListOut)
def watchlist(db: Session = Depends(get_db)) -> CandidateListOut:
    return list_candidates(db)


@router.post("/watchlist", response_model=CandidateOut)
def add_candidate(payload: WatchlistCreate, db: Session = Depends(get_db)) -> CandidateOut:
    try:
        return add_watchlist_item(db, payload)
    except WatchlistProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.delete("/watchlist/{watchlist_id}")
def remove_candidate(watchlist_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    try:
        return remove_watchlist_item(db, watchlist_id)
    except WatchlistProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
