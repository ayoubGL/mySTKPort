"""Nordnet "Transaksjoner og notaer" export: parse, translate and reconcile.

Built against the real export layout (UTF-16, tab separated, Norwegian headers, one row
per cash/security movement, with Nordnet's own running cash balance in "Saldo"). No I/O:
the service layer resolves instruments and writes transactions.

Every row's cash effect is its "Beløp". Translating rows into the app's transaction
types keeps that effect exactly, so replaying the drafts must end on Nordnet's "Saldo".
That check is what tells the user the import is complete and correct.
"""

from __future__ import annotations

import csv
import io
import unicodedata
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation

from app.domain.enums import TransactionType
from app.domain.money import ZERO

REQUIRED = ("Id", "Bokføringsdag", "Transaksjonstype", "Beløp", "Saldo")
CENT = Decimal("0.01")


class NordnetFormatError(ValueError):
    pass


def _fold(value: str) -> str:
    value = value.lower().replace("ø", "o").replace("æ", "ae").replace("å", "a")
    return unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().strip()


def _decode(data: bytes) -> str:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise NordnetFormatError("Could not read the file's text encoding.")


def _num(value: str | None) -> Decimal | None:
    if value is None:
        return None
    text = value.strip().replace(" ", "").replace(" ", "").replace("−", "-")
    if not text:
        return None
    if "," in text and "." in text:
        text = text.replace(".", "")
    text = text.replace(",", ".")
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def _date(value: str | None) -> date | None:
    if not value or not value.strip():
        return None
    try:
        return date.fromisoformat(value.strip()[:10])
    except ValueError:
        return None


@dataclass
class NordnetRow:
    line: int
    id: str
    booked: date
    traded: date | None
    kind: str  # raw Transaksjonstype
    name: str | None
    isin: str | None
    quantity: Decimal | None
    price: Decimal | None
    fees: Decimal
    amount: Decimal  # Beløp: signed cash effect
    currency: str
    cost: Decimal | None  # Kjøpsverdi
    total_quantity: Decimal | None  # Totalt antall after this row
    saldo: Decimal | None
    text: str
    voucher: str  # Verifikationsnummer: links the two legs of a fund switch
    portfolio: str = ""  # Portefølje: Nordnet account number

    @property
    def folded(self) -> str:
        return _fold(f"{self.kind} {self.text}")


@dataclass
class Draft:
    external_ref: str
    type: str
    trade_date: date
    isin: str | None
    name: str | None
    quantity: Decimal | None
    price: Decimal | None
    total: Decimal | None
    fee: Decimal
    currency: str
    notes: str
    cash_effect: Decimal


@dataclass
class Plan:
    rows: list[NordnetRow]
    drafts: list[Draft]
    skipped: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    opening_cash: Decimal = ZERO
    final_saldo: Decimal | None = None
    replayed_cash: Decimal = ZERO
    cash_matches: bool = False
    holdings: dict[str, dict[str, object]] = field(default_factory=dict)
    holdings_match: bool = True


def is_nordnet_export(headers: list[str]) -> bool:
    clean = {h.lstrip("﻿").strip() for h in headers}
    return all(h in clean for h in REQUIRED)


def parse(data: bytes) -> list[NordnetRow]:
    text = _decode(data)
    first = text.splitlines()[0] if text else ""
    delimiter = "\t" if "\t" in first else ";"
    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    try:
        header = [h.lstrip("﻿").strip() for h in next(reader)]
    except StopIteration as exc:
        raise NordnetFormatError("The file is empty.") from exc
    if not is_nordnet_export(header):
        raise NordnetFormatError("This doesn't look like a Nordnet transactions export.")

    def index(name: str, after: str | None = None) -> int | None:
        start = header.index(after) + 1 if after and after in header else 0
        for i in range(start, len(header)):
            if header[i] == name:
                return i
        return None

    cols = {
        "id": index("Id"),
        "booked": index("Bokføringsdag"),
        "traded": index("Handelsdag"),
        "kind": index("Transaksjonstype"),
        "name": index("Verdipapir"),
        "isin": index("ISIN"),
        "quantity": index("Antall"),
        "price": index("Kurs"),
        "fees": index("Totale Avgifter"),
        "amount": index("Beløp"),
        "currency": index("Valuta", after="Beløp"),
        "cost": index("Kjøpsverdi"),
        "total_quantity": index("Totalt antall"),
        "saldo": index("Saldo"),
        "text": index("Transaksjonstekst"),
        "void": index("Makuleringsdato"),
        "voucher": index("Verifikationsnummer"),
        "portfolio": index("Portefølje"),
    }

    def get(cells: list[str], key: str) -> str | None:
        i = cols[key]
        if i is None or i >= len(cells):
            return None
        value = cells[i].strip()
        return value or None

    rows: list[NordnetRow] = []
    for line, cells in enumerate(reader, start=2):
        if not any(c.strip() for c in cells):
            continue
        if get(cells, "void"):
            continue  # cancelled by Nordnet
        booked = _date(get(cells, "booked"))
        row_id = get(cells, "id")
        if booked is None or row_id is None:
            continue
        rows.append(
            NordnetRow(
                line=line,
                id=row_id,
                booked=booked,
                traded=_date(get(cells, "traded")),
                kind=get(cells, "kind") or "",
                name=get(cells, "name"),
                isin=(get(cells, "isin") or "").upper() or None,
                quantity=_num(get(cells, "quantity")),
                price=_num(get(cells, "price")),
                fees=_num(get(cells, "fees")) or ZERO,
                amount=_num(get(cells, "amount")) or ZERO,
                currency=(get(cells, "currency") or "NOK").upper(),
                cost=_num(get(cells, "cost")),
                total_quantity=_num(get(cells, "total_quantity")),
                saldo=_num(get(cells, "saldo")),
                text=get(cells, "text") or "",
                voucher=get(cells, "voucher") or "",
                portfolio=get(cells, "portfolio") or "",
            )
        )
    # Nordnet ids grow with time; that is the order the running balance follows.
    rows.sort(key=lambda r: (int(r.id) if r.id.isdigit() else 0, r.booked))
    return rows


def _draft(row: NordnetRow, ttype: TransactionType, **kw: object) -> Draft:
    values: dict[str, object] = {
        "external_ref": f"nordnet:{row.id}",
        "type": ttype.value,
        "trade_date": row.traded or row.booked,
        "isin": row.isin,
        "name": row.name,
        "quantity": None,
        "price": None,
        "total": None,
        "fee": ZERO,
        "currency": row.currency,
        "notes": f"Nordnet: {row.kind}" + (f" – {row.text}" if row.text else ""),
        "cash_effect": row.amount,
    }
    values.update(kw)
    return Draft(**values)  # type: ignore[arg-type]


def build_plan(rows: list[NordnetRow]) -> Plan:
    plan = Plan(rows=rows, drafts=[])
    switch_cost = {r.voucher: r.cost for r in rows if "bytte innlegg" in r.folded and r.cost}

    for row in rows:
        f = row.folded
        qty = abs(row.quantity) if row.quantity is not None else None
        if f.startswith("kjopt") or f.startswith("kjop "):
            gross = abs(row.amount) - row.fees
            plan.drafts.append(
                _draft(
                    row,
                    TransactionType.BUY,
                    quantity=qty,
                    price=row.price,
                    total=gross,
                    fee=row.fees,
                )
            )
        elif f.startswith("salg") or f.startswith("solgt"):
            gross = row.amount + row.fees
            plan.drafts.append(
                _draft(
                    row,
                    TransactionType.SELL,
                    quantity=qty,
                    price=row.price,
                    total=gross,
                    fee=row.fees,
                )
            )
        elif "bytte innlegg" in f:
            # Fund switch, incoming leg: new units at the carried-over cost.
            plan.drafts.append(
                _draft(
                    row,
                    TransactionType.BUY,
                    quantity=qty,
                    total=row.cost or ZERO,
                    cash_effect=-(row.cost or ZERO),
                )
            )
        elif "bytte uttak" in f:
            # Outgoing leg: old units leave at the same value, so no gain and no cash.
            value = switch_cost.get(row.voucher) or ZERO
            plan.drafts.append(
                _draft(row, TransactionType.SELL, quantity=qty, total=value, cash_effect=value)
            )
        elif f.startswith("utbytte") or "utbytte" in f:
            plan.drafts.append(
                _draft(row, TransactionType.DIVIDEND, quantity=qty, total=row.amount)
            )
        elif row.amount == 0:
            plan.skipped.append(f"{row.booked} {row.kind}: no cash or holdings effect")
        elif ("innskudd" in f or "overforing" in f) and row.amount > 0:
            plan.drafts.append(
                _draft(row, TransactionType.DEPOSIT, isin=None, name=None, total=row.amount)
            )
        elif "uttak" in f or ("overforing" in f and row.amount < 0):
            plan.drafts.append(
                _draft(row, TransactionType.WITHDRAWAL, isin=None, name=None, total=abs(row.amount))
            )
        else:
            # Platform fees, their corrections, fund fee refunds, interest, tax: cash
            # adjustments that are not money you put in. A negative fee is a refund.
            plan.drafts.append(
                _draft(
                    row, TransactionType.FEE, isin=None, name=None, quantity=None, total=-row.amount
                )
            )

    _reconcile(plan)
    return plan


def _reconcile(plan: Plan) -> None:
    rows = plan.rows
    if not rows:
        plan.problems.append("The file has no transactions.")
        return
    first = rows[0]
    if first.saldo is not None:
        plan.opening_cash = (first.saldo - first.amount).quantize(CENT)
    plan.final_saldo = rows[-1].saldo
    plan.replayed_cash = (
        plan.opening_cash + sum((d.cash_effect for d in plan.drafts), ZERO)
    ).quantize(CENT)

    running = plan.opening_cash
    for row in rows:
        running += row.amount
        if row.saldo is not None and abs(running - row.saldo) > CENT:
            plan.problems.append(
                f"Line {row.line} ({row.booked}, {row.kind}): balance should be "
                f"{row.saldo} but the rows add up to {running.quantize(CENT)}. "
                "Rows may be missing from the export."
            )
            running = row.saldo
            break
    plan.cash_matches = (
        plan.final_saldo is not None
        and (abs(plan.replayed_cash - plan.final_saldo) <= CENT)
        and not plan.problems
    )

    # Holdings: replay quantities and compare to Nordnet's "Totalt antall".
    held: dict[str, Decimal] = {}
    names: dict[str, str] = {}
    reported: dict[str, Decimal] = {}
    trade_types = {TransactionType.BUY.value, TransactionType.SELL.value}
    by_ref = {f"nordnet:{r.id}": r for r in rows}
    for draft in plan.drafts:
        if draft.type not in trade_types or not draft.isin or draft.quantity is None:
            continue
        sign = 1 if draft.type == TransactionType.BUY.value else -1
        held[draft.isin] = held.get(draft.isin, ZERO) + sign * draft.quantity
        names[draft.isin] = draft.name or draft.isin
        source = by_ref[draft.external_ref]
        if source.total_quantity is not None:
            reported[draft.isin] = source.total_quantity
    for isin, qty in held.items():
        expected = reported.get(isin)
        ok = expected is None or abs(qty - expected) < Decimal("0.0001")
        plan.holdings_match = plan.holdings_match and ok
        plan.holdings[isin] = {
            "name": names[isin],
            "quantity": qty,
            "nordnet_quantity": expected,
            "matches": ok,
        }
