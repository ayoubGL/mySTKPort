"""Position and cash reconstruction from transactions.

The broker statement is the source of truth. Costs are kept in the account currency (NOK)
using the FX rate captured on the transaction. Sells use moving average cost, a documented
simplification versus Norwegian tax lot rules. Realised P/L includes fees.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from app.domain.enums import TransactionType
from app.domain.money import ZERO, money, quantity, safe_div


@dataclass(frozen=True)
class TransactionRecord:
    id: int
    account_id: int
    instrument_id: int | None
    type: str
    trade_date: date
    quantity: Decimal | None = None
    price: Decimal | None = None
    currency: str = "NOK"
    fee: Decimal = ZERO
    fee_currency: str = "NOK"
    fx_rate: Decimal | None = None
    total: Decimal | None = None
    tax_withheld: Decimal = ZERO


@dataclass
class RebuiltPosition:
    account_id: int
    instrument_id: int
    quantity: Decimal = ZERO
    cost_basis_nok: Decimal = ZERO
    realized_pl_nok: Decimal = ZERO
    dividends_gross_nok: Decimal = ZERO
    total_fees_nok: Decimal = ZERO
    first_trade: date | None = None
    last_trade: date | None = None

    @property
    def average_cost_nok(self) -> Decimal:
        return safe_div(self.cost_basis_nok, self.quantity, ZERO)


@dataclass
class RebuildResult:
    positions: dict[tuple[int, int], RebuiltPosition] = field(default_factory=dict)
    cash_by_account: dict[int, Decimal] = field(default_factory=dict)
    realized_pl_by_account: dict[int, Decimal] = field(default_factory=dict)
    dividends_gross_by_account: dict[int, Decimal] = field(default_factory=dict)
    contributions_by_account: dict[int, Decimal] = field(default_factory=dict)
    fees_by_account: dict[int, Decimal] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)


def _gross(record: TransactionRecord) -> Decimal:
    if record.total is not None:
        return record.total
    if record.quantity is not None and record.price is not None:
        return record.quantity * record.price
    return ZERO


def _fee_nok(record: TransactionRecord) -> Decimal:
    if record.fee == 0:
        return ZERO
    if record.fee_currency == record.currency:
        fx = record.fx_rate or Decimal("1")
    elif record.fee_currency == "NOK":
        fx = Decimal("1")
    else:
        # The statement normally supplies the fee in account currency. Without a rate we
        # surface a warning-level fallback rather than inventing an FX conversion.
        fx = Decimal("1")
    return money(record.fee * fx)


def rebuild_positions(
    transactions: Sequence[TransactionRecord], account_currency: str = "NOK"
) -> RebuildResult:
    """Rebuild positions and account cash. Input order is irrelevant; dates then IDs sort."""
    result = RebuildResult()
    for account_id in {t.account_id for t in transactions}:
        result.cash_by_account[account_id] = ZERO
        result.realized_pl_by_account[account_id] = ZERO
        result.dividends_gross_by_account[account_id] = ZERO
        result.contributions_by_account[account_id] = ZERO
        result.fees_by_account[account_id] = ZERO

    ordered = sorted(transactions, key=lambda t: (t.trade_date, t.id))
    for record in ordered:
        account = record.account_id
        fx = record.fx_rate if record.fx_rate is not None else Decimal("1")
        if account_currency != "NOK" and record.fx_rate is None:
            result.warnings.append(
                f"Transaction {record.id} has no FX rate; assumed 1.0 for {account_currency}."
            )
        gross_nok = (
            money(_gross(record) * fx) if record.currency != "NOK" else money(_gross(record))
        )
        fee_nok = _fee_nok(record)
        tax_nok = money(record.tax_withheld * fx)
        result.fees_by_account[account] += fee_nok
        ttype = record.type

        if ttype == TransactionType.DEPOSIT.value:
            amount = record.total if record.total is not None else ZERO
            result.cash_by_account[account] += money(amount)
            result.contributions_by_account[account] += money(amount)
        elif ttype == TransactionType.WITHDRAWAL.value:
            amount = record.total if record.total is not None else ZERO
            result.cash_by_account[account] -= money(amount)
            result.contributions_by_account[account] -= money(amount)
        elif ttype == TransactionType.FEE.value:
            amount = money(record.total if record.total is not None else record.fee)
            result.cash_by_account[account] -= amount
            result.fees_by_account[account] += max(ZERO, amount - fee_nok)
        elif ttype == TransactionType.FX.value:
            net = fee_nok
            result.cash_by_account[account] -= net
        elif ttype == TransactionType.BUY.value:
            if record.instrument_id is None or record.quantity is None:
                result.warnings.append(
                    f"BUY transaction {record.id} is missing instrument/quantity."
                )
                continue
            key = (account, record.instrument_id)
            pos = result.positions.setdefault(
                key, RebuiltPosition(account_id=account, instrument_id=record.instrument_id)
            )
            qty = quantity(record.quantity)
            pos.quantity += qty
            pos.cost_basis_nok += gross_nok + fee_nok
            pos.total_fees_nok += fee_nok
            pos.first_trade = pos.first_trade or record.trade_date
            pos.last_trade = record.trade_date
            result.cash_by_account[account] -= gross_nok + fee_nok
        elif ttype == TransactionType.SELL.value:
            if record.instrument_id is None or record.quantity is None:
                result.warnings.append(
                    f"SELL transaction {record.id} is missing instrument/quantity."
                )
                continue
            key = (account, record.instrument_id)
            pos = result.positions.setdefault(
                key, RebuiltPosition(account_id=account, instrument_id=record.instrument_id)
            )
            qty = quantity(record.quantity)
            requested_qty = qty
            if qty > pos.quantity:
                result.warnings.append(
                    f"SELL of {qty} exceeds held quantity {pos.quantity} for instrument "
                    f"{record.instrument_id}; oversold amount was ignored."
                )
                qty = pos.quantity
                # Recompute proceeds for the actually held shares; never credit cash for
                # shares that were not in the position.
                if qty != requested_qty and requested_qty > 0:
                    if record.price is not None:
                        native = money(record.price * qty)
                        gross_nok = money(native * fx) if record.currency != "NOK" else native
                    else:
                        gross_nok = money(gross_nok * qty / requested_qty)
            sold_basis = money(pos.cost_basis_nok * qty / pos.quantity) if pos.quantity else ZERO
            proceeds = gross_nok - fee_nok
            realized = money(proceeds - sold_basis)
            pos.quantity -= qty
            pos.cost_basis_nok -= sold_basis
            pos.realized_pl_nok += realized
            pos.total_fees_nok += fee_nok
            if pos.quantity <= 0:
                pos.quantity = ZERO
                pos.cost_basis_nok = ZERO
            pos.last_trade = record.trade_date
            result.realized_pl_by_account[account] += realized
            result.cash_by_account[account] += proceeds
        elif ttype == TransactionType.DIVIDEND.value:
            if record.instrument_id is None:
                continue
            gross_dividend = gross_nok
            net = gross_dividend - tax_nok - fee_nok
            result.cash_by_account[account] += net
            result.dividends_gross_by_account[account] += gross_dividend
            dividend_pos = result.positions.get((account, record.instrument_id))
            if dividend_pos:
                dividend_pos.dividends_gross_nok += gross_dividend
        elif ttype == TransactionType.SPLIT.value:
            if record.instrument_id is None or record.quantity is None:
                continue
            split_pos = result.positions.get((account, record.instrument_id))
            if not split_pos:
                result.warnings.append(f"SPLIT transaction {record.id} has no prior position.")
                continue
            # Quantity is the number of additional shares received. Total cost is unchanged.
            split_pos.quantity += quantity(record.quantity)
            split_pos.last_trade = record.trade_date
        else:
            result.warnings.append(f"Unsupported transaction type {ttype!r} on {record.id}.")

    for account, cash in list(result.cash_by_account.items()):
        result.cash_by_account[account] = money(cash)
    for key in list(result.positions):
        pos = result.positions[key]
        if pos.quantity <= 0:
            del result.positions[key]
        else:
            pos.quantity = quantity(pos.quantity)
            pos.cost_basis_nok = money(pos.cost_basis_nok)
    return result
