"""Turn mapped, raw table rows into typed transaction drafts.

No I/O. Instrument resolution, FX lookup and deduplication happen in the service layer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from app.domain.enums import TransactionType
from app.domain.money import ZERO, dec
from app.importers.table import Detection, ParsedTable, parse_amount, parse_date

TYPE_MARKERS: list[tuple[TransactionType, tuple[str, ...]]] = [
    (TransactionType.DIVIDEND, ("utbytte", "dividend", "utdeling", "distribution")),
    (TransactionType.SPLIT, ("splitt", "split", "aksjesplitt", "share split")),
    (TransactionType.FX, ("valutaveksling", "veksling", "currency exchange", "fx trade")),
    (TransactionType.DEPOSIT, ("innskudd", "deposit", "overfort inn", "kontantinnskudd")),
    (TransactionType.WITHDRAWAL, ("uttak", "withdrawal", "withdraw", "overfort ut")),
    (TransactionType.FEE, ("gebyr", "fee", "kurtasje", "commission", "avgift")),
    (TransactionType.SELL, ("solgt", "salg", "sell", "sale", "sold")),
    (TransactionType.BUY, ("kjopt", "kjop", "buy", "purchase", "bought")),
]


@dataclass
class NormalizedImportRow:
    row_number: int
    raw: dict[str, str]
    trade_date: date | None
    type: str | None
    isin: str | None
    ticker: str | None
    name: str | None
    quantity: Decimal | None
    price: Decimal | None
    total: Decimal | None
    currency: str
    fee: Decimal
    fx_rate: Decimal | None
    tax_withheld: Decimal
    external_ref: str | None
    notes: str | None
    pay_date: date | None
    issues: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def instrument_key(self) -> str | None:
        return self.isin or self.ticker or self.name

    @property
    def has_instrument(self) -> bool:
        return bool(self.isin or self.ticker or self.name)


def _ascii(value: str) -> str:
    import unicodedata

    folded = value.lower().replace("ø", "o").replace("æ", "ae").replace("å", "a")
    normalized = unicodedata.normalize("NFKD", folded)
    return normalized.encode("ascii", "ignore").decode().lower()


def detect_transaction_type(*values: str | None) -> TransactionType | None:
    combined = " ".join(_ascii(value) for value in values if value).strip()
    if not combined:
        return None
    for transaction_type, markers in TYPE_MARKERS:
        if any(marker in combined for marker in markers):
            return transaction_type
    return None


def _value(row: dict[str, str], mapping: dict[str, str], key: str) -> str | None:
    column = mapping.get(key)
    if not column:
        return None
    value = row.get(column)
    if value is None:
        return None
    value = str(value).strip()
    return value or None


def _clean_identifier(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = re.sub(r"\s+", " ", value).strip()
    return cleaned or None


def _clean_ticker(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = value.strip().upper().replace(" ", "")
    return cleaned or None


def normalize_rows(
    table: ParsedTable,
    mapping: dict[str, str],
    *,
    account_currency: str = "NOK",
    row_limit: int | None = None,
) -> list[NormalizedImportRow]:
    detection: Detection = table.detection
    output: list[NormalizedImportRow] = []
    for index, raw_row in enumerate(table.rows, start=detection.header_row + 2):
        raw = {
            str(column["key"]): (raw_row[position] if position < len(raw_row) else "")
            for position, column in enumerate(table.columns)
        }
        if not any(str(value).strip() for value in raw.values()):
            continue
        date_raw = _value(raw, mapping, "trade_date")
        parsed_date: date | None = None
        date_error: str | None = "Missing date"
        date_warning: str | None = None
        if date_raw:
            parsed_date, date_error = parse_date(date_raw, detection.date_format)
            if date_error and "fallback" in date_error.lower():
                date_warning = date_error
                date_error = None
        type_raw = _value(raw, mapping, "type")
        notes = _value(raw, mapping, "notes")
        transaction_type = detect_transaction_type(type_raw, notes)
        quantity = parse_amount(_value(raw, mapping, "quantity") or "", detection.decimal_separator)
        price = parse_amount(_value(raw, mapping, "price") or "", detection.decimal_separator)
        total = parse_amount(_value(raw, mapping, "total") or "", detection.decimal_separator)
        fee = parse_amount(_value(raw, mapping, "fee") or "", detection.decimal_separator) or ZERO
        tax = (
            parse_amount(_value(raw, mapping, "tax_withheld") or "", detection.decimal_separator)
            or ZERO
        )
        fx_rate = parse_amount(_value(raw, mapping, "fx_rate") or "", detection.decimal_separator)
        currency_raw = _value(raw, mapping, "currency")
        currency = (
            re.sub(r"[^A-Za-z]", "", currency_raw).upper()[:3] if currency_raw else account_currency
        )
        if len(currency) != 3:
            currency = account_currency
        pay_raw = _value(raw, mapping, "pay_date")
        pay_date: date | None = None
        if pay_raw:
            pay_date, _ = parse_date(pay_raw, detection.date_format)

        issues: list[str] = []
        warnings: list[str] = []
        if date_error:
            issues.append(date_error)
        if date_warning:
            warnings.append(date_warning)
        if not transaction_type:
            if total is not None and total < 0 and quantity and quantity > 0:
                transaction_type = TransactionType.BUY
                warnings.append("Type inferred from negative cash amount; confirm.")
            else:
                issues.append(
                    "Unknown transaction type"
                    + (f" ({type_raw})" if type_raw else "")
                    + ". Map a type column or check the description."
                )
        isin = _clean_identifier(_value(raw, mapping, "isin"))
        if isin:
            isin = isin.upper().replace(" ", "")
        ticker = _clean_ticker(_value(raw, mapping, "ticker"))
        name = _clean_identifier(_value(raw, mapping, "name"))

        if transaction_type:
            ttype = transaction_type
            if ttype in (TransactionType.BUY, TransactionType.SELL):
                if not quantity or quantity == 0:
                    issues.append("Buy/sell row has no quantity.")
                else:
                    quantity = abs(quantity)
                if total is None and price is not None and quantity is not None:
                    total = price * quantity
                elif price is None and total is not None and quantity:
                    price = total / quantity
                if total is None:
                    issues.append("Buy/sell row has no amount or price.")
                else:
                    total = abs(total)
                    warnings.extend(_direction_warnings(type_raw, total, quantity))
                if not isin and not ticker and not name:
                    issues.append("Buy/sell row cannot identify a security.")
            elif ttype == TransactionType.DIVIDEND:
                if not isin and not ticker and not name:
                    issues.append("Dividend row cannot identify a security.")
                if total is None and price is not None and quantity is not None:
                    total = abs(price) * abs(quantity)
                if total is None:
                    if price is not None:
                        total = abs(price)
                    else:
                        issues.append("Dividend row has no amount.")
                else:
                    total = abs(total)
                if quantity is not None:
                    quantity = abs(quantity)
                if price is None and quantity and quantity > 0 and total is not None:
                    price = total / quantity
                tax = abs(tax)
                fee = abs(fee)
            elif ttype in (TransactionType.DEPOSIT, TransactionType.WITHDRAWAL):
                if total is None:
                    issues.append("Cash transfer has no amount.")
                else:
                    total = abs(total)
                quantity = None
                price = None
            elif ttype == TransactionType.FEE:
                if total is None:
                    total = abs(fee) if fee else None
                if total is None:
                    issues.append("Fee row has no amount.")
                else:
                    total = abs(total)
                quantity = None
                price = None
            elif ttype == TransactionType.SPLIT:
                if not quantity or quantity == 0:
                    issues.append("Split row has no quantity.")
                else:
                    quantity = abs(quantity)
                total = ZERO
                price = ZERO
            elif ttype == TransactionType.FX:
                if total is None:
                    issues.append("FX row has no amount.")
                else:
                    total = abs(total)
                warnings.append("FX rows are recorded but cash conversion needs manual review.")
            fee = abs(fee)
            if currency == "NOK" and fx_rate is None:
                fx_rate = Decimal("1")
            if (
                currency != "NOK"
                and fx_rate is None
                and ttype
                in (
                    TransactionType.BUY,
                    TransactionType.SELL,
                    TransactionType.DIVIDEND,
                    TransactionType.FEE,
                )
            ):
                warnings.append(
                    "Foreign-currency row has no FX rate; a dated rate will be looked up."
                )
        external_ref = _clean_identifier(_value(raw, mapping, "external_ref"))
        output.append(
            NormalizedImportRow(
                row_number=index,
                raw=raw,
                trade_date=parsed_date,
                type=transaction_type.value if transaction_type else None,
                isin=isin,
                ticker=ticker,
                name=name,
                quantity=quantity,
                price=price,
                total=total,
                currency=currency,
                fee=dec(fee),
                fx_rate=fx_rate,
                tax_withheld=dec(tax),
                external_ref=external_ref,
                notes=notes,
                pay_date=pay_date,
                issues=issues,
                warnings=warnings,
            )
        )
        if row_limit is not None and len(output) >= row_limit:
            break
    return output


def _direction_warnings(
    type_raw: str | None, total: Decimal, quantity: Decimal | None
) -> list[str]:
    warnings: list[str] = []
    if type_raw and total < 0:
        warnings.append("Amount is negative while the type says buy/sell; absolute value was used.")
    return warnings


def summarize(rows: list[NormalizedImportRow]) -> dict[str, int]:
    return {
        "rows": len(rows),
        "with_issues": sum(1 for row in rows if row.issues),
        "foreign": sum(1 for row in rows if row.currency != "NOK"),
        "dividends": sum(1 for row in rows if row.type == TransactionType.DIVIDEND.value),
    }
