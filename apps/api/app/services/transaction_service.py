"""Manual transaction entry, editing and deletion."""

from __future__ import annotations

from contextlib import suppress
from decimal import Decimal

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.schemas import (
    ManualTransactionCreate,
    ManualTransactionOut,
    TransactionListOut,
    TransactionOut,
    TransactionUpdate,
)
from app.db import utcnow
from app.domain.enums import DataSource, DividendStatus, DividendType, TransactionType
from app.domain.money import ZERO, money
from app.models import Account, Dividend, Instrument, Price, Transaction
from app.services.fingerprint import transaction_fingerprint
from app.services.portfolio_service import _latest_fx_for, rebuild_and_store_positions
from app.services.snapshot_service import create_event_snapshot

INSTRUMENT_TYPES = {
    TransactionType.BUY.value,
    TransactionType.SELL.value,
    TransactionType.DIVIDEND.value,
    TransactionType.SPLIT.value,
}


class TransactionProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _instrument_for(db: Session, payload: ManualTransactionCreate) -> Instrument | None:
    ttype = payload.type
    if ttype not in INSTRUMENT_TYPES:
        return None
    if not payload.instrument_ticker:
        raise TransactionProblem(f"{ttype.replace('_', ' ').title()} transactions need a ticker.")
    ticker = payload.instrument_ticker.strip().upper()
    instrument = db.scalar(select(Instrument).where(func.upper(Instrument.ticker) == ticker))
    if instrument is None:
        instrument = Instrument(
            ticker=ticker,
            name=(payload.instrument_name or ticker).strip(),
            exchange=ticker.rsplit(".", 1)[-1] if "." in ticker else "",
            currency=(payload.instrument_currency or payload.currency).upper(),
            sector=payload.instrument_sector,
            country=payload.instrument_country,
            dividend_policy_flag="UNKNOWN",
            active=True,
        )
        db.add(instrument)
        db.flush()
    else:
        if payload.instrument_name and instrument.name == instrument.ticker:
            instrument.name = payload.instrument_name
        if payload.instrument_sector and not instrument.sector:
            instrument.sector = payload.instrument_sector
        if payload.instrument_country and not instrument.country:
            instrument.country = payload.instrument_country
    return instrument


def _totals(
    payload: ManualTransactionCreate,
) -> tuple[Decimal | None, Decimal | None, Decimal | None, Decimal, Decimal]:
    ttype = payload.type
    quantity = payload.quantity
    price = payload.price
    total = payload.total
    fee = money(payload.fee or ZERO)
    tax = money(payload.tax_withheld or ZERO)

    if ttype in (TransactionType.BUY.value, TransactionType.SELL.value):
        if quantity is None or quantity <= 0:
            raise TransactionProblem("Quantity must be greater than zero.")
        if total is None and price is not None:
            total = money(quantity * price)
        if price is None and total is not None:
            price = total / quantity
        if total is None or price is None:
            raise TransactionProblem("Enter a price or total amount.")
        total = money(abs(total))
        price = price.copy_abs()
    elif ttype == TransactionType.DIVIDEND.value:
        if total is None and price is not None and quantity is not None:
            total = money(price * quantity)
        if total is None and price is not None:
            total = money(price)
        if total is None or total <= 0:
            raise TransactionProblem("Enter the gross dividend amount.")
        total = money(abs(total))
        if quantity is not None:
            quantity = quantity.copy_abs()
        if price is None and quantity and quantity > 0:
            price = total / quantity
        fee = ZERO
    elif ttype in (TransactionType.DEPOSIT.value, TransactionType.WITHDRAWAL.value):
        if total is None or total <= 0:
            raise TransactionProblem("Enter a positive cash amount.")
        total = money(total)
        quantity = None
        price = None
    elif ttype == TransactionType.FEE.value:
        total = money(total if total is not None else fee)
        if total <= 0:
            raise TransactionProblem("Enter a positive fee amount.")
        quantity = None
        price = None
    elif ttype == TransactionType.SPLIT.value:
        if quantity is None or quantity <= 0:
            raise TransactionProblem("Enter the number of added shares from the split.")
        total = ZERO
        price = ZERO
    elif ttype == TransactionType.FX.value:
        if total is None or total <= 0:
            raise TransactionProblem("Enter the exchanged amount.")
        total = money(total)
        quantity = None
        price = None
    else:
        raise TransactionProblem("Unsupported transaction type.")
    return quantity, price, total, fee, tax


def create_manual_transaction(
    db: Session, payload: ManualTransactionCreate
) -> ManualTransactionOut:
    account = db.get(Account, payload.account_id)
    if account is None:
        raise TransactionProblem("Account not found.", status_code=404)
    if payload.type in ("DEPOSIT", "WITHDRAWAL") and payload.currency != account.base_currency:
        raise TransactionProblem(
            f"Cash transfers must use the account currency ({account.base_currency})."
        )
    instrument = _instrument_for(db, payload)
    quantity, price, total, fee, tax = _totals(payload)
    currency = payload.currency.upper()
    fx_rate = payload.fx_rate
    if currency == account.base_currency:
        fx_rate = Decimal("1")
    elif fx_rate is None:
        fx_rate = _latest_fx_for(db, currency, payload.trade_date)
        if fx_rate is None:
            raise TransactionProblem(
                f"No {currency}→{account.base_currency} FX rate is cached for this date. "
                "Refresh FX data or enter the rate."
            )
    fingerprint = transaction_fingerprint(
        account_id=account.id,
        type=payload.type,
        trade_date=payload.trade_date,
        instrument_key=(
            (instrument.isin or instrument.ticker) if instrument is not None else "CASH"
        ),
        quantity=quantity,
        total=total,
        currency=currency,
        external_ref=None,
        tax_withheld=tax,
    )
    existing = db.scalar(select(Transaction).where(Transaction.fingerprint == fingerprint))
    if existing is not None:
        raise TransactionProblem(
            "An identical transaction already exists. Nothing was added.",
            status_code=409,
        )
    transaction = Transaction(
        account_id=account.id,
        instrument_id=instrument.id if instrument is not None else None,
        type=payload.type,
        trade_date=payload.trade_date,
        quantity=quantity,
        price=price,
        currency=currency,
        fee=fee,
        fee_currency=account.base_currency,
        fx_rate=fx_rate,
        total=total,
        tax_withheld=tax,
        source=DataSource.MANUAL.value,
        notes=payload.notes,
        fingerprint=fingerprint,
    )
    db.add(transaction)
    db.flush()
    if payload.type == TransactionType.DIVIDEND.value and instrument is not None:
        amount_per_share = price if price is not None else total
        db.add(
            Dividend(
                instrument_id=instrument.id,
                ex_date=payload.trade_date,
                pay_date=payload.trade_date,
                amount=money(amount_per_share or ZERO),
                currency=currency,
                type=(
                    DividendType.VARIABLE.value
                    if instrument.dividend_policy_flag in ("VARIABLE", "SPECIAL", "MIXED")
                    else DividendType.REGULAR.value
                ),
                status=DividendStatus.PAID.value,
                provider=f"manual-{transaction.id}",
                transaction_id=transaction.id,
            )
        )
    if (
        instrument is not None
        and price is not None
        and price > 0
        and payload.type in (TransactionType.BUY.value, TransactionType.SELL.value)
    ):
        has_price = db.scalar(select(Price.id).where(Price.instrument_id == instrument.id).limit(1))
        if has_price is None:
            db.add(
                Price(
                    instrument_id=instrument.id,
                    date=payload.trade_date,
                    close=price,
                    adj_close=price,
                    currency=currency,
                    provider="manual-transaction",
                    fetched_at=utcnow(),
                )
            )
    db.commit()
    db.refresh(transaction)
    rebuild_and_store_positions(db)
    with suppress(Exception):
        create_event_snapshot(db, account_id=account.id)
    ticker = instrument.ticker if instrument is not None else None
    return ManualTransactionOut(
        id=transaction.id,
        fingerprint=transaction.fingerprint,
        type=transaction.type,
        trade_date=transaction.trade_date,
        account_id=transaction.account_id,
        instrument_id=transaction.instrument_id,
        ticker=ticker,
        quantity=transaction.quantity,
        price=transaction.price,
        currency=transaction.currency,
        total=transaction.total,
    )


def _to_out(
    transaction: Transaction, account: Account, instrument: Instrument | None
) -> TransactionOut:
    return TransactionOut(
        id=transaction.id,
        account_id=transaction.account_id,
        account_name=account.name,
        instrument_id=transaction.instrument_id,
        ticker=instrument.ticker if instrument is not None else None,
        instrument_name=instrument.name if instrument is not None else None,
        type=transaction.type,
        trade_date=transaction.trade_date,
        quantity=transaction.quantity,
        price=transaction.price,
        currency=transaction.currency,
        fee=transaction.fee,
        fx_rate=transaction.fx_rate,
        total=transaction.total,
        tax_withheld=transaction.tax_withheld,
        source=transaction.source,
        notes=transaction.notes,
        import_batch_id=transaction.import_batch_id,
        created_at=transaction.created_at,
    )


def list_transactions(
    db: Session, *, account_id: int | None = None, limit: int = 200
) -> TransactionListOut:
    query = select(Transaction).order_by(Transaction.trade_date.desc(), Transaction.id.desc())
    if account_id is not None:
        query = query.where(Transaction.account_id == account_id)
    rows = list(db.scalars(query.limit(limit)).all())
    account_names = {account.id: account for account in db.scalars(select(Account)).all()}
    instrument_names = {
        instrument.id: instrument for instrument in db.scalars(select(Instrument)).all()
    }
    items = [
        _to_out(
            row,
            account_names[row.account_id],
            instrument_names.get(row.instrument_id) if row.instrument_id else None,
        )
        for row in rows
        if row.account_id in account_names
    ]
    return TransactionListOut(items=items, total=len(items))


def update_manual_transaction(
    db: Session, transaction_id: int, payload: TransactionUpdate
) -> TransactionOut:
    transaction = db.get(Transaction, transaction_id)
    if transaction is None:
        raise TransactionProblem("Transaction not found.", status_code=404)
    if transaction.source != DataSource.MANUAL.value:
        raise TransactionProblem(
            "Only manual transactions can be edited. Undo an import to change broker rows.",
            status_code=409,
        )
    account = db.get(Account, transaction.account_id)
    if account is None:
        raise TransactionProblem("Account not found.", status_code=404)
    instrument = (
        db.get(Instrument, transaction.instrument_id) if transaction.instrument_id else None
    )
    before_currency = transaction.currency
    if payload.trade_date is not None:
        transaction.trade_date = payload.trade_date
    if payload.quantity is not None:
        transaction.quantity = payload.quantity
    if payload.price is not None:
        transaction.price = payload.price
    if payload.total is not None:
        transaction.total = payload.total
    if payload.currency is not None:
        transaction.currency = payload.currency.upper()
    if payload.fee is not None:
        transaction.fee = payload.fee
    if payload.tax_withheld is not None:
        transaction.tax_withheld = payload.tax_withheld
    if payload.notes is not None:
        transaction.notes = payload.notes
    if payload.fx_rate is not None:
        transaction.fx_rate = payload.fx_rate
    if transaction.type in (TransactionType.BUY.value, TransactionType.SELL.value):
        if transaction.quantity is None or transaction.quantity <= 0:
            raise TransactionProblem("Quantity must be greater than zero.")
        if transaction.total is None and transaction.price is not None:
            transaction.total = money(transaction.price * transaction.quantity)
        if transaction.total is not None and transaction.quantity:
            transaction.price = transaction.total / transaction.quantity
        if transaction.total is None:
            raise TransactionProblem("Enter a price or total amount.")
        transaction.total = money(abs(transaction.total))
    if transaction.type == TransactionType.DIVIDEND.value:
        if transaction.total is None and transaction.price is not None:
            transaction.total = money(transaction.price * (transaction.quantity or Decimal("1")))
        if transaction.total is None:
            raise TransactionProblem("Enter the gross dividend amount.")
        transaction.total = money(abs(transaction.total))
    if transaction.currency == account.base_currency:
        transaction.fx_rate = Decimal("1")
    elif transaction.currency != before_currency and payload.fx_rate is None:
        transaction.fx_rate = _latest_fx_for(db, transaction.currency, transaction.trade_date)
        if transaction.fx_rate is None:
            raise TransactionProblem(
                "Changing currency needs an FX rate. Refresh FX or enter the rate."
            )
    transaction.fingerprint = transaction_fingerprint(
        account_id=transaction.account_id,
        type=transaction.type,
        trade_date=transaction.trade_date,
        instrument_key=(
            (instrument.isin or instrument.ticker) if instrument is not None else "CASH"
        ),
        quantity=transaction.quantity,
        total=transaction.total,
        currency=transaction.currency,
        external_ref=transaction.external_ref,
        tax_withheld=transaction.tax_withheld,
    )
    duplicate = db.scalar(
        select(Transaction).where(
            Transaction.fingerprint == transaction.fingerprint,
            Transaction.id != transaction.id,
        )
    )
    if duplicate is not None:
        raise TransactionProblem(
            "These changes would duplicate another transaction.", status_code=409
        )
    if transaction.type == TransactionType.DIVIDEND.value and instrument is not None:
        linked = db.scalar(
            select(Dividend).where(Dividend.transaction_id == transaction.id).limit(1)
        )
        if linked is not None:
            linked.amount = transaction.price or transaction.total or ZERO
            linked.currency = transaction.currency
            linked.ex_date = transaction.trade_date
            linked.pay_date = transaction.trade_date
    db.commit()
    db.refresh(transaction)
    rebuild_and_store_positions(db)
    with suppress(Exception):
        create_event_snapshot(db, account_id=account.id)
    account = db.get(Account, transaction.account_id)
    assert account is not None
    return _to_out(transaction, account, instrument)


def delete_manual_transaction(db: Session, transaction_id: int) -> dict[str, object]:
    transaction = db.get(Transaction, transaction_id)
    if transaction is None:
        raise TransactionProblem("Transaction not found.", status_code=404)
    if transaction.source != DataSource.MANUAL.value:
        raise TransactionProblem(
            "Imported transactions are reverted through Import history, not deleted individually.",
            status_code=409,
        )
    account_id = transaction.account_id
    dividends = db.scalars(select(Dividend).where(Dividend.transaction_id == transaction.id)).all()
    for dividend in dividends:
        db.delete(dividend)
    db.execute(delete(Transaction).where(Transaction.id == transaction.id))
    db.commit()
    rebuild_and_store_positions(db)
    snapshot_id = None
    with suppress(Exception):
        snapshot = create_event_snapshot(db, account_id=account_id)
        snapshot_id = snapshot.id
    return {
        "deleted": 1,
        "transaction_id": transaction_id,
        "snapshot_id": snapshot_id,
        "message": "Manual transaction deleted and positions rebuilt.",
    }
