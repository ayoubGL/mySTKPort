"""HTTP contract tests against an isolated database."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from app.config import get_settings
from app.db import get_db
from app.main import create_app
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


@pytest.fixture()
def client(seeded_db: Session) -> Iterator[TestClient]:
    app = create_app()

    def override_db() -> Iterator[Session]:
        yield seeded_db

    app.dependency_overrides[get_db] = override_db
    http = TestClient(app)
    yield http
    http.close()
    app.dependency_overrides.clear()


def test_meta_and_core_reads(client: TestClient) -> None:
    meta = client.get("/api/meta")
    assert meta.status_code == 200
    payload = meta.json()
    assert payload["demo_mode"] is True
    assert payload["onboarding_completed"] is True
    assert payload["llm_model"] == "claude-opus-5"

    summary = client.get("/api/portfolio/summary")
    assert summary.status_code == 200
    body = summary.json()
    assert body["holdings_count"] >= 1
    assert body["demo_mode"] is True
    assert body["as_of"]

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"


def test_history_and_assistant_status(client: TestClient) -> None:
    history = client.get("/api/history/overview?snapshot_limit=5")
    assert history.status_code == 200
    body = history.json()
    assert len(body["snapshots"]) == 5
    assert body["pinned_facts"]
    assert any(item["status"] == "AVAILABLE" for s in body["scorecard"] for item in s["periods"])

    status = client.get("/api/assistant/status")
    assert status.status_code == 200
    data = status.json()
    assert data["configured"] is True
    assert data["demo_coach"] is True
    assert len(data["tools"]) == 11


def test_settings_patch_persists_and_validates(client: TestClient) -> None:
    response = client.patch(
        "/api/settings",
        json={"monthly_budget": "1250", "constraints": {"min_holdings": 9}},
    )
    assert response.status_code == 200
    assert response.json()["monthly_budget"] == "1250"
    assert response.json()["constraints"]["min_holdings"] == 9

    invalid = client.patch(
        "/api/settings",
        json={"constraints": {"max_stock_weight": "0.6", "max_sector_weight": "0.4"}},
    )
    assert invalid.status_code == 422


def test_time_travel_and_scorecard(client: TestClient) -> None:
    summary = client.get("/api/history/summary", params={"as_of": "2026-06-30"})
    assert summary.status_code == 200
    body = summary.json()
    assert body["requested_date"] == "2026-06-30"
    assert body["summary"]["holdings_count"] > 0
    assert body["nearest_snapshot"] is not None

    scorecard = client.get("/api/history/scorecard")
    assert scorecard.status_code == 200
    periods = [period for item in scorecard.json() for period in item["periods"]]
    assert any(period["status"] == "AVAILABLE" for period in periods)
    assert any(period["status"] == "PENDING" for period in periods)


def test_auth_password_gate(seeded_db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_PASSWORD", "correct-horse")
    get_settings.cache_clear()
    app = create_app()

    def override_db() -> Iterator[Session]:
        yield seeded_db

    app.dependency_overrides[get_db] = override_db
    http = TestClient(app)
    assert http.get("/api/meta").status_code == 401
    status = http.get("/api/auth/status").json()
    assert status["required"] is True
    assert status["unlocked"] is False
    wrong = http.post("/api/auth/login", json={"password": "nope"})
    assert wrong.status_code == 401
    ok = http.post("/api/auth/login", json={"password": "correct-horse"})
    assert ok.status_code == 200
    token = ok.json()["token"]
    assert token
    authorized = http.get("/api/meta", headers={"X-App-Password-Token": token})
    assert authorized.status_code == 200
    assert authorized.json()["demo_mode"] is True
    open_health = http.get("/api/health")
    assert open_health.status_code == 200
    http.close()
    app.dependency_overrides.clear()
    get_settings.cache_clear()


def test_backup_listing_and_confirmed_restore_guard(client: TestClient) -> None:
    listed = client.get("/api/backups")
    assert listed.status_code == 200
    assert isinstance(listed.json(), list)
    make = client.post("/api/backups")
    assert make.status_code == 201
    filename = make.json()["filename"]
    assert filename.endswith(".db")
    guard = client.post("/api/backups/restore", json={"filename": filename})
    assert guard.status_code == 409
    bad_name = client.post(
        "/api/backups/restore", json={"filename": "../etc/passwd", "confirm": True}
    )
    assert bad_name.status_code == 400
