"""Typed settings persistence and account helpers."""

from __future__ import annotations

import copy
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Account, Setting
from app.settings_schema import UserSettings

SETTINGS_KEY = "user_settings"


def _deep_merge(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    merged = copy.deepcopy(base)
    for key, value in patch.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def get_user_settings(db: Session) -> UserSettings:
    row = db.get(Setting, SETTINGS_KEY)
    if row is None:
        settings = UserSettings()
        row = Setting(key=SETTINGS_KEY, value=settings.model_dump(mode="json"))
        db.add(row)
        db.commit()
        return settings
    return UserSettings.model_validate(row.value)


def save_user_settings(db: Session, settings: UserSettings) -> UserSettings:
    row = db.get(Setting, SETTINGS_KEY)
    payload = settings.model_dump(mode="json")
    if row is None:
        db.add(Setting(key=SETTINGS_KEY, value=payload))
    else:
        row.value = payload
    db.commit()
    return settings


def update_user_settings(db: Session, patch: dict[str, Any]) -> UserSettings:
    current = get_user_settings(db)
    base = current.model_dump(mode="json")
    merged = _deep_merge(base, patch)
    # Touching any fee-schedule field is an explicit acknowledgement of the schedule.
    if "fee_schedule" in patch and "entered_by_user" not in patch.get("fee_schedule", {}):
        merged["fee_schedule"]["entered_by_user"] = True
    settings = UserSettings.model_validate(merged)
    return save_user_settings(db, settings)


def default_settings_for_new_user(db: Session) -> UserSettings:
    settings = get_user_settings(db)
    account = db.scalar(select(Account).order_by(Account.id).limit(1))
    if account and settings.active_account_id is None:
        settings.active_account_id = account.id
        save_user_settings(db, settings)
    return settings


def get_active_account(db: Session, settings: UserSettings) -> Account | None:
    if settings.active_account_id is not None:
        account = db.get(Account, settings.active_account_id)
        if account is not None:
            return account
    return db.scalar(
        select(Account).where(Account.archived.is_(False)).order_by(Account.id).limit(1)
    )
