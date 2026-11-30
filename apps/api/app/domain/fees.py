"""Configurable brokerage fees and whole-share purchases."""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_FLOOR, Decimal

from app.domain.money import ZERO, money


@dataclass(frozen=True)
class FeeSchedule:
    """A transparent flat + percentage schedule entered by the user.

    The app ships no broker fee assumptions. ``entered_by_user=False`` means calculations
    show a confirmation warning and charge zero rather than inventing a fee.
    """

    entered_by_user: bool = False
    fixed_fee: Decimal = ZERO
    rate_bps: Decimal = ZERO
    minimum_fee: Decimal = ZERO
    maximum_fee: Decimal | None = None

    @property
    def is_configured(self) -> bool:
        """True once the user has acknowledged a schedule, including a genuinely free one."""
        return self.entered_by_user


@dataclass(frozen=True)
class TradeEstimate:
    shares: int
    price_nok: Decimal
    gross_nok: Decimal
    fee_nok: Decimal
    total_nok: Decimal
    leftover_nok: Decimal

    @property
    def fee_drag(self) -> Decimal:
        return self.fee_nok / self.gross_nok if self.gross_nok > 0 else ZERO


def fee_for(amount_nok: Decimal, schedule: FeeSchedule) -> Decimal:
    """Fee for a trade whose gross value is ``amount_nok``."""
    if amount_nok <= 0:
        return ZERO
    if not schedule.entered_by_user:
        return ZERO
    proportional = amount_nok * schedule.rate_bps / Decimal("10000")
    fee = schedule.fixed_fee + proportional
    fee = max(fee, schedule.minimum_fee)
    if schedule.maximum_fee is not None:
        fee = min(fee, schedule.maximum_fee)
    return money(fee)


def estimate_buy(budget_nok: Decimal, price_nok: Decimal, schedule: FeeSchedule) -> TradeEstimate:
    """Largest whole-share purchase that fits budget including fees.

    Total cost is monotonically non-decreasing in share count, so a bounded binary search
    is exact and avoids looping over expensive stocks.
    """

    if price_nok <= 0 or budget_nok <= 0:
        return TradeEstimate(0, price_nok, ZERO, ZERO, ZERO, money(budget_nok))

    upper = int((budget_nok / price_nok).to_integral_value(rounding=ROUND_FLOOR))
    low, high = 0, upper
    best = 0
    while low <= high:
        mid = (low + high) // 2
        gross = money(price_nok * mid)
        total = gross + fee_for(gross, schedule)
        if total <= budget_nok:
            best = mid
            low = mid + 1
        else:
            high = mid - 1

    gross = money(price_nok * best)
    fee = fee_for(gross, schedule)
    total = gross + fee
    return TradeEstimate(
        shares=best,
        price_nok=price_nok,
        gross_nok=gross,
        fee_nok=fee,
        total_nok=total,
        leftover_nok=money(budget_nok - total),
    )


def fee_pct(amount_nok: Decimal, schedule: FeeSchedule) -> Decimal:
    if amount_nok <= 0:
        return ZERO
    return fee_for(amount_nok, schedule) / amount_nok
