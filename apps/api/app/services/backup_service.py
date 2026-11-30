"""Local SQLite backups and guarded restore.

Backups stay in the private local data directory. Restore is deliberately conservative:
the selected file must be a Dividend Compass backup with a valid SQLite header, integrity
check and expected schema; a safety copy is written before the live file is replaced.
"""

from __future__ import annotations

import shutil
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from app.config import DATA_DIR, Settings, get_settings
from app.db import get_engine

BACKUP_PREFIX = "dividend-compass-"
REQUIRED_TABLES = {"accounts", "instruments", "transactions", "portfolio_snapshots"}


class BackupProblem(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        self.message = message
        self.status_code = status_code
        super().__init__(message)


@dataclass
class BackupFile:
    filename: str
    size_bytes: int
    modified_at: str
    kind: str


def _settings() -> Settings:
    return get_settings()


def backup_dir() -> Path:
    path = DATA_DIR / "backups"
    path.mkdir(parents=True, exist_ok=True)
    return path


def database_path() -> Path:
    url = _settings().effective_database_url
    if not url.startswith("sqlite:///"):
        raise BackupProblem("Backups are only supported for the local SQLite database.")
    return Path(url.removeprefix("sqlite:///"))


def _file_info(path: Path) -> BackupFile:
    stat = path.stat()
    name = path.name
    if "before-seed" in name:
        kind = "pre-seed"
    elif "before-restore" in name:
        kind = "pre-restore"
    else:
        kind = "manual"
    return BackupFile(
        filename=name,
        size_bytes=stat.st_size,
        modified_at=datetime.fromtimestamp(stat.st_mtime, UTC).isoformat(),
        kind=kind,
    )


def list_backups() -> list[BackupFile]:
    directory = backup_dir()
    rows = sorted(
        (path for path in directory.glob(f"{BACKUP_PREFIX}*.db") if path.is_file()),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    return [_file_info(path) for path in rows]


def _copy_database(source: Path, destination: Path) -> None:
    if not source.exists():
        raise BackupProblem("There is no local database to back up yet.", status_code=404)
    with sqlite3.connect(source) as src, sqlite3.connect(destination) as dst:
        src.backup(dst)


def create_backup() -> BackupFile:
    directory = backup_dir()
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    target = directory / f"{BACKUP_PREFIX}{stamp}.db"
    _copy_database(database_path(), target)
    _apply_retention()
    return _file_info(target)


def _apply_retention() -> None:
    settings = _settings()
    directory = backup_dir()
    rows = sorted(
        (path for path in directory.glob(f"{BACKUP_PREFIX}*.db") if path.is_file()),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    for old in rows[settings.backup_keep :]:
        old.unlink(missing_ok=True)


def _resolve_backup(filename: str) -> Path:
    name = Path(filename).name
    if name != filename or not name.startswith(BACKUP_PREFIX) or not name.endswith(".db"):
        raise BackupProblem("Choose a Dividend Compass backup file.", status_code=400)
    path = (backup_dir() / name).resolve()
    directory = backup_dir().resolve()
    if directory not in path.parents or not path.is_file():
        raise BackupProblem("Backup not found.", status_code=404)
    return path


def _validate_backup(path: Path) -> None:
    try:
        with sqlite3.connect(f"file:{path}?mode=ro", uri=True) as conn:
            integrity = conn.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise BackupProblem("That file is not a healthy SQLite database.")
            tables = {
                str(row[0])
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
    except sqlite3.DatabaseError as exc:
        raise BackupProblem(f"That file could not be read as a backup: {exc}") from exc
    missing = REQUIRED_TABLES - tables
    if missing:
        raise BackupProblem(
            "That backup is missing expected local tables: " + ", ".join(sorted(missing))
        )


def restore_backup(filename: str) -> dict[str, str]:
    source = _resolve_backup(filename)
    _validate_backup(source)
    live = database_path()
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    safety = backup_dir() / f"{BACKUP_PREFIX}before-restore-{stamp}.db"

    # Copy first, then release every pooled database connection before replacing files.
    _copy_database(live, safety)
    get_engine().dispose()
    try:
        for suffix in ("-wal", "-shm"):
            Path(f"{live}{suffix}").unlink(missing_ok=True)
        shutil.copy2(source, live)
        _validate_backup(live)
    except Exception:
        # Best-effort rollback to the safety copy.
        try:
            get_engine().dispose()
            shutil.copy2(safety, live)
            for suffix in ("-wal", "-shm"):
                Path(f"{live}{suffix}").unlink(missing_ok=True)
        except Exception:
            pass
        raise
    return {
        "restored": source.name,
        "safety_backup": safety.name,
        "message": (
            "Local database restored. Reload the app; a restart is recommended so every "
            "provider and background job starts from the restored settings."
        ),
        "restart_recommended": "true",
    }


__all__ = [
    "BackupFile",
    "BackupProblem",
    "backup_dir",
    "create_backup",
    "database_path",
    "list_backups",
    "restore_backup",
]
