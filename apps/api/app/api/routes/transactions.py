"""Manual transaction routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.schemas import (
    ManualTransactionCreate,
    ManualTransactionOut,
    TransactionListOut,
    TransactionOut,
    TransactionUpdate,
)
from app.db import get_db
from app.services.transaction_service import (
    TransactionProblem,
    create_manual_transaction,
    delete_manual_transaction,
    list_transactions,
    update_manual_transaction,
)

router = APIRouter(prefix="/transactions", tags=["transactions"])


def _raise(exc: TransactionProblem) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("", response_model=TransactionListOut)
def transactions(
    account_id: int | None = Query(default=None, ge=1),
    limit: int = Query(default=200, ge=1, le=1000),
    db: Session = Depends(get_db),
) -> TransactionListOut:
    return list_transactions(db, account_id=account_id, limit=limit)


@router.post("", response_model=ManualTransactionOut)
def create(payload: ManualTransactionCreate, db: Session = Depends(get_db)) -> ManualTransactionOut:
    try:
        return create_manual_transaction(db, payload)
    except TransactionProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.patch("/{transaction_id}", response_model=TransactionOut)
def update(
    transaction_id: int, payload: TransactionUpdate, db: Session = Depends(get_db)
) -> TransactionOut:
    try:
        return update_manual_transaction(db, transaction_id, payload)
    except TransactionProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.delete("/{transaction_id}")
def delete(transaction_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return delete_manual_transaction(db, transaction_id)
    except TransactionProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")
