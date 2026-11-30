"""Decision journal and pinned rules."""

from __future__ import annotations

import re
from datetime import date

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.api.schemas import (
    JournalEntryCreate,
    JournalEntryOut,
    JournalEntryUpdate,
    PinnedFactCreate,
    PinnedFactOut,
    PinnedFactUpdate,
)
from app.db import get_engine, has_fts5
from app.models import JournalEntry, PinnedFact


class JournalProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _tags(value: str) -> list[str]:
    return [tag.strip() for tag in value.split(",") if tag.strip()]


def _out(entry: JournalEntry) -> JournalEntryOut:
    return JournalEntryOut(
        id=entry.id,
        date=entry.date,
        title=entry.title,
        body=entry.body,
        tags=_tags(entry.tags),
        linked_suggestion_id=entry.linked_suggestion_id,
        created_at=entry.created_at,
        updated_at=entry.updated_at,
    )


def list_entries(db: Session, limit: int = 100, tag: str | None = None) -> list[JournalEntryOut]:
    query = select(JournalEntry).order_by(JournalEntry.date.desc(), JournalEntry.id.desc())
    if tag:
        query = query.where(JournalEntry.tags.ilike(f"%{tag}%"))
    return [_out(entry) for entry in db.scalars(query.limit(limit)).all()]


def create_entry(db: Session, payload: JournalEntryCreate) -> JournalEntryOut:
    entry = JournalEntry(
        date=payload.date or date.today(),
        title=payload.title,
        body=payload.body,
        tags=",".join(dict.fromkeys(tag.strip() for tag in payload.tags if tag.strip())),
        linked_suggestion_id=payload.linked_suggestion_id,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return _out(entry)


def update_entry(db: Session, entry_id: int, payload: JournalEntryUpdate) -> JournalEntryOut:
    entry = db.get(JournalEntry, entry_id)
    if entry is None:
        raise JournalProblem("Journal entry not found.", status_code=404)
    if payload.date is not None:
        entry.date = payload.date
    if payload.title is not None:
        entry.title = payload.title
    if payload.body is not None:
        entry.body = payload.body
    if payload.tags is not None:
        entry.tags = ",".join(dict.fromkeys(tag.strip() for tag in payload.tags if tag.strip()))
    if payload.linked_suggestion_id is not None:
        entry.linked_suggestion_id = payload.linked_suggestion_id
    db.commit()
    db.refresh(entry)
    return _out(entry)


def delete_entry(db: Session, entry_id: int) -> dict[str, object]:
    entry = db.get(JournalEntry, entry_id)
    if entry is None:
        raise JournalProblem("Journal entry not found.", status_code=404)
    db.delete(entry)
    db.commit()
    return {"deleted": 1, "entry_id": entry_id}


def search_entries(db: Session, query: str, limit: int = 30) -> list[JournalEntryOut]:
    tokens = [token for token in re.findall(r"[A-Za-z0-9æøåÆØÅ_-]+", query) if len(token) > 1]
    if not tokens:
        return []
    if has_fts5(get_engine()):
        match = " OR ".join(f'"{token}"*' for token in tokens[:8])
        try:
            rows = db.execute(
                text(
                    "SELECT id FROM journal_fts WHERE journal_fts MATCH :match "
                    "ORDER BY rank LIMIT :limit"
                ),
                {"match": match, "limit": limit},
            ).all()
            ids = [row[0] for row in rows]
            if ids:
                entries = {
                    entry.id: entry
                    for entry in db.scalars(
                        select(JournalEntry).where(JournalEntry.id.in_(ids))
                    ).all()
                }
                return [_out(entries[entry_id]) for entry_id in ids if entry_id in entries]
        except Exception:
            pass
    clauses = []
    params: dict[str, object] = {"limit": limit}
    for index, token in enumerate(tokens[:8]):
        key = f"q{index}"
        clauses.append(f"(title LIKE :{key} OR body LIKE :{key} OR tags LIKE :{key})")
        params[key] = f"%{token}%"
    rows = db.execute(
        text(
            "SELECT id FROM decisions_journal WHERE "
            + " OR ".join(clauses)
            + " ORDER BY date DESC, id DESC LIMIT :limit"
        ),
        params,
    ).all()
    ids = [row[0] for row in rows]
    entries = (
        {
            entry.id: entry
            for entry in db.scalars(select(JournalEntry).where(JournalEntry.id.in_(ids))).all()
        }
        if ids
        else {}
    )
    return [_out(entries[entry_id]) for entry_id in ids if entry_id in entries]


def list_facts(db: Session) -> list[PinnedFactOut]:
    return [
        PinnedFactOut(
            id=fact.id,
            key=fact.key,
            value=fact.value,
            source=fact.source,
            updated_at=fact.updated_at,
        )
        for fact in db.scalars(select(PinnedFact).order_by(PinnedFact.key)).all()
    ]


def create_fact(db: Session, payload: PinnedFactCreate) -> PinnedFactOut:
    existing = db.scalar(select(PinnedFact).where(PinnedFact.key == payload.key))
    if existing is not None:
        raise JournalProblem("That pinned-fact key already exists.", status_code=409)
    fact = PinnedFact(key=payload.key, value=payload.value, source=payload.source)
    db.add(fact)
    db.commit()
    db.refresh(fact)
    return PinnedFactOut(
        id=fact.id, key=fact.key, value=fact.value, source=fact.source, updated_at=fact.updated_at
    )


def update_fact(db: Session, fact_id: int, payload: PinnedFactUpdate) -> PinnedFactOut:
    fact = db.get(PinnedFact, fact_id)
    if fact is None:
        raise JournalProblem("Pinned fact not found.", status_code=404)
    if payload.key is not None and payload.key != fact.key:
        duplicate = db.scalar(select(PinnedFact).where(PinnedFact.key == payload.key))
        if duplicate is not None:
            raise JournalProblem("That pinned-fact key already exists.", status_code=409)
        fact.key = payload.key
    if payload.value is not None:
        fact.value = payload.value
    db.commit()
    db.refresh(fact)
    return PinnedFactOut(
        id=fact.id, key=fact.key, value=fact.value, source=fact.source, updated_at=fact.updated_at
    )


def delete_fact(db: Session, fact_id: int) -> dict[str, object]:
    fact = db.get(PinnedFact, fact_id)
    if fact is None:
        raise JournalProblem("Pinned fact not found.", status_code=404)
    db.delete(fact)
    db.commit()
    return {"deleted": 1, "fact_id": fact_id}
