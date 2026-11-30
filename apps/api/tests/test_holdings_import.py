"""Holdings lists (Nordnet 'fondsliste'-style) import as positions, not as transactions."""

from __future__ import annotations

from decimal import Decimal

from app.models import Instrument, Position, Price
from app.services.import_service import commit_import, create_preview
from sqlalchemy import select
from sqlalchemy.orm import Session

HEADER = (
    "Navn\tValuta\tAntall\tKostpris\t1 dag %\tNAV\tBelåningsverdi\tKjøpsverdi NOK\t"
    "Verdi NOK\tAvkast. %\tAvkast. NOK\n"
)
FUNDS = (  # made-up numbers in the broker's layout
    "Global Index Fund A\tNOK\t2\t1000\t0,10\t1500,25\t600,1\t2000\t3000,5\t50,03\t1000,5\n"
    "Norway Index Fund B\tNOK\t4,25\t200\t1,2\t310,4\t500,2\t850\t1319,2\t55,2\t469,2\n"
)


def _file(body: str) -> bytes:
    return (HEADER + body).encode("utf-16")


def _position(db: Session, name: str) -> Position | None:
    instrument = db.scalar(select(Instrument).where(Instrument.name == name))
    assert instrument is not None
    return db.scalar(
        select(Position).where(Position.account_id == 1, Position.instrument_id == instrument.id)
    )


def test_holdings_list_becomes_positions_and_prices(seeded_db: Session) -> None:
    name = "fondsliste_2026-11-29.csv"
    preview = create_preview(seeded_db, data=_file(FUNDS), filename=name, account_id=1)
    assert preview.can_commit, [row.issues for row in preview.rows]
    assert preview.summary.new == 2
    commit_import(seeded_db, preview.id, account_id=1, skip_invalid=False)

    fund_a = _position(seeded_db, "Global Index Fund A")
    assert fund_a is not None
    assert fund_a.quantity == Decimal("2")
    assert fund_a.cost_basis == Decimal("2000")
    price = seeded_db.scalar(select(Price).where(Price.instrument_id == fund_a.instrument_id))
    assert price is not None and price.close == Decimal("1500.25")

    # Same list again: nothing to change.
    again = create_preview(seeded_db, data=_file(FUNDS), filename=name, account_id=1)
    assert again.summary.new == 0
    assert again.can_commit

    # Next day: one fund topped up.
    more = FUNDS.replace("\t2\t1000\t", "\t3\t1100\t").replace("\t2000\t3000", "\t3300\t4500")
    next_day = create_preview(
        seeded_db,
        data=_file(more),
        filename="fondsliste_2026-11-30.csv",
        account_id=1,
    )
    assert next_day.summary.new == 1
    commit_import(seeded_db, next_day.id, account_id=1, skip_invalid=False)
    fund_a = _position(seeded_db, "Global Index Fund A")
    assert fund_a is not None and fund_a.quantity == Decimal("3")
    assert fund_a.cost_basis == Decimal("3300")
