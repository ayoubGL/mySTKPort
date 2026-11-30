"""Database engine, types, and session helpers."""

from __future__ import annotations

import logging
from collections.abc import Generator
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, MetaData, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.types import String, TypeDecorator

from app.config import ROOT_DIR, Settings, get_settings

logger = logging.getLogger(__name__)

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class DecimalString(TypeDecorator[Decimal]):
    """Store exact base-10 decimals as strings; SQLite NUMERIC would round-trip floats."""

    impl = String
    cache_ok = True

    def __init__(self, length: int = 40) -> None:
        super().__init__(length=length)

    def process_bind_param(self, value: Any, dialect: Any) -> str | None:
        if value is None:
            return None
        if isinstance(value, Decimal):
            return format(value.normalize(), "f")
        return format(Decimal(str(value)).normalize(), "f")

    def process_result_value(self, value: Any, dialect: Any) -> Decimal | None:
        if value is None:
            return None
        return Decimal(str(value))


def utcnow() -> datetime:
    return datetime.now(UTC)


_engine: Engine | None = None
_SessionLocal: sessionmaker[Session] | None = None


def make_engine(settings: Settings | None = None) -> Engine:
    settings = settings or get_settings()
    url = settings.effective_database_url
    if url.startswith("sqlite:///"):
        Path(url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        url,
        connect_args={"check_same_thread": False} if url.startswith("sqlite") else {},
        pool_pre_ping=True,
    )

    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection: Any, _record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.close()

    return engine


def get_engine(settings: Settings | None = None) -> Engine:
    global _engine
    if _engine is None:
        _engine = make_engine(settings)
    return _engine


def get_session_factory(engine: Engine | None = None) -> sessionmaker[Session]:
    global _SessionLocal
    if engine is not None:
        return sessionmaker(bind=engine, expire_on_commit=False, autoflush=False)
    if _SessionLocal is None:
        _SessionLocal = sessionmaker(bind=get_engine(), expire_on_commit=False, autoflush=False)
    return _SessionLocal


def get_db() -> Generator[Session, None, None]:
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()


def reset_engine_for_tests(engine: Engine | None = None) -> None:
    """Tests can inject a fresh engine and session factory."""
    global _engine, _SessionLocal
    _engine = engine
    _SessionLocal = (
        sessionmaker(bind=engine, expire_on_commit=False, autoflush=False) if engine else None
    )


def run_migrations(settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    cfg = Config(str(ROOT_DIR / "apps" / "api" / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT_DIR / "apps" / "api" / "alembic"))
    cfg.set_main_option("sqlalchemy.url", settings.effective_database_url)
    command.upgrade(cfg, "head")


def has_fts5(engine: Engine) -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("CREATE VIRTUAL TABLE IF NOT EXISTS __fts_probe USING fts5(x)"))
            conn.execute(text("DROP TABLE IF EXISTS __fts_probe"))
            conn.commit()
        return True
    except Exception:  # pragma: no cover - depends on the local SQLite build
        logger.warning("SQLite build does not support FTS5; search falls back to LIKE")
        return False


def ensure_fts(engine: Engine) -> None:
    """Create FTS5 indexes and triggers; safe to call repeatedly."""
    if not has_fts5(engine):
        return
    statements = [
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS journal_fts USING fts5(
          title, body, tags, content='decisions_journal', content_rowid='id'
        )
        """,
        """
        CREATE TRIGGER IF NOT EXISTS journal_ai AFTER INSERT ON decisions_journal BEGIN
          INSERT INTO journal_fts(rowid, title, body, tags)
          VALUES (new.id, new.title, new.body, new.tags);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS journal_ad AFTER DELETE ON decisions_journal BEGIN
          INSERT INTO journal_fts(journal_fts, rowid, title, body, tags)
          VALUES ('delete', old.id, old.title, old.body, old.tags);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS journal_au AFTER UPDATE ON decisions_journal BEGIN
          INSERT INTO journal_fts(journal_fts, rowid, title, body, tags)
          VALUES ('delete', old.id, old.title, old.body, old.tags);
          INSERT INTO journal_fts(rowid, title, body, tags)
          VALUES (new.id, new.title, new.body, new.tags);
        END
        """,
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
          content, content='messages', content_rowid='id'
        )
        """,
        """
        CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
          INSERT INTO messages_fts(rowid, content) VALUES (new.id, new.content);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, content)
          VALUES ('delete', old.id, old.content);
        END
        """,
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS summaries_fts USING fts5(
          summary, content='conversation_summaries', content_rowid='id'
        )
        """,
        """
        CREATE TRIGGER IF NOT EXISTS summaries_ai AFTER INSERT ON conversation_summaries BEGIN
          INSERT INTO summaries_fts(rowid, summary) VALUES (new.id, new.summary);
        END
        """,
        """
        CREATE TRIGGER IF NOT EXISTS summaries_ad AFTER DELETE ON conversation_summaries BEGIN
          INSERT INTO summaries_fts(summaries_fts, rowid, summary)
          VALUES ('delete', old.id, old.summary);
        END
        """,
    ]
    with engine.begin() as conn:
        for statement in statements:
            conn.execute(text(statement))


def initialize_database(settings: Settings | None = None) -> None:
    settings = settings or get_settings()
    if settings.auto_migrate:
        run_migrations(settings)
    ensure_fts(get_engine(settings))
