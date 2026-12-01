"""Portfolio import routes: preview, remap, resolve, commit, undo, profiles."""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.api.schemas import (
    ImportBatchOut,
    ImportCommitOut,
    ImportCommitRequest,
    ImportPreviewOut,
    ImportProfileCreate,
    ImportProfileOut,
    ImportRemapRequest,
    ImportUndoOut,
    ResolveImportRowRequest,
)
from app.db import get_db
from app.services import nordnet_import_service as nordnet
from app.services.import_service import (
    ImportProblem,
    commit_import,
    create_preview,
    create_profile,
    list_batches,
    list_profiles,
    remap_preview,
    resolve_rows,
    undo_import,
)

router = APIRouter(prefix="/imports", tags=["imports"])


def _raise(exc: ImportProblem) -> None:
    raise HTTPException(
        status_code=exc.status_code,
        detail={
            "message": exc.message,
            "preview": exc.preview.model_dump() if exc.preview else None,
        },
    )


@router.get("", response_model=list[ImportBatchOut])
def imports(db: Session = Depends(get_db)) -> list[ImportBatchOut]:
    return list_batches(db)


@router.post("/nordnet/preview")
async def nordnet_preview(
    file: UploadFile = File(...), db: Session = Depends(get_db)
) -> dict[str, object]:
    """Check a Nordnet transactions export against Nordnet's own balances."""
    data = await file.read(8 * 1024 * 1024 + 1)
    try:
        return nordnet.preview(db, data, file.filename or "nordnet.csv")
    except nordnet.NordnetImportProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/nordnet/commit")
async def nordnet_commit(
    file: UploadFile = File(...),
    replace_manual: bool = Form(default=False),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Add the new rows of a Nordnet export (rows seen before are skipped)."""
    data = await file.read(8 * 1024 * 1024 + 1)
    try:
        return nordnet.commit(
            db, data, file.filename or "nordnet.csv", replace_manual=replace_manual
        )
    except nordnet.NordnetImportProblem as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@router.post("/preview", response_model=ImportPreviewOut)
async def preview_import(
    file: UploadFile = File(...),
    account_id: int | None = Form(default=None),
    db: Session = Depends(get_db),
) -> ImportPreviewOut:
    data = await file.read(8 * 1024 * 1024 + 1)
    filename = file.filename or "upload"
    try:
        return create_preview(db, data=data, filename=filename, account_id=account_id)
    except ImportProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.get("/{batch_id}/preview", response_model=ImportPreviewOut)
def get_preview(batch_id: int, db: Session = Depends(get_db)) -> ImportPreviewOut:
    from app.models import ImportBatch
    from app.services.import_service import build_preview

    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise HTTPException(status_code=404, detail="Import preview not found")
    try:
        return build_preview(db, batch)
    except ImportProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.post("/{batch_id}/remap", response_model=ImportPreviewOut)
def remap(
    batch_id: int, payload: ImportRemapRequest, db: Session = Depends(get_db)
) -> ImportPreviewOut:
    try:
        return remap_preview(
            db,
            batch_id,
            mapping=payload.mapping,
            decimal_separator=payload.decimal_separator,
            date_format=payload.date_format,
            save_profile_name=payload.save_profile_name,
        )
    except ImportProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.post("/{batch_id}/resolve", response_model=ImportPreviewOut)
def resolve(
    batch_id: int,
    payload: ResolveImportRowRequest,
    db: Session = Depends(get_db),
) -> ImportPreviewOut:
    try:
        return resolve_rows(db, batch_id, payload)
    except ImportProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.post("/{batch_id}/commit", response_model=ImportCommitOut)
def commit(
    batch_id: int, payload: ImportCommitRequest, db: Session = Depends(get_db)
) -> ImportCommitOut:
    try:
        return commit_import(
            db,
            batch_id,
            account_id=payload.account_id,
            skip_invalid=payload.skip_invalid,
        )
    except ImportProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.post("/{batch_id}/undo", response_model=ImportUndoOut)
def undo(batch_id: int, db: Session = Depends(get_db)) -> ImportUndoOut:
    try:
        result = undo_import(db, batch_id)
        return ImportUndoOut(**result)
    except ImportProblem as exc:
        _raise(exc)
    raise AssertionError("unreachable")


@router.get("/profiles", response_model=list[ImportProfileOut])
def profiles(db: Session = Depends(get_db)) -> list[ImportProfileOut]:
    return list_profiles(db)


@router.post("/profiles", response_model=ImportProfileOut)
def save_profile(payload: ImportProfileCreate, db: Session = Depends(get_db)) -> ImportProfileOut:
    return create_profile(db, payload)
