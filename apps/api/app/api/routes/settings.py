"""User settings routes."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Account
from app.services.settings_service import get_user_settings, update_user_settings
from app.settings_schema import UserSettings

router = APIRouter(tags=["settings"])


@router.get("/settings")
def get_settings_endpoint(db: Session = Depends(get_db)) -> UserSettings:
    return get_user_settings(db)


@router.patch("/settings")
def patch_settings_endpoint(payload: dict[str, Any], db: Session = Depends(get_db)) -> UserSettings:
    if (
        "active_account_id" in payload
        and payload["active_account_id"] is not None
        and db.get(Account, payload["active_account_id"]) is None
    ):
        raise HTTPException(status_code=422, detail="Active account does not exist")
    try:
        updated = update_user_settings(db, payload)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail=[
                {
                    "loc": list(error["loc"]),
                    "msg": error["msg"],
                    "type": error["type"],
                }
                for error in exc.errors()
            ],
        ) from exc
    return updated
