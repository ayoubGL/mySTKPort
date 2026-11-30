"""Exact-money helpers. No monetary calculation in domain code uses binary floats."""

from __future__ import annotations

from decimal import ROUND_HALF_EVEN, Decimal, InvalidOperation

ZERO = Decimal("0")
ONE = Decimal("1")
MONEY_PLACES = Decimal("0.01")
QTY_PLACES = Decimal("0.00000001")
RATE_PLACES = Decimal("0.000001")


def dec(value: object, default: Decimal = ZERO) -> Decimal:
    if value is None:
        return default
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return default


def money(value: Decimal | int | float | str) -> Decimal:
    return dec(value).quantize(MONEY_PLACES, rounding=ROUND_HALF_EVEN)


def quantity(value: Decimal | int | float | str) -> Decimal:
    return dec(value).quantize(QTY_PLACES, rounding=ROUND_HALF_EVEN)


def rate(value: Decimal | int | float | str) -> Decimal:
    return dec(value).quantize(RATE_PLACES, rounding=ROUND_HALF_EVEN)


def safe_div(numerator: Decimal, denominator: Decimal, default: Decimal = ZERO) -> Decimal:
    if denominator == 0:
        return default
    return numerator / denominator


def percent(numerator: Decimal, denominator: Decimal) -> Decimal:
    """Fraction (e.g. 0.052), not percentage points."""
    return safe_div(numerator, denominator)


def clamp(value: Decimal, low: Decimal, high: Decimal) -> Decimal:
    return max(low, min(high, value))
