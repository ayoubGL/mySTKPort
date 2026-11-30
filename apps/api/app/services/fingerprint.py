"""Stable transaction fingerprints for idempotent imports and manual entry."""

from __future__ import annotations

import hashlib
import json
from datetime import date
from decimal import Decimal

from app.domain.money import dec


def normalize_decimal(value: Decimal | None) -> str:
    if value is None:
        return ""
    return format(dec(value).normalize(), "f")


def transaction_fingerprint(
    *,
    account_id: int,
    type: str,
    trade_date: date,
    instrument_key: str | None,
    quantity: Decimal | None,
    total: Decimal | None,
    currency: str,
    external_ref: str | None = None,
    tax_withheld: Decimal | None = None,
) -> str:
    payload = {
        "account": account_id,
        "type": type.upper(),
        "date": trade_date.isoformat(),
        "instrument": (instrument_key or "").strip().upper(),
        "quantity": normalize_decimal(quantity),
        "total": normalize_decimal(total),
        "currency": currency.upper(),
        "external_ref": (external_ref or "").strip(),
        "tax_withheld": normalize_decimal(tax_withheld),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()
