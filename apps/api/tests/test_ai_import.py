"""AI-assisted imports (PDF reading and column mapping) with the model call mocked."""

from __future__ import annotations

from typing import Any

import pytest
from app.config import get_settings
from app.importers import ai_extract
from app.importers.mapping import mapping_warnings
from app.services.import_service import ImportProblem, create_preview
from sqlalchemy.orm import Session


@pytest.fixture()
def claude_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")
    get_settings.cache_clear()


def _row(**values: str | None) -> dict[str, str | None]:
    row: dict[str, str | None] = dict.fromkeys(ai_extract.FIELD_KEYS)
    row.update(values)
    return row


def test_pdf_is_read_by_ai_and_needs_no_manual_mapping(
    seeded_db: Session, claude_key: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: dict[str, Any] = {}

    def fake(system: str, content: list[dict[str, Any]], schema: Any, max_tokens: int) -> Any:
        sent["content"] = content
        return {
            "transactions": [
                _row(
                    trade_date="2026-10-01",
                    type="Buy",
                    isin="NO0010096985",
                    name="Equinor ASA",
                    quantity="2",
                    price="300.00",
                    total="600.00",
                    currency="NOK",
                    fee="0",
                ),
                _row(
                    trade_date="2026-10-15",
                    type="Dividend",
                    isin="NO0010096985",
                    name="Equinor ASA",
                    total="12.50",
                    currency="NOK",
                    tax_withheld="3.13",
                ),
            ]
        }

    monkeypatch.setattr(ai_extract, "_ask_anthropic", fake)
    preview = create_preview(seeded_db, data=b"%PDF-1.7 fake", filename="note.pdf", account_id=1)

    assert sent["content"][0]["type"] == "document"
    assert preview.mapping["trade_date"] == "trade_date"
    assert mapping_warnings(preview.mapping) == []
    assert preview.summary.new == 2
    assert preview.can_commit


def test_pdf_without_ai_key_explains_what_to_do(seeded_db: Session) -> None:
    with pytest.raises(ImportProblem, match="needs the AI"):
        create_preview(seeded_db, data=b"%PDF-1.7", filename="note.pdf", account_id=1)


def test_unfamiliar_csv_headers_are_mapped_by_ai(
    seeded_db: Session, claude_key: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    csv = (
        "When;What happened;Paper;Code;Pcs;Unit;Cash;Cur\n"
        "01.10.2026;KJØPT;Equinor ASA;NO0010096985;1;300,00;300,00;NOK\n"
    ).encode()

    def fake(system: str, content: list[dict[str, Any]], schema: Any, max_tokens: int) -> Any:
        return {
            "mapping": {
                "trade_date": "When",
                "type": "What happened",
                "isin": "Code",
                "name": "Paper",
                "quantity": "Pcs",
                "price": "Unit",
                "total": "Cash",
                "currency": "Cur",
                "fee": "not_a_column",
            }
        }

    monkeypatch.setattr(ai_extract, "_ask_anthropic", fake)
    preview = create_preview(seeded_db, data=csv, filename="odd.csv", account_id=1)

    columns = {column.key for column in preview.columns}
    assert set(preview.mapping.values()) <= columns
    assert "fee" not in preview.mapping
    assert mapping_warnings(preview.mapping) == []
    assert preview.can_commit
