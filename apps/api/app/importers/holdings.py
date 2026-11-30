"""Holdings lists (what you own now) as opposed to transaction exports.

Brokers such as Nordnet export a position list per account: name, units, cost price,
purchase value, current price/NAV, value and return, but no trade dates. The import
service turns such a list into the buy/sell rows needed to bring the app's positions in
line with it, and records the list's prices.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

from app.importers.mapping import normalize_header
from app.importers.table import ParsedTable, parse_amount

# Exact header matches first, then headers that start with an alias.
HOLDING_ALIASES: dict[str, tuple[str, ...]] = {
    "name": ("navn", "name", "verdipapir", "instrument", "fond", "fund", "security", "aksje"),
    "isin": ("isin",),
    "ticker": ("ticker", "symbol", "kortnavn"),
    "currency": ("valuta", "currency", "ccy"),
    "quantity": ("antall", "antal", "quantity", "units", "shares", "beholdning", "andeler"),
    "cost_price": (
        "kostpris",
        "gav",
        "snittkurs",
        "average price",
        "avg price",
        "cost price",
        "anskaffelseskurs",
    ),
    "cost_value": (
        "kjopsverdi",
        "kjopsverdi nok",
        "anskaffelsesverdi",
        "innkjopsverdi",
        "cost basis",
        "purchase value",
        "book value",
    ),
    "last_price": ("nav", "siste", "siste kurs", "kurs", "last price", "last", "market price"),
    "market_value": ("verdi", "verdi nok", "markedsverdi", "market value", "value"),
}


@dataclass(frozen=True)
class Holding:
    row_number: int
    name: str | None
    isin: str | None
    ticker: str | None
    currency: str
    quantity: Decimal
    cost_price: Decimal | None
    cost_value: Decimal | None
    last_price: Decimal | None


def holdings_columns(columns: list[dict[str, Any]]) -> dict[str, str]:
    headers = [(str(c["key"]), normalize_header(str(c["label"]))) for c in columns]
    found: dict[str, str] = {}
    used: set[str] = set()
    for exact in (True, False):
        for field, aliases in HOLDING_ALIASES.items():
            if field in found:
                continue
            for alias in aliases:
                match = next(
                    (
                        key
                        for key, header in headers
                        if key not in used
                        and (header == alias if exact else header.startswith(alias + " "))
                    ),
                    None,
                )
                if match:
                    found[field] = match
                    used.add(match)
                    break
    return found


def looks_like_holdings(columns: list[dict[str, Any]], mapping: dict[str, str]) -> bool:
    """No dates or types, but units per security plus some cost or value column."""
    if "trade_date" in mapping or "type" in mapping:
        return False
    found = holdings_columns(columns)
    has_identifier = any(key in found for key in ("name", "isin", "ticker"))
    has_money = any(key in found for key in ("cost_price", "cost_value", "last_price"))
    return "quantity" in found and has_identifier and has_money


def snapshot_date(filename: str, today: date | None = None) -> date:
    match = re.search(r"(20\d{2})-(\d{2})-(\d{2})", filename)
    if match:
        try:
            return date(int(match[1]), int(match[2]), int(match[3]))
        except ValueError:
            pass
    return today or date.today()


def read_holdings(table: ParsedTable, account_currency: str) -> list[Holding]:
    found = holdings_columns(table.columns)
    index = {str(c["key"]): int(c["index"]) for c in table.columns}
    decimal = table.detection.decimal_separator

    def cell(row: list[str], field: str) -> str:
        key = found.get(field)
        if key is None or index[key] >= len(row):
            return ""
        return row[index[key]].strip()

    def number(row: list[str], field: str) -> Decimal | None:
        return parse_amount(cell(row, field), decimal)

    holdings: list[Holding] = []
    for offset, row in enumerate(table.rows):
        quantity = number(row, "quantity")
        name = cell(row, "name") or None
        isin = cell(row, "isin").upper().replace(" ", "") or None
        ticker = cell(row, "ticker").upper() or None
        if quantity is None or not (name or isin or ticker):
            continue
        currency = re.sub(r"[^A-Za-z]", "", cell(row, "currency")).upper()[:3]
        last_price = number(row, "last_price")
        market_value = number(row, "market_value")
        if last_price is None and market_value is not None and quantity:
            last_price = market_value / quantity
        holdings.append(
            Holding(
                row_number=table.detection.header_row + 2 + offset,
                name=name,
                isin=isin,
                ticker=ticker,
                currency=currency if len(currency) == 3 else account_currency,
                quantity=abs(quantity),
                cost_price=number(row, "cost_price"),
                cost_value=number(row, "cost_value"),
                last_price=last_price,
            )
        )
    return holdings


def fund_ticker(name: str) -> str:
    """A stable placeholder symbol for securities the list gives no ticker for."""
    ascii_name = normalize_header(name).upper()
    return re.sub(r"\s+", "-", ascii_name)[:32].strip("-") or "UNNAMED"


def field_table(
    *,
    filename: str,
    sha256: str,
    rows: list[list[str]],
    fmt: str,
    notes: tuple[str, ...],
) -> ParsedTable:
    """A table whose columns are exactly the import fields, with ISO dates and dot decimals."""
    from app.importers.mapping import FIELDS
    from app.importers.table import Detection

    columns = [
        {
            "key": field.key,
            "label": field.label,
            "index": index,
            "samples": [row[index] for row in rows if row[index]][:4],
        }
        for index, field in enumerate(FIELDS)
    ]
    detection = Detection(
        format=fmt,
        encoding=fmt,
        delimiter=None,
        header_row=0,
        decimal_separator=".",
        date_format="%Y-%m-%d",
        date_format_label="yyyy-mm-dd",
        confidence_notes=notes,
    )
    return ParsedTable(
        filename=filename, sha256=sha256, detection=detection, columns=columns, rows=rows
    )
