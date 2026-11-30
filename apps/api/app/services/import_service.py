"""Import preview, resolution, commit and undo orchestration."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.schemas import (
    ImportBatchOut,
    ImportColumnOut,
    ImportCommitOut,
    ImportDetectionOut,
    ImportPreviewOut,
    ImportPreviewSummaryOut,
    ImportProfileCreate,
    ImportProfileOut,
    ImportRowOut,
    InstrumentMatchOut,
    ResolveImportRowRequest,
)
from app.db import utcnow
from app.domain.enums import DataSource, DividendStatus, DividendType, ImportStatus
from app.domain.money import money
from app.importers.ai_extract import (
    AIImportError,
    ai_available,
    identity_mapping,
    parse_pdf_with_ai,
    provider_label,
    suggest_mapping,
)
from app.importers.holdings import (
    field_table,
    fund_ticker,
    looks_like_holdings,
    read_holdings,
    snapshot_date,
)
from app.importers.mapping import (
    FIELD_BY_KEY,
    FIELDS,
    auto_map,
    mapping_warnings,
    nordnet_probable,
    normalize_header,
)
from app.importers.normalize import NormalizedImportRow, normalize_rows
from app.importers.table import Detection, ParsedTable, parse_table
from app.models import (
    Account,
    Dividend,
    ImportBatch,
    ImportProfile,
    Instrument,
    InstrumentAlias,
    Position,
    Price,
    Transaction,
)
from app.services.fingerprint import transaction_fingerprint
from app.services.portfolio_service import _latest_fx_for, rebuild_and_store_positions
from app.services.settings_service import get_active_account, get_user_settings
from app.services.snapshot_service import create_event_snapshot

PREVIEW_ROW_LIMIT = 500


class ImportProblem(Exception):
    def __init__(self, message: str, *, status_code: int = 422, preview: Any = None) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.preview = preview


@dataclass
class PreparedRow:
    normalized: NormalizedImportRow
    instrument: Instrument | None
    status: str
    issues: list[str]
    warnings: list[str]
    fingerprint: str | None
    fx_rate: Decimal | None


def _account_for(db: Session, account_id: int | None) -> Account:
    settings = get_user_settings(db)
    account = (
        db.get(Account, account_id) if account_id is not None else get_active_account(db, settings)
    )
    if account is None:
        raise ImportProblem(
            "Create an account before importing.",
            status_code=409,
        )
    if account.archived:
        raise ImportProblem("The selected account is archived.", status_code=422)
    return account


def _table_from_batch(batch: ImportBatch) -> ParsedTable:
    payload = batch.preview_payload or {}
    detection_data = payload.get("detection")
    if not detection_data:
        raise ImportProblem("This import preview is no longer available.", status_code=410)
    detection = Detection(
        format=str(detection_data["format"]),
        encoding=str(detection_data["encoding"]),
        delimiter=detection_data.get("delimiter"),
        header_row=int(detection_data["header_row"]),
        decimal_separator=str(detection_data["decimal_separator"]),
        date_format=str(detection_data["date_format"]),
        date_format_label=str(
            detection_data.get("date_format_label", detection_data["date_format"])
        ),
        sheet=detection_data.get("sheet"),
        confidence_notes=tuple(detection_data.get("confidence_notes", [])),
    )
    return ParsedTable(
        filename=batch.filename,
        sha256=batch.sha256,
        detection=detection,
        columns=list(payload.get("columns", [])),
        rows=list(payload.get("rows", [])),
    )


def create_preview(
    db: Session,
    *,
    data: bytes,
    filename: str,
    account_id: int | None = None,
) -> ImportPreviewOut:
    account = _account_for(db, account_id)
    if len(data) > 8 * 1024 * 1024:
        raise ImportProblem("Files are limited to 8 MB.")
    sha = hashlib.sha256(data).hexdigest()
    if filename.lower().endswith(".pdf"):
        try:
            table = parse_pdf_with_ai(data, filename, sha256=sha)
        except AIImportError as exc:
            raise ImportProblem(str(exc)) from exc
        mapping = identity_mapping(table)
    else:
        try:
            table = parse_table(data, filename, sha256=sha)
        except ValueError as exc:
            raise ImportProblem(str(exc)) from exc
        mapping = auto_map(table.columns)
    snapshot_prices: list[dict[str, Any]] = []
    if not filename.lower().endswith(".pdf") and looks_like_holdings(table.columns, mapping):
        table, snapshot_prices = _holdings_to_rows(db, table, account)
        mapping = dict(HOLDINGS_MAPPING)
    elif not filename.lower().endswith(".pdf"):
        unmatched = [c for c in table.columns if str(c["key"]) not in mapping.values()]
        if unmatched and len(mapping) < len(FIELD_BY_KEY) and ai_available():
            # Some columns did not match a known header name; let the AI fill the gaps.
            try:
                ai_mapping = suggest_mapping(table.columns, mapping)
            except AIImportError as exc:
                note = f"AI column mapping was not available: {exc}"
            else:
                added = len(ai_mapping) - len(mapping)
                mapping = ai_mapping
                note = (
                    f"AI ({provider_label()}) mapped {added} column(s) the header names did "
                    "not match. Check them below."
                    if added
                    else "AI could not find more columns to map."
                )
            table = replace(
                table,
                detection=replace(
                    table.detection,
                    confidence_notes=(*table.detection.confidence_notes, note),
                ),
            )
    batch = ImportBatch(
        filename=filename,
        sha256=sha,
        format_detected=table.detection.format,
        row_count=len(table.rows),
        status=ImportStatus.PREVIEWED.value,
        mapping=mapping,
        preview_payload={
            "detection": table.detection.as_dict(),
            "columns": table.columns,
            "rows": table.rows,
            "suggested_profile": (
                "Nordnet (public headers, unverified)"
                if nordnet_probable([str(column["label"]) for column in table.columns])
                else None
            ),
            "snapshot_prices": snapshot_prices,
        },
        account_id=account.id,
    )
    db.add(batch)
    db.commit()
    db.refresh(batch)
    return build_preview(db, batch)


HOLDINGS_MAPPING = {
    key: key
    for key in (
        *("trade_date", "type", "isin", "ticker", "name", "quantity"),
        *("price", "total", "currency", "fee", "notes"),
    )
}


def _holdings_to_rows(
    db: Session, table: ParsedTable, account: Account
) -> tuple[ParsedTable, list[dict[str, Any]]]:
    """Turn a holdings list into the buys/sells that bring this account's positions in line.

    Securities not on the list are left alone: brokers export funds and shares separately.
    Securities the app does not know yet are created from the list.
    """
    as_of = snapshot_date(table.filename)
    holdings = read_holdings(table, account.base_currency)
    if not holdings:
        raise ImportProblem("No holdings with units were found in this list.")
    _, by_isin, by_ticker, by_name = _instrument_maps(db)
    rows: list[list[str]] = []
    prices: list[dict[str, Any]] = []
    unchanged = 0
    created = 0
    for holding in holdings:
        instrument = (
            (by_isin.get(holding.isin) if holding.isin else None)
            or (by_ticker.get(holding.ticker) if holding.ticker else None)
            or (by_name.get(_normalized_alias(holding.name)) if holding.name else None)
        )
        if instrument is None:
            ticker = holding.ticker or fund_ticker(holding.name or holding.isin or "")
            instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
            if instrument is None:
                instrument = Instrument(
                    ticker=ticker,
                    name=holding.name or ticker,
                    isin=holding.isin if holding.isin and len(holding.isin) == 12 else None,
                    currency=holding.currency,
                    exchange="",
                    active=True,
                )
                db.add(instrument)
                db.flush()
                created += 1
            if holding.name and _normalized_alias(holding.name) != _normalized_alias(ticker):
                db.add(
                    InstrumentAlias(
                        instrument_id=instrument.id, alias=holding.name, source="IMPORT"
                    )
                )
            by_ticker[instrument.ticker.upper()] = instrument
            if holding.name:
                by_name[_normalized_alias(holding.name)] = instrument
        if holding.last_price is not None and holding.last_price > 0:
            prices.append(
                {
                    "instrument_id": instrument.id,
                    "date": as_of.isoformat(),
                    "close": str(holding.last_price),
                    "currency": holding.currency,
                }
            )
        position = db.scalar(
            select(Position).where(
                Position.account_id == account.id, Position.instrument_id == instrument.id
            )
        )
        held = position.quantity if position else Decimal("0")
        held_cost = position.cost_basis if position else Decimal("0")
        change = holding.quantity - held
        if change == 0:
            unchanged += 1
            continue
        quantity = abs(change)
        if change > 0:
            kind = "Buy"
            total: Decimal | None = None
            if (
                holding.cost_value is not None
                and holding.currency == account.base_currency
                and holding.cost_value - held_cost > 0
            ):
                total = holding.cost_value - held_cost
            elif holding.cost_price is not None:
                total = holding.cost_price * quantity
            elif holding.last_price is not None:
                total = holding.last_price * quantity
        else:
            kind = "Sell"
            unit = holding.last_price or holding.cost_price
            total = unit * quantity if unit is not None else None
        if total is None:
            continue
        price = total / quantity
        values = {
            "trade_date": as_of.isoformat(),
            "type": kind,
            "isin": instrument.isin or "",
            "ticker": instrument.ticker,
            "name": holding.name or instrument.name,
            "quantity": str(quantity.normalize()),
            "price": str(price.quantize(Decimal("0.000001"))),
            "total": str(total.quantize(Decimal("0.01"))),
            "currency": holding.currency,
            "fee": "0",
            "notes": f"From holdings list {as_of.isoformat()}",
        }
        rows.append([values.get(field.key, "") for field in FIELDS])
    db.commit()
    notes = [
        f"Holdings list dated {as_of.isoformat()}: {len(rows)} change(s) bring your positions "
        f"in line with it; {unchanged} already match.",
        "Securities not on this list are left as they are.",
    ]
    if created:
        notes.append(f"{created} new security(ies) added from the list.")
    if prices:
        notes.append("The list's prices are saved when you import.")
    converted = field_table(
        filename=table.filename,
        sha256=table.sha256,
        rows=rows,
        fmt="Holdings list",
        notes=tuple(notes),
    )
    return converted, prices


def _apply_snapshot_prices(db: Session, prices: list[dict[str, Any]]) -> None:
    for item in prices:
        try:
            instrument_id = int(item["instrument_id"])
            day = date.fromisoformat(str(item["date"]))
            close = Decimal(str(item["close"]))
        except (KeyError, ValueError, ArithmeticError):
            continue
        if db.get(Instrument, instrument_id) is None:
            continue
        row = db.scalar(
            select(Price).where(Price.instrument_id == instrument_id, Price.date == day)
        )
        if row is None:
            db.add(
                Price(
                    instrument_id=instrument_id,
                    date=day,
                    close=close,
                    currency=str(item.get("currency") or "NOK"),
                    provider="import",
                )
            )
        else:
            row.close = close


def _normalized_alias(value: str) -> str:
    return normalize_header(value)


def _instrument_maps(
    db: Session,
) -> tuple[
    dict[int, Instrument], dict[str, Instrument], dict[str, Instrument], dict[str, Instrument]
]:
    instruments = {i.id: i for i in db.scalars(select(Instrument)).all()}
    by_isin: dict[str, Instrument] = {}
    by_ticker: dict[str, Instrument] = {}
    by_name: dict[str, Instrument] = {}
    for instrument in instruments.values():
        if instrument.isin:
            by_isin[instrument.isin.upper()] = instrument
        by_ticker[instrument.ticker.upper()] = instrument
        by_name.setdefault(_normalized_alias(instrument.name), instrument)
    aliases = db.scalars(select(InstrumentAlias)).all()
    for alias in aliases:
        alias_instrument = instruments.get(alias.instrument_id)
        if alias_instrument is not None:
            by_name.setdefault(_normalized_alias(alias.alias), alias_instrument)
    return instruments, by_isin, by_ticker, by_name


def _resolve_instrument(
    row: NormalizedImportRow,
    *,
    by_isin: dict[str, Instrument],
    by_ticker: dict[str, Instrument],
    by_name: dict[str, Instrument],
) -> tuple[Instrument | None, list[str]]:
    warnings: list[str] = []
    if row.isin and row.isin.upper() in by_isin:
        return by_isin[row.isin.upper()], warnings
    if row.ticker:
        ticker = row.ticker.upper()
        if ticker in by_ticker:
            return by_ticker[ticker], warnings
        base = ticker.split(".")[0]
        matches = [instrument for key, instrument in by_ticker.items() if key.split(".")[0] == base]
        if len(matches) == 1:
            warnings.append(
                f"Ticker {row.ticker} matched {matches[0].ticker} by base symbol; confirm."
            )
            return matches[0], warnings
    for candidate in (row.name, row.isin, row.ticker):
        if candidate:
            instrument = by_name.get(_normalized_alias(candidate))
            if instrument is not None:
                return instrument, warnings
    return None, warnings


def _prepare_rows(
    db: Session,
    *,
    batch: ImportBatch,
    mapping: dict[str, str],
) -> list[PreparedRow]:
    account = db.get(Account, batch.account_id) if batch.account_id else None
    if account is None:
        raise ImportProblem("The account for this import no longer exists.", status_code=409)
    table = _table_from_batch(batch)
    normalized = normalize_rows(
        table,
        mapping,
        account_currency=account.base_currency,
    )
    instruments, by_isin, by_ticker, by_name = _instrument_maps(db)
    _ = instruments
    existing = db.scalars(select(Transaction).where(Transaction.account_id == account.id)).all()
    existing_fingerprints = {txn.fingerprint: txn for txn in existing}
    existing_refs: dict[str, Transaction] = {
        ref.casefold(): txn for txn in existing if (ref := (txn.external_ref or "")).strip()
    }
    seen_fingerprints: dict[str, int] = {}
    prepared: list[PreparedRow] = []

    for row in normalized:
        warnings = list(row.warnings)
        issues = list(row.issues)
        instrument, match_warnings = _resolve_instrument(
            row, by_isin=by_isin, by_ticker=by_ticker, by_name=by_name
        )
        warnings.extend(match_warnings)
        needs_instrument = row.type in ("BUY", "SELL", "DIVIDEND", "SPLIT")
        if needs_instrument and instrument is None:
            issues.append("No matching instrument. Resolve this row before committing.")
        fx_rate = row.fx_rate
        if row.currency != "NOK" and fx_rate is None and row.trade_date is not None:
            fx_rate = _latest_fx_for(db, row.currency, row.trade_date)
            if fx_rate is None:
                issues.append(
                    f"No FX rate for {row.currency}→NOK on or before "
                    f"{row.trade_date.isoformat()}. Refresh FX data or map an FX-rate column."
                )
            else:
                warnings.append(f"FX rate {row.currency}→NOK looked up from the local cache.")
        elif row.currency == "NOK":
            fx_rate = Decimal("1")

        fingerprint = None
        if row.trade_date and row.type:
            instrument_key = (
                (instrument.isin or instrument.ticker)
                if instrument
                else (row.isin or row.ticker or "CASH")
            )
            fingerprint = transaction_fingerprint(
                account_id=account.id,
                type=row.type,
                trade_date=row.trade_date,
                instrument_key=instrument_key,
                quantity=row.quantity,
                total=row.total,
                currency=row.currency,
                external_ref=row.external_ref,
                tax_withheld=row.tax_withheld,
            )

        status = "new"
        if issues:
            status = "needs_review"
        elif fingerprint and fingerprint in existing_fingerprints:
            status = "duplicate"
        elif row.external_ref and row.external_ref.casefold() in existing_refs:
            existing_txn = existing_refs[row.external_ref.casefold()]
            if existing_txn.fingerprint != fingerprint:
                issues.append(
                    "The broker reference already exists with different transaction details."
                )
                status = "conflict"
            else:
                status = "duplicate"
        elif fingerprint and fingerprint in seen_fingerprints:
            issues.append(f"Duplicate of row {seen_fingerprints[fingerprint]} in this file.")
            status = "duplicate"
        if fingerprint:
            seen_fingerprints.setdefault(fingerprint, row.row_number)
        prepared.append(
            PreparedRow(
                normalized=row,
                instrument=instrument,
                status=status,
                issues=list(dict.fromkeys(issues)),
                warnings=list(dict.fromkeys(warnings)),
                fingerprint=fingerprint,
                fx_rate=fx_rate,
            )
        )
    return prepared


def _to_row_out(row: PreparedRow) -> ImportRowOut:
    normalized = row.normalized
    instrument = row.instrument
    return ImportRowOut(
        row_number=normalized.row_number,
        status=row.status,
        trade_date=normalized.trade_date,
        type=normalized.type,
        ticker=normalized.ticker or (instrument.ticker if instrument else None),
        isin=normalized.isin or (instrument.isin if instrument else None),
        name=normalized.name or (instrument.name if instrument else None),
        quantity=normalized.quantity,
        price=normalized.price,
        total=normalized.total,
        currency=normalized.currency,
        fee=normalized.fee,
        fx_rate=row.fx_rate,
        tax_withheld=normalized.tax_withheld,
        pay_date=normalized.pay_date,
        external_ref=normalized.external_ref,
        notes=normalized.notes,
        instrument=(
            InstrumentMatchOut(
                id=instrument.id,
                ticker=instrument.ticker,
                name=instrument.name,
                currency=instrument.currency,
                isin=instrument.isin,
            )
            if instrument
            else None
        ),
        fingerprint=row.fingerprint,
        issues=row.issues,
        warnings=row.warnings,
    )


def build_preview(db: Session, batch: ImportBatch) -> ImportPreviewOut:
    if batch.status != ImportStatus.PREVIEWED.value:
        raise ImportProblem("Only a pending preview can be viewed.", status_code=409)
    table = _table_from_batch(batch)
    mapping = {
        key: value for key, value in (batch.mapping or {}).items() if key in FIELD_BY_KEY and value
    }
    prepared = _prepare_rows(db, batch=batch, mapping=mapping)
    required_messages = mapping_warnings(mapping)
    counts = {"new": 0, "duplicate": 0, "conflict": 0, "needs_review": 0}
    for row in prepared:
        counts[row.status] = counts.get(row.status, 0) + 1
    suggestions = (batch.preview_payload or {}).get("suggested_profile")
    duplicate_batch = db.scalar(
        select(ImportBatch)
        .where(
            ImportBatch.sha256 == batch.sha256,
            ImportBatch.status == ImportStatus.COMMITTED.value,
            ImportBatch.id != batch.id,
        )
        .order_by(ImportBatch.id)
        .limit(1)
    )
    warnings: list[str] = []
    if duplicate_batch:
        warnings.append(
            f"This exact file was already committed as import #{duplicate_batch.id}. "
            "Its rows will be treated as duplicates."
        )
    if suggestions:
        warnings.append(
            "Nordnet-like headers detected. This preset is based on public column names, not "
            "a verified export; check every mapping below."
        )
    if counts["needs_review"]:
        warnings.append(
            f"{counts['needs_review']} row(s) need resolution or correction before import."
        )
    if counts["conflict"]:
        warnings.append(f"{counts['conflict']} row(s) conflict with existing transactions.")
    if counts["duplicate"]:
        warnings.append(f"{counts['duplicate']} row(s) already exist and will be skipped.")
    if any(row.normalized.currency != "NOK" for row in prepared):
        warnings.append(
            "Foreign-currency values are converted using the statement rate or the cached "
            "Norges Bank rate for the trade date."
        )
    used_fields = {value: key for key, value in mapping.items()}
    columns = [
        ImportColumnOut(
            key=str(column["key"]),
            label=str(column["label"]),
            index=int(column["index"]),
            samples=[str(sample) for sample in column.get("samples", [])],
            suggested_field=used_fields.get(str(column["key"])),
        )
        for column in table.columns
    ]
    can_commit = not required_messages and counts["needs_review"] == 0 and counts["conflict"] == 0
    return ImportPreviewOut(
        id=batch.id,
        filename=batch.filename,
        sha256=batch.sha256,
        uploaded_at=batch.created_at,
        account_id=batch.account_id,
        detection=ImportDetectionOut(**table.detection.as_dict()),
        columns=columns,
        mapping=mapping,
        required_missing=required_messages,
        rows=[_to_row_out(row) for row in prepared[:PREVIEW_ROW_LIMIT]],
        rows_truncated=len(prepared) > PREVIEW_ROW_LIMIT,
        total_rows=len(prepared),
        summary=ImportPreviewSummaryOut(
            total=len(prepared),
            new=counts["new"],
            duplicates=counts["duplicate"],
            conflicts=counts["conflict"],
            needs_review=counts["needs_review"],
        ),
        can_commit=can_commit,
        warnings=warnings,
        suggested_profile=suggestions,
        duplicate_of_batch_id=duplicate_batch.id if duplicate_batch else None,
    )


def remap_preview(
    db: Session,
    batch_id: int,
    *,
    mapping: dict[str, str | None],
    decimal_separator: str | None,
    date_format: str | None,
    save_profile_name: str | None = None,
) -> ImportPreviewOut:
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise ImportProblem("Import preview not found.", status_code=404)
    if batch.status != ImportStatus.PREVIEWED.value:
        raise ImportProblem("This import is no longer editable.", status_code=409)
    columns = {str(column["key"]) for column in (batch.preview_payload or {}).get("columns", [])}
    unknown_targets = [key for key in mapping if key not in FIELD_BY_KEY]
    if unknown_targets:
        raise ImportProblem("Unknown mapping target(s): " + ", ".join(unknown_targets))
    for value in mapping.values():
        if value and value not in columns:
            raise ImportProblem(f"Mapped column {value!r} is not present in this file.")
    cleaned = {key: value for key, value in mapping.items() if value}
    batch.mapping = cleaned
    payload = batch.preview_payload or {}
    detection = dict(payload.get("detection", {}))
    if decimal_separator:
        detection["decimal_separator"] = decimal_separator
    if date_format:
        detection["date_format"] = date_format
        detection["date_format_label"] = date_format
    payload["detection"] = detection
    batch.preview_payload = payload
    if save_profile_name:
        profile = db.scalar(select(ImportProfile).where(ImportProfile.name == save_profile_name))
        config = {
            "mapping": cleaned,
            "decimal_separator": detection.get("decimal_separator"),
            "date_format": detection.get("date_format"),
            "columns": sorted(columns),
        }
        if profile is None:
            db.add(
                ImportProfile(
                    name=save_profile_name,
                    format=batch.format_detected,
                    config=config,
                )
            )
        else:
            profile.config = config
            profile.format = batch.format_detected
    db.commit()
    db.refresh(batch)
    return build_preview(db, batch)


def resolve_rows(db: Session, batch_id: int, payload: ResolveImportRowRequest) -> ImportPreviewOut:
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise ImportProblem("Import preview not found.", status_code=404)
    if batch.status != ImportStatus.PREVIEWED.value:
        raise ImportProblem("This import is no longer editable.", status_code=409)
    mapping = {
        key: value for key, value in (batch.mapping or {}).items() if key in FIELD_BY_KEY and value
    }
    prepared = _prepare_rows(db, batch=batch, mapping=mapping)
    row = next(
        (
            candidate
            for candidate in prepared
            if candidate.normalized.row_number == payload.row_number
        ),
        None,
    )
    if row is None:
        raise ImportProblem("Row not found in this file.", status_code=404)
    if payload.instrument_id is not None and payload.new_instrument is not None:
        raise ImportProblem("Choose an existing instrument or create a new one, not both.")
    instrument: Instrument | None
    if payload.new_instrument is not None:
        new = payload.new_instrument
        existing_ticker = db.scalar(select(Instrument).where(Instrument.ticker.ilike(new.ticker)))
        if existing_ticker is not None:
            instrument = existing_ticker
        else:
            isin = new.isin.upper().strip() if new.isin else row.normalized.isin
            if isin:
                conflict = db.scalar(select(Instrument).where(Instrument.isin == isin))
                if conflict is not None:
                    raise ImportProblem(
                        f"ISIN {isin} is already assigned to {conflict.ticker}.",
                        status_code=409,
                    )
            instrument = Instrument(
                ticker=new.ticker.upper().strip(),
                name=new.name,
                currency=new.currency,
                exchange=new.exchange,
                isin=isin,
                sector=new.sector,
                country=new.country,
                dividend_policy_flag=new.dividend_policy_flag,
                is_etf=new.is_etf,
                active=True,
            )
            db.add(instrument)
            db.flush()
    elif payload.instrument_id is not None:
        instrument = db.get(Instrument, payload.instrument_id)
        if instrument is None:
            raise ImportProblem("Selected instrument not found.", status_code=404)
    else:
        raise ImportProblem("Select an existing instrument or create one.")
    if instrument is None:  # pragma: no cover - defended by the branches above
        raise ImportProblem("Selected instrument not found.")
    identifiers = [
        value
        for value in (row.normalized.isin, row.normalized.ticker, row.normalized.name)
        if value
    ]
    for identifier in identifiers:
        existing_alias = db.scalar(
            select(InstrumentAlias).where(InstrumentAlias.alias.ilike(identifier))
        )
        if existing_alias is not None and existing_alias.instrument_id != instrument.id:
            continue
        if existing_alias is None:
            db.add(
                InstrumentAlias(
                    instrument_id=instrument.id,
                    alias=identifier.strip(),
                    source="IMPORT",
                )
            )
    db.commit()
    return build_preview(db, batch)


def commit_import(
    db: Session,
    batch_id: int,
    *,
    account_id: int | None,
    skip_invalid: bool,
) -> ImportCommitOut:
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise ImportProblem("Import preview not found.", status_code=404)
    if batch.status == ImportStatus.COMMITTED.value:
        raise ImportProblem(
            f"Import #{batch.id} is already committed. Undo it before importing again.",
            status_code=409,
        )
    if batch.status != ImportStatus.PREVIEWED.value:
        raise ImportProblem("This import cannot be committed.", status_code=409)
    account = _account_for(db, account_id or batch.account_id)
    batch.account_id = account.id
    mapping = {
        key: value for key, value in (batch.mapping or {}).items() if key in FIELD_BY_KEY and value
    }
    missing = mapping_warnings(mapping)
    if missing:
        raise ImportProblem("; ".join(missing), status_code=422)
    prepared = _prepare_rows(db, batch=batch, mapping=mapping)
    blocking = [row for row in prepared if row.status in ("needs_review", "conflict")]
    if blocking and not skip_invalid:
        preview = build_preview(db, batch)
        raise ImportProblem(
            f"{len(blocking)} row(s) still need attention. Resolve them or explicitly skip "
            "invalid rows.",
            status_code=409,
            preview=preview,
        )
    conflicts = [row for row in prepared if row.status == "conflict"]
    if conflicts:
        raise ImportProblem(
            "Conflicting broker references cannot be skipped automatically; review them first.",
            status_code=409,
        )
    snapshot_prices = list((batch.preview_payload or {}).get("snapshot_prices") or [])
    new_rows = [row for row in prepared if row.status == "new"]
    duplicates = len([row for row in prepared if row.status == "duplicate"])
    invalid_skipped = len([row for row in prepared if row.status == "needs_review"])

    transactions: list[Transaction] = []
    dividend_links: list[tuple[Transaction, PreparedRow]] = []
    try:
        for row in new_rows:
            n = row.normalized
            if n.trade_date is None or n.type is None:
                continue
            transaction = Transaction(
                account_id=account.id,
                instrument_id=row.instrument.id if row.instrument else None,
                type=n.type,
                trade_date=n.trade_date,
                quantity=n.quantity,
                price=n.price,
                currency=n.currency,
                fee=n.fee,
                fee_currency=n.currency,
                fx_rate=row.fx_rate,
                total=n.total,
                tax_withheld=n.tax_withheld,
                source=DataSource.BROKER.value,
                import_batch_id=batch.id,
                external_ref=n.external_ref,
                notes=n.notes,
                fingerprint=row.fingerprint
                or transaction_fingerprint(
                    account_id=account.id,
                    type=n.type,
                    trade_date=n.trade_date,
                    instrument_key=(
                        (row.instrument.isin or row.instrument.ticker)
                        if row.instrument
                        else (n.isin or n.ticker or "CASH")
                    ),
                    quantity=n.quantity,
                    total=n.total,
                    currency=n.currency,
                    external_ref=n.external_ref,
                    tax_withheld=n.tax_withheld,
                ),
            )
            db.add(transaction)
            transactions.append(transaction)
            if n.type == "DIVIDEND" and row.instrument is not None:
                dividend_links.append((transaction, row))
        db.flush()
        for transaction, row in dividend_links:
            n = row.normalized
            if row.instrument is None or n.trade_date is None:
                continue
            amount_per_share = (
                n.price
                if n.price is not None
                else (n.total / n.quantity if n.total is not None and n.quantity else n.total)
            )
            if amount_per_share is None:
                amount_per_share = Decimal("0")
            dividend_type = (
                DividendType.VARIABLE.value
                if row.instrument.dividend_policy_flag in ("VARIABLE", "SPECIAL", "MIXED")
                else DividendType.REGULAR.value
            )
            db.add(
                Dividend(
                    instrument_id=row.instrument.id,
                    ex_date=n.trade_date,
                    pay_date=n.pay_date or n.trade_date,
                    amount=money(amount_per_share),
                    currency=n.currency,
                    type=dividend_type,
                    status=DividendStatus.PAID.value,
                    provider=f"import-{batch.id}",
                    transaction_id=transaction.id,
                    import_batch_id=batch.id,
                )
            )
        _apply_snapshot_prices(db, snapshot_prices)
        batch.status = ImportStatus.COMMITTED.value
        batch.imported_count = len(transactions)
        batch.skipped_count = duplicates + invalid_skipped
        batch.failed_count = 0
        batch.imported_at = utcnow()
        batch.mapping = mapping
        batch.result_payload = {
            "imported": len(transactions),
            "duplicates_skipped": duplicates,
            "invalid_skipped": invalid_skipped,
        }
        batch.preview_payload = {
            "detection": (batch.preview_payload or {}).get("detection"),
            "columns": [
                {
                    "key": column.get("key"),
                    "label": column.get("label"),
                    "index": column.get("index"),
                    "samples": [],
                }
                for column in (batch.preview_payload or {}).get("columns", [])
            ],
            "rows": [],
            "suggested_profile": (batch.preview_payload or {}).get("suggested_profile"),
        }
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        failed = db.get(ImportBatch, batch.id)
        if failed is not None:
            failed.status = ImportStatus.FAILED.value
            failed.error = "A duplicate or conflicting transaction was detected during commit."
            db.commit()
        raise ImportProblem(
            "The import was rolled back because a duplicate or conflicting transaction "
            "appeared while saving.",
            status_code=409,
        ) from exc
    except Exception:
        db.rollback()
        raise

    rebuild_and_store_positions(db)
    snapshot_id: int | None = None
    warnings: list[str] = []
    if transactions:
        try:
            snapshot = create_event_snapshot(db, account_id=account.id)
            snapshot_id = snapshot.id
        except Exception:
            warnings.append("The import committed, but the history snapshot could not be created.")
    elif snapshot_prices:
        warnings.append("Your positions already matched the list; its prices were saved.")
    else:
        warnings.append("Nothing new was imported; duplicate rows were skipped.")
    message = (
        f"{len(transactions)} transaction(s) imported"
        + (f", {duplicates} duplicate(s) skipped" if duplicates else "")
        + (f", {invalid_skipped} invalid row(s) skipped" if invalid_skipped else "")
        + "."
    )
    return ImportCommitOut(
        batch_id=batch.id,
        imported=len(transactions),
        duplicates_skipped=duplicates,
        invalid_skipped=invalid_skipped,
        warnings=warnings,
        snapshot_id=snapshot_id,
        message=message,
    )


def list_batches(db: Session) -> list[ImportBatchOut]:
    rows = db.scalars(select(ImportBatch).order_by(ImportBatch.created_at.desc())).all()
    return [
        ImportBatchOut(
            id=batch.id,
            filename=batch.filename,
            sha256=batch.sha256,
            format_detected=batch.format_detected,
            row_count=batch.row_count,
            imported_count=batch.imported_count,
            skipped_count=batch.skipped_count,
            failed_count=batch.failed_count,
            status=batch.status,
            imported_at=batch.imported_at,
            created_at=batch.created_at,
            account_id=batch.account_id,
        )
        for batch in rows
    ]


def undo_import(db: Session, batch_id: int) -> Any:
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise ImportProblem("Import batch not found.", status_code=404)
    if batch.status != ImportStatus.COMMITTED.value:
        raise ImportProblem("Only a committed import can be undone.", status_code=409)
    transaction_ids = [
        row.id
        for row in db.scalars(
            select(Transaction).where(Transaction.import_batch_id == batch.id)
        ).all()
    ]
    dividend_rows = db.scalars(select(Dividend).where(Dividend.import_batch_id == batch.id)).all()
    for dividend in dividend_rows:
        db.delete(dividend)
    if transaction_ids:
        db.execute(delete(Transaction).where(Transaction.id.in_(transaction_ids)))
    batch.status = ImportStatus.UNDONE.value
    batch.failed_count = len(transaction_ids)
    db.commit()
    rebuild_and_store_positions(db)
    snapshot_id: int | None = None
    try:
        snapshot = create_event_snapshot(db, account_id=batch.account_id)
        snapshot_id = snapshot.id
    except Exception:
        snapshot_id = None
    return {
        "batch_id": batch.id,
        "removed_transactions": len(transaction_ids),
        "removed_dividends": len(dividend_rows),
        "snapshot_id": snapshot_id,
        "message": (
            f"Import #{batch.id} undone. Removed {len(transaction_ids)} transaction(s) and "
            f"{len(dividend_rows)} dividend record(s)."
        ),
    }


def create_profile(db: Session, payload: ImportProfileCreate) -> ImportProfileOut:
    existing = db.scalar(select(ImportProfile).where(ImportProfile.name == payload.name))
    config = {
        "mapping": {k: v for k, v in payload.mapping.items() if v},
        "decimal_separator": payload.decimal_separator,
        "date_format": payload.date_format,
    }
    if existing is None:
        existing = ImportProfile(name=payload.name, format=payload.format, config=config)
        db.add(existing)
    else:
        existing.config = config
        existing.format = payload.format
    db.commit()
    db.refresh(existing)
    return ImportProfileOut(
        id=existing.id,
        name=existing.name,
        format=existing.format,
        config=existing.config,
        updated_at=existing.updated_at,
    )


def list_profiles(db: Session) -> list[ImportProfileOut]:
    rows = db.scalars(select(ImportProfile).order_by(ImportProfile.name)).all()
    return [
        ImportProfileOut(
            id=profile.id,
            name=profile.name,
            format=profile.format,
            config=profile.config,
            updated_at=profile.updated_at,
        )
        for profile in rows
    ]


def transaction_to_match(instrument: Instrument) -> InstrumentMatchOut:
    return InstrumentMatchOut(
        id=instrument.id,
        ticker=instrument.ticker,
        name=instrument.name,
        currency=instrument.currency,
        isin=instrument.isin,
    )
