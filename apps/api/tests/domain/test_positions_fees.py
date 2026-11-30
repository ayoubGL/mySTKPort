"""Exact cash/position reconstruction and fee estimator tests."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from app.domain.enums import TransactionType
from app.domain.fees import FeeSchedule, estimate_buy, fee_for
from app.domain.positions import TransactionRecord, rebuild_positions

DAY = date(2026, 1, 1)


def txn(
    txid: int,
    kind: TransactionType,
    *,
    quantity: str | None = None,
    price: str | None = None,
    total: str | None = None,
    fee: str = "0",
    tax: str = "0",
    instrument_id: int | None = 1,
    days: int = 0,
) -> TransactionRecord:
    return TransactionRecord(
        id=txid,
        account_id=1,
        instrument_id=instrument_id,
        type=kind.value,
        trade_date=DAY + timedelta(days=days),
        quantity=Decimal(quantity) if quantity is not None else None,
        price=Decimal(price) if price is not None else None,
        total=Decimal(total) if total is not None else None,
        fee=Decimal(fee),
        tax_withheld=Decimal(tax),
    )


def test_moving_average_cost_cash_and_realized_pl() -> None:
    result = rebuild_positions(
        [
            txn(1, TransactionType.DEPOSIT, total="10000"),
            txn(2, TransactionType.BUY, quantity="10", price="100", fee="10"),
            txn(3, TransactionType.BUY, quantity="10", price="120"),
            txn(4, TransactionType.DIVIDEND, quantity="20", price="2", tax="6"),
            txn(5, TransactionType.SELL, quantity="5", price="130", fee="5"),
            txn(6, TransactionType.SPLIT, quantity="15"),
        ]
    )
    position = result.positions[(1, 1)]
    assert position.quantity == Decimal("30")
    assert position.cost_basis_nok == Decimal("1657.50")
    assert position.realized_pl_nok == Decimal("92.50")
    assert position.dividends_gross_nok == Decimal("40.00")
    assert position.total_fees_nok == Decimal("15.00")
    assert result.cash_by_account[1] == Decimal("8469.00")
    assert result.contributions_by_account[1] == Decimal("10000.00")


def test_oversell_is_capped_and_warned() -> None:
    result = rebuild_positions(
        [
            txn(1, TransactionType.DEPOSIT, total="1000"),
            txn(2, TransactionType.BUY, quantity="1", price="100"),
            txn(3, TransactionType.SELL, quantity="5", price="120"),
        ]
    )
    assert (1, 1) not in result.positions
    assert any("exceeds held quantity" in warning for warning in result.warnings)
    assert result.cash_by_account[1] == Decimal("1020.00")


def test_transaction_order_does_not_matter() -> None:
    rows = [
        txn(1, TransactionType.DEPOSIT, total="1000"),
        txn(2, TransactionType.BUY, quantity="2", price="100", days=1),
        txn(3, TransactionType.BUY, quantity="1", price="120", days=2),
    ]
    a = rebuild_positions(rows)
    b = rebuild_positions(list(reversed(rows)))
    assert a.cash_by_account == b.cash_by_account
    assert a.positions[(1, 1)].quantity == b.positions[(1, 1)].quantity
    assert a.positions[(1, 1)].cost_basis_nok == b.positions[(1, 1)].cost_basis_nok


def test_fee_schedule_flat_rate_minimum_and_cap() -> None:
    schedule = FeeSchedule(
        entered_by_user=True,
        fixed_fee=Decimal("5"),
        rate_bps=Decimal("20"),
        minimum_fee=Decimal("10"),
        maximum_fee=Decimal("100"),
    )
    assert fee_for(Decimal("1000"), schedule) == Decimal("10.00")
    assert fee_for(Decimal("10000"), schedule) == Decimal("25.00")
    assert fee_for(Decimal("1000000"), schedule) == Decimal("100.00")
    assert fee_for(Decimal("0"), schedule) == Decimal("0")


def test_unconfirmed_fee_schedule_charges_zero() -> None:
    schedule = FeeSchedule(entered_by_user=False, fixed_fee=Decimal("99"))
    assert fee_for(Decimal("1000"), schedule) == Decimal("0")


def test_whole_share_estimator_never_exceeds_budget() -> None:
    schedule = FeeSchedule(
        entered_by_user=True,
        fixed_fee=Decimal("10"),
        minimum_fee=Decimal("10"),
    )
    estimate = estimate_buy(Decimal("1000"), Decimal("99"), schedule)
    assert estimate.shares == 10
    assert estimate.gross_nok + estimate.fee_nok <= Decimal("1000")
    assert estimate.leftover_nok == Decimal("0.00")
    bigger = estimate_buy(Decimal("999"), Decimal("99"), schedule)
    assert bigger.total_nok <= Decimal("999")
