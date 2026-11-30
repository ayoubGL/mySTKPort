"""Importer detection/normalization and service integration tests."""

from __future__ import annotations

import hashlib
from decimal import Decimal

import pytest
from app.config import ROOT_DIR
from app.importers.mapping import auto_map, mapping_warnings
from app.importers.normalize import normalize_rows
from app.importers.table import parse_amount, parse_table
from app.models import Transaction
from app.services.import_service import (
    commit_import,
    create_preview,
    undo_import,
)
from sqlalchemy import func, select
from sqlalchemy.orm import Session

FIXTURE = ROOT_DIR / "fixtures" / "nordnet-messy-latin1.csv"


def test_messy_nordnet_fixture_detection_and_normalization() -> None:
    data = FIXTURE.read_bytes()
    table = parse_table(data, FIXTURE.name, sha256=hashlib.sha256(data).hexdigest())
    assert table.detection.format == "CSV"
    assert "1252" in table.detection.encoding or "latin" in table.detection.encoding.lower()
    assert table.detection.delimiter == ";"
    assert table.detection.decimal_separator == ","
    assert table.detection.date_format == "%d.%m.%Y"
    assert table.detection.header_row == 2
    mapping = auto_map(table.columns)
    assert mapping["trade_date"]
    assert mapping["type"]
    assert mapping["isin"]
    assert mapping["quantity"]
    assert mapping["price"]
    assert mapping["total"]
    assert not mapping_warnings(mapping)
    rows = normalize_rows(table, mapping)
    assert len(rows) >= 4
    types = {row.type for row in rows}
    from app.domain.enums import TransactionType

    assert TransactionType.BUY.value in types
    assert TransactionType.DIVIDEND.value in types
    assert TransactionType.DEPOSIT.value in types
    first = next(row for row in rows if row.isin == "NO0010096985")
    assert first.trade_date is not None
    assert first.quantity is not None and first.quantity > 0
    assert first.total is not None and first.total > 0
    assert first.currency == "NOK"
    assert not first.issues


def test_parse_amount_and_folding() -> None:
    from app.importers.normalize import detect_transaction_type

    assert parse_amount("1 502,50", ",") == Decimal("1502.50")
    assert parse_amount("1.502,50", ",") == Decimal("1502.50")
    assert parse_amount("-34,00", ",") == Decimal("-34.00")
    assert detect_transaction_type("KJØPT") is not None
    assert detect_transaction_type("UTBYTTE") is not None
    assert detect_transaction_type("Innskudd") is not None


def _small_csv() -> bytes:
    return (
        "Dato;Type;Verdipapir;ISIN;Antall;Kurs;Beløp;Valuta;Avgifter\n"
        "01.10.2026;KJØPT;Equinor ASA;NO0010096985;1;300,00;300,00;NOK;0,00\n"
    ).encode()


def test_preview_commit_duplicate_and_undo(seeded_db: Session) -> None:
    data = _small_csv()
    preview = create_preview(seeded_db, data=data, filename="tiny.csv", account_id=1)
    assert preview.can_commit
    assert preview.summary.new == 1
    result = commit_import(seeded_db, preview.id, account_id=1, skip_invalid=False)
    assert result.imported == 1
    count_before = seeded_db.scalar(select(func.count(Transaction.id)))
    assert count_before is not None

    duplicate = create_preview(seeded_db, data=data, filename="tiny-again.csv", account_id=1)
    assert duplicate.summary.duplicates == 1
    duplicate_commit = commit_import(seeded_db, duplicate.id, account_id=1, skip_invalid=False)
    assert duplicate_commit.imported == 0
    assert seeded_db.scalar(select(func.count(Transaction.id))) == count_before

    undone = undo_import(seeded_db, preview.id)
    assert undone["removed_transactions"] == 1
    assert seeded_db.scalar(select(func.count(Transaction.id))) == count_before - 1


def test_import_rejects_empty_or_unsupported_file(seeded_db: Session) -> None:
    from app.services.import_service import ImportProblem

    with pytest.raises(ImportProblem):
        create_preview(seeded_db, data=b"", filename="empty.csv", account_id=1)
    with pytest.raises(ImportProblem):
        create_preview(seeded_db, data=b"abc", filename="notes.pdf", account_id=1)
