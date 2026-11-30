"""Local backup listing, creation, and guarded restore."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services.backup_service import (
    BackupFile,
    BackupProblem,
    create_backup,
    list_backups,
    restore_backup,
)

router = APIRouter(prefix="/backups", tags=["backups"])


class BackupFileOut(BaseModel):
    filename: str
    size_bytes: int
    modified_at: str
    kind: str


class RestoreRequest(BaseModel):
    filename: str
    confirm: bool = False


@router.get("", response_model=list[BackupFileOut])
def backups() -> list[BackupFile]:
    return list_backups()


@router.post("", response_model=BackupFileOut, status_code=201)
def make_backup() -> BackupFile:
    try:
        return create_backup()
    except BackupProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/restore")
def restore(payload: RestoreRequest) -> dict[str, str]:
    if not payload.confirm:
        raise HTTPException(
            status_code=409,
            detail="Restore replaces all local data. Send confirm=true after reviewing the backup.",
        )
    try:
        return restore_backup(payload.filename)
    except BackupProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
