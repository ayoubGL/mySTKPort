"""One-click import of Nordnet's transactions export.

Preview and commit both take the file itself (stateless). Re-importing a newer export is
safe: rows are recognised by Nordnet's own row id, so only new ones are added. The first
import can replace hand-typed entries for the account, after taking a backup.
"""

from __future__ import annotations

import hashlib
import logging
import re
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.adapters.market_data import build_market_provider
from app.db import utcnow
from app.domain.enums import DataSource, ImportStatus
from app.domain.money import ZERO
from app.importers.nordnet import Draft, NordnetFormatError, Plan, build_plan, parse
from app.models import Account, ImportBatch, Instrument, InstrumentAlias, Transaction
from app.services.fingerprint import transaction_fingerprint
from app.services.portfolio_service import rebuild_and_store_positions
from app.services.settings_service import get_active_account, get_user_settings

log = logging.getLogger(__name__)
TRADE_TYPES = {"BUY", "SELL", "DIVIDEND"}


class NordnetImportProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _plan(data: bytes) -> Plan:
    if len(data) > 8 * 1024 * 1024:
        raise NordnetImportProblem("Files are limited to 8 MB.")
    try:
        return build_plan(parse(data))
    except NordnetFormatError as exc:
        raise NordnetImportProblem(str(exc)) from exc


def _portfolio_number(plan: Plan) -> str | None:
    numbers = {r.portfolio for r in plan.rows if r.portfolio}
    return numbers.pop() if len(numbers) == 1 else None


def _account(db: Session, portfolio: str | None) -> Account | None:
    accounts = list(db.scalars(select(Account).where(Account.archived.is_(False))).all())
    if portfolio:
        for account in accounts:
            if portfolio in account.name:
                return account
    nordnet = [a for a in accounts if "nordnet" in a.name.lower()]
    if len(nordnet) == 1:
        return nordnet[0]
    return get_active_account(db, get_user_settings(db))


def _norm(value: str) -> str:
    return re.sub(r"[^a-z0-9]", "", value.lower())


def _find_instrument(db: Session, isin: str | None, name: str | None) -> Instrument | None:
    if isin:
        found = db.scalar(select(Instrument).where(Instrument.isin == isin))
        if found is not None:
            return found
    if name:
        key = _norm(name)
        for instrument in db.scalars(select(Instrument)).all():
            if _norm(instrument.name) == key:
                return instrument
        alias = db.scalar(select(InstrumentAlias).where(InstrumentAlias.alias == name))
        if alias is not None:
            return alias.instrument
    return None


def _guess_ticker(db: Session, isin: str | None, name: str | None) -> str | None:
    """Ask the market data provider for a quote symbol (by ISIN, then name)."""
    try:
        provider = build_market_provider(get_user_settings(db).providers.market_data)
    except Exception:
        return None
    for query in (isin, name):
        if not query:
            continue
        try:
            results = provider.search(query, limit=5)
        except Exception:
            continue
        usable = [
            r
            for r in results
            if not r.quote_type or r.quote_type.upper() in {"EQUITY", "ETF", "MUTUALFUND"}
        ]
        if isin and isin.startswith("NO"):
            usable.sort(key=lambda r: 0 if r.ticker.upper().endswith(".OL") else 1)
        if usable:
            return usable[0].ticker.upper()
    return None


def _existing_refs(db: Session, account: Account | None) -> set[str]:
    if account is None:
        return set()
    return {
        ref
        for ref in db.scalars(
            select(Transaction.external_ref).where(
                Transaction.account_id == account.id, Transaction.external_ref.like("nordnet:%")
            )
        ).all()
        if ref
    }


def _manual_count(db: Session, account: Account | None) -> int:
    if account is None:
        return 0
    return int(
        db.scalar(
            select(func.count(Transaction.id)).where(
                Transaction.account_id == account.id,
                Transaction.source == DataSource.MANUAL.value,
            )
        )
        or 0
    )


def _money(value: Decimal | None) -> str | None:
    return None if value is None else str(value.quantize(Decimal("0.01")))


def preview(db: Session, data: bytes, filename: str) -> dict[str, Any]:
    plan = _plan(data)
    portfolio = _portfolio_number(plan)
    account = _account(db, portfolio)
    existing = _existing_refs(db, account)
    new = [d for d in plan.drafts if d.external_ref not in existing]
    first_import = not existing
    warnings: list[str] = []
    if first_import and plan.opening_cash != 0:
        warnings.append(
            f"The file starts with {plan.opening_cash} kr already in the account. Export "
            "from the day the account was opened to get everything."
        )

    instruments = []
    seen: set[str] = set()
    for draft in plan.drafts:
        key = draft.isin or draft.name or ""
        if draft.type not in TRADE_TYPES or not key or key in seen:
            continue
        seen.add(key)
        match = _find_instrument(db, draft.isin, draft.name)
        held = plan.holdings.get(draft.isin or "", {})
        instruments.append(
            {
                "isin": draft.isin,
                "name": draft.name,
                "known": match is not None,
                "ticker": match.ticker if match else None,
                "quantity": str(held.get("quantity", "")) if held else None,
            }
        )

    dates = [d.trade_date for d in plan.drafts]
    return {
        "format": "nordnet",
        "filename": filename,
        "portfolio": portfolio,
        "account": {"id": account.id, "name": account.name} if account else None,
        "rows": len(plan.rows),
        "new": len(new),
        "already_imported": len(plan.drafts) - len(new),
        "first_import": first_import,
        "manual_count": _manual_count(db, account) if first_import else 0,
        "date_from": min(dates).isoformat() if dates else None,
        "date_to": max(dates).isoformat() if dates else None,
        "by_type": {
            t: sum(1 for d in new if d.type == t)
            for t in ("BUY", "SELL", "DIVIDEND", "DEPOSIT", "WITHDRAWAL", "FEE")
            if any(d.type == t for d in new)
        },
        "cash": {
            "opening": _money(plan.opening_cash),
            "replayed": _money(plan.replayed_cash),
            "nordnet": _money(plan.final_saldo),
            "matches": plan.cash_matches,
        },
        "holdings": [
            {
                "isin": isin,
                "name": h["name"],
                "quantity": str(h["quantity"]),
                "nordnet_quantity": None
                if h["nordnet_quantity"] is None
                else str(h["nordnet_quantity"]),
                "matches": h["matches"],
            }
            for isin, h in plan.holdings.items()
            if h["quantity"] != 0 or h["nordnet_quantity"] not in (None, 0)
        ],
        "holdings_match": plan.holdings_match,
        "instruments": instruments,
        "problems": plan.problems,
        "warnings": warnings,
        "recent": [
            {
                "date": d.trade_date.isoformat(),
                "type": d.type,
                "name": d.name,
                "quantity": None if d.quantity is None else str(d.quantity.normalize()),
                "amount": _money(d.cash_effect),
            }
            for d in sorted(new, key=lambda d: d.trade_date, reverse=True)[:8]
        ],
    }


def _instrument_for(db: Session, draft: Draft, created: list[Instrument]) -> Instrument:
    found = _find_instrument(db, draft.isin, draft.name)
    if found is not None:
        if draft.isin and not found.isin:
            found.isin = draft.isin
        return found
    ticker = _guess_ticker(db, draft.isin, draft.name)
    if not ticker or db.scalar(select(Instrument).where(Instrument.ticker == ticker)):
        ticker = draft.isin or _norm(draft.name or "unknown")[:32].upper()
    instrument = Instrument(
        ticker=ticker,
        name=draft.name or ticker,
        isin=draft.isin,
        currency=draft.currency,
        exchange=ticker.rsplit(".", 1)[-1] if "." in ticker else "",
        dividend_policy_flag="UNKNOWN",
        is_etf="indeks" in (draft.name or "").lower() or "fond" in (draft.name or "").lower(),
        active=True,
    )
    db.add(instrument)
    db.flush()
    created.append(instrument)
    return instrument


def commit(db: Session, data: bytes, filename: str, *, replace_manual: bool) -> dict[str, Any]:
    plan = _plan(data)
    if plan.problems:
        raise NordnetImportProblem(
            "The file doesn't add up to Nordnet's own balance: " + plan.problems[0]
        )
    portfolio = _portfolio_number(plan)
    account = _account(db, portfolio)
    if account is None:
        account = Account(
            name=f"Nordnet {portfolio or ''}".strip(), type="ASK", base_currency="NOK"
        )
        db.add(account)
        db.flush()
    existing = _existing_refs(db, account)
    new = [d for d in plan.drafts if d.external_ref not in existing]

    backup_name = None
    removed_manual = 0
    if replace_manual and not existing:
        manual = _manual_count(db, account)
        if manual:
            from app.services.backup_service import create_backup

            try:
                backup_name = create_backup().filename
            except Exception as exc:  # never delete without a safety copy
                raise NordnetImportProblem(f"Could not back up before replacing: {exc}") from exc
            db.execute(
                delete(Transaction).where(
                    Transaction.account_id == account.id,
                    Transaction.source == DataSource.MANUAL.value,
                )
            )
            removed_manual = manual

    batch = ImportBatch(
        filename=filename[:300],
        sha256=hashlib.sha256(data).hexdigest(),
        format_detected="NORDNET",
        row_count=len(plan.rows),
        status=ImportStatus.COMMITTED.value,
        account_id=account.id,
        mapping={"preset": "nordnet-transactions"},
    )
    db.add(batch)
    db.flush()

    created: list[Instrument] = []
    for draft in new:
        instrument = (
            _instrument_for(db, draft, created)
            if draft.type in TRADE_TYPES and (draft.isin or draft.name)
            else None
        )
        db.add(
            Transaction(
                account_id=account.id,
                instrument_id=instrument.id if instrument else None,
                type=draft.type,
                trade_date=draft.trade_date,
                quantity=draft.quantity,
                price=draft.price,
                currency=draft.currency,
                fee=draft.fee,
                fee_currency=draft.currency,
                total=draft.total,
                tax_withheld=ZERO,
                source=DataSource.BROKER.value,
                import_batch_id=batch.id,
                external_ref=draft.external_ref,
                notes=draft.notes[:500],
                fingerprint=transaction_fingerprint(
                    account_id=account.id,
                    type=draft.type,
                    trade_date=draft.trade_date,
                    instrument_key=draft.isin or draft.name,
                    quantity=draft.quantity,
                    total=draft.total,
                    currency=draft.currency,
                    external_ref=draft.external_ref,
                ),
            )
        )
    batch.imported_count = len(new)
    batch.skipped_count = len(plan.drafts) - len(new)
    batch.imported_at = utcnow()
    batch.result_payload = {
        "removed_manual": removed_manual,
        "backup": backup_name,
        "cash_matches": plan.cash_matches,
        "nordnet_cash": _money(plan.final_saldo),
    }
    db.commit()
    rebuild_and_store_positions(db)

    prices_note = None
    if created:
        try:
            from app.services.market_data_service import refresh_market_data

            refresh_market_data(db, instrument_ids={i.id for i in created}, include_fx=False)
        except Exception as exc:
            log.warning("price refresh after Nordnet import failed: %s", exc)
            prices_note = "Prices for new holdings will appear after the next price update."
    try:
        from app.services.snapshot_service import create_event_snapshot

        create_event_snapshot(db, account_id=account.id)
    except Exception:
        pass

    return {
        "batch_id": batch.id,
        "account": {"id": account.id, "name": account.name},
        "imported": len(new),
        "skipped": len(plan.drafts) - len(new),
        "removed_manual": removed_manual,
        "backup": backup_name,
        "new_instruments": [{"ticker": i.ticker, "name": i.name} for i in created],
        "cash": {"nordnet": _money(plan.final_saldo), "matches": plan.cash_matches},
        "note": prices_note,
    }
