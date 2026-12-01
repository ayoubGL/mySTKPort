"""Nordnet transactions export: parsing, reconciliation and idempotent import.

The sample below is made up but follows the real export layout (UTF-16, tabs, Norwegian
headers, newest first, running balance in "Saldo").
"""

from __future__ import annotations

from decimal import Decimal

import pytest
from app.importers import nordnet
from app.models import Account, Transaction
from app.services import nordnet_import_service as svc
from sqlalchemy import select
from sqlalchemy.orm import Session

HEADER = (
    "Id\tBokføringsdag\tHandelsdag\tOppgjørsdag\tPortefølje\tTransaksjonstype\tVerdipapir\t"
    "ISIN\tAntall\tKurs\tRente\tTotale Avgifter\tValuta\tBeløp\tValuta\tKjøpsverdi\tValuta\t"
    "Resultat\tValuta\tTotalt antall\tSaldo\tVekslingskurs\tTransaksjonstekst\t"
    "Makuleringsdato\tSluttseddelnummer\tVerifikationsnummer\tKurtasje\tValuta\tValutakurs\t"
    "Innledende rente"
)


def row(
    rid: int,
    day: str,
    kind: str,
    *,
    name: str = "",
    isin: str = "",
    qty: str = "",
    price: str = "",
    fees: str = "",
    amount: str = "0",
    cost: str = "",
    total_qty: str = "",
    saldo: str = "",
    text: str = "",
    voucher: str = "",
) -> str:
    cells = [
        str(rid),
        day,
        day,
        day,
        "12345678",
        kind,
        name,
        isin,
        qty,
        price,
        "",
        fees,
        "NOK",
        amount,
        "NOK",
        cost,
        "NOK",
        "",
        "NOK",
        total_qty,
        saldo,
        "",
        text,
        "",
        "",
        voucher,
        "",
        "",
        "",
        "",
    ]
    return "\t".join(cells)


OLD_ROWS = [
    row(100, "2024-01-02", "INNSKUDD", amount="2000", saldo="2000", text="Innskudd KID"),
    row(
        101,
        "2024-01-03",
        "KJØPT",
        name="Fjord Energi",
        isin="NO0000000001",
        qty="10",
        price="100",
        fees="49",
        amount="-1049",
        cost="1049",
        total_qty="10",
        saldo="951",
    ),
    row(
        102,
        "2024-01-04",
        "KJØPT",
        name="Global Fund A",
        isin="NO0000000002",
        qty="0,5",
        price="1000",
        amount="-500",
        cost="500",
        total_qty="0,5",
        saldo="451",
    ),
    row(103, "2024-04-10", "PLATTFORMAVGIFT", amount="-0,6", saldo="450,4"),
    row(
        104,
        "2024-04-10",
        "TILBAKEBET. FOND AVG",
        name="Global Fund A",
        isin="NO0000000002",
        qty="1",
        amount="0,1",
        total_qty="0",
        saldo="450,5",
    ),
    row(
        105,
        "2024-05-01",
        "BYTTE UTTAK VP",
        name="Global Fund A",
        isin="NO0000000002",
        qty="0,5",
        amount="0",
        total_qty="0",
        saldo="450,5",
        voucher="9",
    ),
    row(
        106,
        "2024-05-01",
        "BYTTE INNLEGG VP",
        name="Global Fund B",
        isin="NO0000000003",
        qty="1,2",
        amount="0",
        cost="500",
        total_qty="1,2",
        saldo="450,5",
        voucher="9",
    ),
    row(
        107,
        "2024-06-01",
        "SALG",
        name="Fjord Energi",
        isin="NO0000000001",
        qty="10",
        price="120",
        fees="49",
        amount="1151",
        total_qty="0",
        saldo="1601,5",
    ),
    row(108, "2024-06-05", "UTTAK INTERNT", amount="-1000", saldo="601,5", text="Uttak"),
]
NEW_ROWS = [
    row(
        109,
        "2024-07-01",
        "Overføring via Trustly",
        amount="500",
        saldo="1101,5",
        text="Innskudd (via Trustly)",
    ),
    row(
        110,
        "2024-07-02",
        "KJØPT",
        name="Fjord Energi",
        isin="NO0000000001",
        qty="5",
        price="110",
        fees="49",
        amount="-599",
        cost="599",
        total_qty="5",
        saldo="502,5",
    ),
]


def export(rows: list[str]) -> bytes:
    return ("\r\n".join([HEADER, *reversed(rows)]) + "\r\n").encode("utf-16")


def test_plan_reconciles_with_nordnet_balances() -> None:
    plan = nordnet.build_plan(nordnet.parse(export(OLD_ROWS + NEW_ROWS)))
    assert plan.problems == []
    assert plan.cash_matches and plan.final_saldo == Decimal("502.5")
    assert plan.holdings_match
    assert plan.holdings["NO0000000001"]["quantity"] == Decimal(5)
    assert plan.holdings["NO0000000003"]["quantity"] == Decimal("1.2")
    types = [d.type for d in plan.drafts]
    assert types.count("DEPOSIT") == 2 and types.count("WITHDRAWAL") == 1
    buy = next(d for d in plan.drafts if d.external_ref == "nordnet:101")
    assert (buy.total, buy.fee) == (Decimal(1000), Decimal(49))  # fee kept separate
    sell = next(d for d in plan.drafts if d.external_ref == "nordnet:107")
    assert sell.total == Decimal(1200)  # gross; the fee is subtracted on replay
    refund = next(d for d in plan.drafts if d.external_ref == "nordnet:104")
    assert refund.type == "FEE" and refund.total == Decimal("-0.1")


def test_missing_rows_are_detected() -> None:
    rows = [r for i, r in enumerate(OLD_ROWS) if i != 3]  # drop the platform fee
    plan = nordnet.build_plan(nordnet.parse(export(rows)))
    assert plan.problems and not plan.cash_matches


def test_not_a_nordnet_file() -> None:
    with pytest.raises(nordnet.NordnetFormatError):
        nordnet.parse(b"date,amount\n2024-01-01,5\n")


@pytest.fixture()
def db(seeded_db: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    monkeypatch.setattr(svc, "_guess_ticker", lambda *a, **k: None)  # no network in tests
    seeded_db.add(Account(name="Nordnet 12345678", type="ASK", base_currency="NOK"))
    seeded_db.commit()
    return seeded_db


def _account(db: Session) -> Account:
    return db.scalar(select(Account).where(Account.name == "Nordnet 12345678"))


def test_import_is_idempotent_and_adds_only_new_rows(db: Session) -> None:
    preview = svc.preview(db, export(OLD_ROWS), "a.csv")
    assert preview["account"]["name"] == "Nordnet 12345678"
    assert preview["new"] == len(OLD_ROWS) and preview["cash"]["matches"]

    first = svc.commit(db, export(OLD_ROWS), "a.csv", replace_manual=False)
    assert first["imported"] == len(OLD_ROWS)
    again = svc.commit(db, export(OLD_ROWS), "a.csv", replace_manual=False)
    assert again["imported"] == 0 and again["skipped"] == len(OLD_ROWS)

    # Next month's export holds everything again plus two new rows.
    later = svc.preview(db, export(OLD_ROWS + NEW_ROWS), "b.csv")
    assert (later["new"], later["already_imported"]) == (2, len(OLD_ROWS))
    svc.commit(db, export(OLD_ROWS + NEW_ROWS), "b.csv", replace_manual=False)
    count = len(
        db.scalars(select(Transaction).where(Transaction.account_id == _account(db).id)).all()
    )
    assert count == len(OLD_ROWS) + len(NEW_ROWS)


def test_unbalanced_file_is_refused(db: Session) -> None:
    rows = [r for i, r in enumerate(OLD_ROWS) if i != 3]
    with pytest.raises(svc.NordnetImportProblem):
        svc.commit(db, export(rows), "bad.csv", replace_manual=False)
