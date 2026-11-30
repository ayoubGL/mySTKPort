"""Account management routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import AccountCreate, AccountOut, AccountUpdate
from app.db import get_db
from app.models import Account
from app.services.settings_service import get_user_settings, save_user_settings

router = APIRouter(tags=["accounts"])


@router.get("/accounts", response_model=list[AccountOut])
def list_accounts(db: Session = Depends(get_db)) -> list[Account]:
    return list(db.scalars(select(Account).order_by(Account.id)).all())


@router.post("/accounts", response_model=AccountOut, status_code=status.HTTP_201_CREATED)
def create_account(payload: AccountCreate, db: Session = Depends(get_db)) -> Account:
    account = Account(
        name=payload.name,
        type=payload.type,
        base_currency=payload.base_currency,
        is_demo=False,
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    settings = get_user_settings(db)
    if settings.active_account_id is None:
        settings.active_account_id = account.id
        save_user_settings(db, settings)
    return account


@router.patch("/accounts/{account_id}", response_model=AccountOut)
def update_account(
    account_id: int, payload: AccountUpdate, db: Session = Depends(get_db)
) -> Account:
    account = db.get(Account, account_id)
    if account is None:
        raise HTTPException(status_code=404, detail="Account not found")
    if payload.name is not None:
        account.name = payload.name
    if payload.archived is not None:
        account.archived = payload.archived
        settings = get_user_settings(db)
        if settings.active_account_id == account.id and payload.archived:
            replacement = db.scalar(
                select(Account.id)
                .where(Account.archived.is_(False), Account.id != account.id)
                .limit(1)
            )
            settings.active_account_id = replacement
            save_user_settings(db, settings)
    db.commit()
    db.refresh(account)
    return account
