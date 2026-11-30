"""Monthly plan generation and suggestion history."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import (
    FollowedUpdate,
    PlanRequest,
    SuggestionHistoryItemOut,
    SuggestionListOut,
    SuggestionOut,
)
from app.db import get_db
from app.services.plan_service import (
    generate_plan,
    list_suggestions,
    suggestion_history,
    update_followed,
)

router = APIRouter(prefix="/plan", tags=["plan"])


@router.post("/generate", response_model=SuggestionOut)
def generate(payload: PlanRequest | None = None, db: Session = Depends(get_db)) -> SuggestionOut:
    request = payload or PlanRequest()
    return generate_plan(
        db,
        budget_override=request.budget_nok,
        requested_cash=request.cash_nok,
        account_id=request.account_id,
    )


@router.get("/suggestions", response_model=SuggestionListOut)
def suggestions(
    limit: int = Query(default=30, ge=1, le=200),
    db: Session = Depends(get_db),
) -> SuggestionListOut:
    return list_suggestions(db, limit=limit)


@router.get("/suggestions/{suggestion_id}", response_model=SuggestionOut)
def suggestion(suggestion_id: int, db: Session = Depends(get_db)) -> SuggestionOut:
    from app.models import Suggestion

    row = db.get(Suggestion, suggestion_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Suggestion not found")
    from app.services.plan_service import _suggestion_out

    return _suggestion_out(row)


@router.put("/suggestions/{suggestion_id}/followed", response_model=SuggestionOut)
def followed(
    suggestion_id: int, payload: FollowedUpdate, db: Session = Depends(get_db)
) -> SuggestionOut:
    try:
        return update_followed(db, suggestion_id, payload.status, payload.notes)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail="Suggestion not found") from exc


@router.get("/history", response_model=list[SuggestionHistoryItemOut])
def history(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[SuggestionHistoryItemOut]:
    return suggestion_history(db, limit=limit)
