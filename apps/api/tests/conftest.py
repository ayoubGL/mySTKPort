"""Test fixtures. Every test gets an isolated SQLite database; no network is used."""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import Engine
from sqlalchemy.orm import Session

os.environ["APP_ENV"] = "test"
os.environ["DEMO_MODE"] = "true"
os.environ["DEMO_ASSISTANT"] = "true"
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["LLM_MODEL"] = "claude-opus-5"

from app.config import Settings, get_settings
from app.db import (
    Base,
    ensure_fts,
    get_session_factory,
    make_engine,
    reset_engine_for_tests,
)
from app.services.demo_seed import seed_demo


@pytest.fixture(autouse=True)
def isolated_settings(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Iterator[None]:
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("DEMO_MODE", "true")
    monkeypatch.setenv("DEMO_ASSISTANT", "true")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("LLM_MODEL", "claude-opus-5")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'test.db'}")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture()
def seeded_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Session]:
    database_url = f"sqlite:///{tmp_path / 'fixture.db'}"
    monkeypatch.setenv("DATABASE_URL", database_url)
    get_settings.cache_clear()
    settings = Settings(
        _env_file=None,
        app_env="test",
        demo_mode=True,
        demo_assistant=True,
        anthropic_api_key="",
        llm_model="claude-opus-5",
        database_url=database_url,
    )
    engine = make_engine(settings)
    reset_engine_for_tests(engine)
    Base.metadata.create_all(engine)
    ensure_fts(engine)
    SessionLocal = get_session_factory()
    with SessionLocal() as db:
        result = seed_demo(db, reset=True)
        assert result.seeded
        yield db
    reset_engine_for_tests(None)
    engine.dispose()


@pytest.fixture()
def engine(seeded_db: Session) -> Engine:
    return seeded_db.get_bind()
