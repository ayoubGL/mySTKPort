"""Decision journal and pinned rules routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import (
    JournalEntryCreate,
    JournalEntryOut,
    JournalEntryUpdate,
    PinnedFactCreate,
    PinnedFactOut,
    PinnedFactUpdate,
)
from app.db import get_db
from app.services.journal_service import (
    JournalProblem,
    create_entry,
    create_fact,
    delete_entry,
    delete_fact,
    list_entries,
    list_facts,
    search_entries,
    update_entry,
    update_fact,
)

router = APIRouter(tags=["journal"])


@router.get("/journal", response_model=list[JournalEntryOut])
def journal(
    limit: int = Query(default=100, ge=1, le=500),
    tag: str | None = None,
    db: Session = Depends(get_db),
) -> list[JournalEntryOut]:
    return list_entries(db, limit=limit, tag=tag)


@router.get("/journal/search", response_model=list[JournalEntryOut])
def search(
    q: str = Query(min_length=2, max_length=200),
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[JournalEntryOut]:
    return search_entries(db, q, limit=limit)


@router.post("/journal", response_model=JournalEntryOut)
def add_entry(payload: JournalEntryCreate, db: Session = Depends(get_db)) -> JournalEntryOut:
    return create_entry(db, payload)


@router.patch("/journal/{entry_id}", response_model=JournalEntryOut)
def edit_entry(
    entry_id: int, payload: JournalEntryUpdate, db: Session = Depends(get_db)
) -> JournalEntryOut:
    try:
        return update_entry(db, entry_id, payload)
    except JournalProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.delete("/journal/{entry_id}")
def remove_entry(entry_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    try:
        return delete_entry(db, entry_id)
    except JournalProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.get("/pinned-facts", response_model=list[PinnedFactOut])
def facts(db: Session = Depends(get_db)) -> list[PinnedFactOut]:
    return list_facts(db)


@router.post("/pinned-facts", response_model=PinnedFactOut)
def add_fact(payload: PinnedFactCreate, db: Session = Depends(get_db)) -> PinnedFactOut:
    try:
        return create_fact(db, payload)
    except JournalProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.patch("/pinned-facts/{fact_id}", response_model=PinnedFactOut)
def edit_fact(
    fact_id: int, payload: PinnedFactUpdate, db: Session = Depends(get_db)
) -> PinnedFactOut:
    try:
        return update_fact(db, fact_id, payload)
    except JournalProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.delete("/pinned-facts/{fact_id}")
def remove_fact(fact_id: int, db: Session = Depends(get_db)) -> dict[str, object]:
    try:
        return delete_fact(db, fact_id)
    except JournalProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
