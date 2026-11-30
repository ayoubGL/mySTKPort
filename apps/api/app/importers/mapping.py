"""Column targets, fuzzy auto-mapping, and reusable profile helpers."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass


@dataclass(frozen=True)
class FieldSpec:
    key: str
    label: str
    required: bool
    help: str
    aliases: tuple[str, ...]


FIELDS: tuple[FieldSpec, ...] = (
    FieldSpec(
        "trade_date",
        "Trade date",
        True,
        "The date the transaction happened.",
        (
            "trade date",
            "date",
            "dato",
            "handelsdag",
            "transaction date",
            "bokforingsdag",
            "tidspunkt",
        ),
    ),
    FieldSpec(
        "type",
        "Transaction type",
        True,
        "Buy, sell, dividend, deposit, withdrawal, fee, FX or split.",
        (
            "type",
            "transaksjonstype",
            "transaction type",
            "activity",
            "handling",
            "transaksjon",
            "corporate action",
        ),
    ),
    FieldSpec(
        "isin",
        "ISIN",
        False,
        "Best identifier for matching a security.",
        ("isin", "isin code", "isin nummer"),
    ),
    FieldSpec(
        "ticker",
        "Ticker / symbol",
        False,
        "Includes exchange suffix when available (for example EQNR.OL).",
        ("ticker", "symbol", "ticker symbol", "instrument id", "security symbol", "short name"),
    ),
    FieldSpec(
        "name",
        "Security name",
        False,
        "Used for matching when no ISIN or ticker is present.",
        (
            "name",
            "security",
            "security name",
            "instrument",
            "instrument name",
            "verdipapir",
            "papir",
            "aksje",
            "fund name",
        ),
    ),
    FieldSpec(
        "quantity",
        "Quantity / shares",
        False,
        "Number of shares; sign is normalised by transaction type.",
        ("quantity", "shares", "antall", "antal", "units", "volume", "volum"),
    ),
    FieldSpec(
        "price",
        "Price per share",
        False,
        "Unit price in the transaction currency.",
        ("price", "kurs", "unit price", "share price", "pris", "price per share"),
    ),
    FieldSpec(
        "total",
        "Gross amount",
        False,
        "Trade value, gross dividend or cash amount, excluding fees.",
        (
            "total",
            "amount",
            "belop",
            "total amount",
            "gross amount",
            "kjopsverdi",
            "salgsverdi",
            "proceeds",
            "value",
            "sum",
            "net amount",
            "transaksjon belop",
        ),
    ),
    FieldSpec(
        "currency",
        "Currency",
        False,
        "Transaction currency. Defaults to the account currency when absent.",
        ("currency", "valuta", "ccy", "trade currency", "instrument currency"),
    ),
    FieldSpec(
        "fee",
        "Fees",
        False,
        "Commission and other transaction fees (not withholding tax).",
        ("fee", "fees", "commission", "kurtasje", "avgift", "avgifter", "totale avgifter"),
    ),
    FieldSpec(
        "fx_rate",
        "FX rate",
        False,
        "Account currency per one unit of transaction currency.",
        ("fx rate", "exchange rate", "vekslingskurs", "valutakurs", "fx"),
    ),
    FieldSpec(
        "tax_withheld",
        "Withholding tax",
        False,
        "Tax withheld at source, if the statement reports it.",
        (
            "withholding tax",
            "tax withheld",
            "withheld tax",
            "utbytteskat",
            "skatt",
            "tax",
        ),
    ),
    FieldSpec(
        "external_ref",
        "Broker reference",
        False,
        "Helps detect overlapping exports and conflicts.",
        (
            "id",
            "reference",
            "external ref",
            "sluttseddelnummer",
            "order id",
            "transaction id",
            "transaksjon id",
            "bordokument",
            "borkod",
        ),
    ),
    FieldSpec(
        "pay_date",
        "Payment date",
        False,
        "For dividends: when cash was paid.",
        ("payment date", "pay date", "betalingsdato", "utbyttedato", "paydato"),
    ),
    FieldSpec(
        "notes",
        "Description / notes",
        False,
        "Any free text from the statement.",
        ("notes", "description", "tekst", "beskrivelse", "memo", "text", "detaljer"),
    ),
)

FIELD_BY_KEY = {field.key: field for field in FIELDS}


def normalize_header(value: str) -> str:
    folded = value.lower().replace("ø", "o").replace("æ", "ae").replace("å", "a")
    normalized = unicodedata.normalize("NFKD", folded)
    ascii_value = normalized.encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", ascii_value).strip()


def auto_map(columns: list[dict[str, object]]) -> dict[str, str]:
    headers = [(str(column["key"]), normalize_header(str(column["label"]))) for column in columns]
    used: set[str] = set()
    mapping: dict[str, str] = {}
    for field in FIELDS:
        best_key: str | None = None
        best_score = 0
        for key, normalized in headers:
            if key in used or not normalized:
                continue
            score = 0
            for alias in field.aliases:
                alias_norm = normalize_header(alias)
                if normalized == alias_norm:
                    score = max(score, 100 + len(alias_norm))
                elif alias_norm in normalized or normalized in alias_norm:
                    score = max(score, 40 + len(alias_norm))
            if score > best_score:
                best_score = score
                best_key = key
        if best_key is not None and best_score >= 40:
            mapping[field.key] = best_key
            used.add(best_key)
    return mapping


def mapping_warnings(mapping: dict[str, str]) -> list[str]:
    warnings: list[str] = []
    if "trade_date" not in mapping:
        warnings.append("Map a trade date column before importing.")
    if "type" not in mapping:
        warnings.append("Map a transaction-type column before importing.")
    if not any(key in mapping for key in ("isin", "ticker", "name")):
        warnings.append("Map at least one of ISIN, ticker or security name.")
    if not any(key in mapping for key in ("total", "price", "quantity")):
        warnings.append("Map at least one of amount, price or quantity.")
    return warnings


def nordnet_probable(headers: list[str]) -> bool:
    normalized = {normalize_header(header) for header in headers}
    markers = {"transaksjonstype", "handelsdag", "sluttseddelnummer", "verdipapir"}
    return len(normalized & markers) >= 2
