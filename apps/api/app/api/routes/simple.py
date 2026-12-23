"""Simple-mode routes: stock ideas and the personal money tracker."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Instrument, WatchlistItem
from app.services import advisor_service, budget_service, ideas_service, money_service
from app.services.market_data_service import refresh_market_data

router = APIRouter(tags=["simple"])


def _guess_currency(ticker: str) -> str:
    suffix = ticker.rsplit(".", 1)[-1].upper() if "." in ticker else ""
    return {
        "OL": "NOK",
        "ST": "SEK",
        "CO": "DKK",
        "HE": "EUR",
        "IR": "NOK",
        "L": "GBP",
        "DE": "EUR",
        "PA": "EUR",
        "AS": "EUR",
    }.get(suffix, "USD" if not suffix else "NOK")


class TrackIn(BaseModel):
    ticker: str = Field(min_length=1, max_length=32)
    name: str | None = Field(default=None, max_length=200)


@router.get("/ideas")
def ideas(db: Session = Depends(get_db)) -> dict[str, Any]:
    ideas_service.ensure_universe(db)
    return ideas_service.build_ideas(db)


@router.post("/ideas/refresh")
def refresh_ideas(db: Session = Depends(get_db)) -> dict[str, Any]:
    ideas_service.ensure_universe(db)
    result = refresh_market_data(db)
    return {"refresh": result, **ideas_service.build_ideas(db)}


@router.get("/ideas/search")
def search(
    q: str = Query(min_length=1, max_length=80), db: Session = Depends(get_db)
) -> list[dict[str, Any]]:
    return ideas_service.search_market(db, q.strip())


@router.post("/ideas/track")
def track(payload: TrackIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    ticker = payload.ticker.strip().upper()
    instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
    if instrument is None:
        instrument = Instrument(
            ticker=ticker,
            name=(payload.name or ticker).strip(),
            currency=_guess_currency(ticker),
            exchange=ticker.rsplit(".", 1)[-1] if "." in ticker else "",
            dividend_policy_flag="UNKNOWN",
            is_etf=False,
            active=True,
        )
        db.add(instrument)
        db.flush()
    if db.scalar(select(WatchlistItem).where(WatchlistItem.instrument_id == instrument.id)) is None:
        db.add(WatchlistItem(instrument_id=instrument.id))
    db.commit()
    result = refresh_market_data(db, instrument_ids={instrument.id}, include_fx=True)
    data = ideas_service.build_ideas(db)
    idea = next((item for item in data["ideas"] if item["ticker"] == ticker), None)
    return {"idea": idea, "warnings": result.get("warnings", []), **data}


@router.delete("/ideas/{watchlist_id}")
def untrack(watchlist_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    item = db.get(WatchlistItem, watchlist_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Not on your list.")
    db.delete(item)
    db.commit()
    return ideas_service.build_ideas(db)


def _money(call: Any) -> dict[str, Any]:
    try:
        result: dict[str, Any] = call()
        return result
    except money_service.MoneyProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/money")
def money(db: Session = Depends(get_db)) -> dict[str, Any]:
    return money_service.build_money(db)


@router.put("/money/month")
def save_month(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _money(lambda: money_service.save_month(db, payload))


@router.delete("/money/month/{month}")
def delete_month(month: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return _money(lambda: money_service.delete_month(db, month))


@router.put("/money/profile")
def save_profile(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _money(lambda: money_service.save_profile(db, payload))


@router.put("/money/goal")
def save_goal(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _money(lambda: money_service.save_goal(db, payload))


@router.delete("/money/goal/{goal_id}")
def delete_goal(goal_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return _money(lambda: money_service.delete_goal(db, goal_id))


def _budget(call: Any) -> dict[str, Any]:
    try:
        result: dict[str, Any] = call()
        return result
    except budget_service.BudgetProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/budget")
def budget(db: Session = Depends(get_db)) -> dict[str, Any]:
    return budget_service.build_budget(db)


@router.put("/budget/category")
def save_category(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.save_category(db, payload))


@router.delete("/budget/category/{category_id}")
def delete_category(category_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.delete_category(db, category_id))


@router.put("/budget/goal")
def save_budget_goal(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.save_goal(db, payload))


@router.delete("/budget/goal/{goal_id}")
def delete_budget_goal(
    goal_id: str, with_categories: bool = Query(default=False), db: Session = Depends(get_db)
) -> dict[str, Any]:
    return _budget(lambda: budget_service.delete_goal(db, goal_id, with_categories))


@router.post("/budget/goal/{goal_id}/add")
def add_to_budget_goal(
    goal_id: str, payload: dict[str, Any], db: Session = Depends(get_db)
) -> dict[str, Any]:
    return _budget(lambda: budget_service.add_to_goal(db, goal_id, payload))


@router.put("/budget/payday")
def set_payday(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.set_payday(db, payload))


@router.put("/budget/cell")
def set_cell(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.set_cell(db, payload))


@router.put("/budget/month")
def set_month(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.set_month(db, payload))


@router.put("/budget/import")
def import_grid(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.import_grid(db, payload))


@router.put("/budget/checkpoint")
def set_checkpoint(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.set_checkpoint(db, payload))


@router.delete("/budget/checkpoint")
def clear_checkpoint(db: Session = Depends(get_db)) -> dict[str, Any]:
    return _budget(lambda: budget_service.clear_checkpoint(db))


@router.get("/advisor")
def advisor(db: Session = Depends(get_db)) -> dict[str, Any]:
    return advisor_service.build_advisor(db)


@router.post("/advisor/note")
def advisor_note(db: Session = Depends(get_db)) -> dict[str, Any]:
    return advisor_service.generate_note(db)
