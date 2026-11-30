"""Small administrative CLI used by Makefile targets."""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import sys
from datetime import UTC, datetime
from pathlib import Path

from app.config import DATA_DIR, ROOT_DIR, get_settings
from app.db import get_session_factory, initialize_database, reset_engine_for_tests
from app.services.demo_seed import seed_demo


def _db_path() -> Path:
    settings = get_settings()
    return Path(settings.effective_database_url.removeprefix("sqlite:///"))


def _print(payload: object) -> None:
    print(json.dumps(payload, indent=2, default=str))


def command_seed(args: argparse.Namespace) -> int:
    if args.reset and not args.confirm:
        print("Refusing to wipe the database without --confirm.", file=sys.stderr)
        return 2
    settings = get_settings()
    if args.reset or args.if_empty:
        if args.reset and settings.app_env == "production":
            print("Refusing --reset in production. Unset APP_ENV or stop.", file=sys.stderr)
            return 2
        if args.reset and _db_path().exists():
            db_path = _db_path()
            backup_dir = DATA_DIR / "backups"
            backup_dir.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
            backup = backup_dir / f"dividend-compass-before-seed-{stamp}.db"
            shutil.copy2(db_path, backup)
            print(f"Backed up current database to {backup}")
    initialize_database(settings)
    Session = get_session_factory()
    with Session() as db:
        result = seed_demo(db, reset=args.reset, if_empty=args.if_empty)
    reset_engine_for_tests(None)
    _print(result.__dict__)
    return 0


def command_backup(_: argparse.Namespace) -> int:
    settings = get_settings()
    source = _db_path()
    if not source.exists():
        print("No database to back up yet.", file=sys.stderr)
        return 1
    backup_dir = DATA_DIR / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    target = backup_dir / f"dividend-compass-{stamp}.db"
    with sqlite3.connect(source) as src, sqlite3.connect(target) as dst:
        src.backup(dst)
    backups = sorted(backup_dir.glob("dividend-compass-*.db"), reverse=True)
    for old in backups[settings.backup_keep :]:
        old.unlink(missing_ok=True)
    _print({"backup": str(target), "kept": min(len(backups), settings.backup_keep)})
    return 0


def command_status(_: argparse.Namespace) -> int:
    settings = get_settings()
    _print(
        {
            "app": settings.app_name,
            "version": settings.app_version,
            "demo_mode": settings.demo_mode,
            "database": str(_db_path()),
            "root": str(ROOT_DIR),
            "llm_configured": settings.llm_configured,
        }
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="dividend-compass")
    sub = parser.add_subparsers(dest="command", required=True)
    seed_parser = sub.add_parser("seed", help="Seed the demo portfolio")
    seed_parser.add_argument("--reset", action="store_true", help="Replace all local data")
    seed_parser.add_argument("--if-empty", action="store_true", help="Only seed an empty DB")
    seed_parser.add_argument("--confirm", action="store_true", help="Confirm destructive seed")
    seed_parser.set_defaults(func=command_seed)
    backup_parser = sub.add_parser("backup", help="Back up the SQLite database")
    backup_parser.set_defaults(func=command_backup)
    status_parser = sub.add_parser("status", help="Show runtime configuration")
    status_parser.set_defaults(func=command_status)
    args = parser.parse_args(argv)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
