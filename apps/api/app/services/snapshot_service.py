"""Event and monthly portfolio snapshots used by history and scorecard views."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import utcnow
from app.domain.enums import SnapshotKind
from app.models import PortfolioSnapshot
from app.services.portfolio_service import load_portfolio_summary


def _snapshot_payload(summary: Any) -> dict[str, Any]:
    holdings = [
        {
            "instrument_id": holding.instrument_id,
            "ticker": holding.ticker,
            "name": holding.name,
            "quantity": str(holding.quantity),
            "price": str(holding.price),
            "currency": holding.currency,
            "value_nok": str(holding.market_value_nok),
            "cost_basis_nok": str(holding.cost_basis_nok),
            "weight": str(holding.weight),
            "sector": holding.sector,
            "country": holding.country,
            "health_status": holding.health_status,
        }
        for holding in summary.holdings
    ]
    account_ids = [account.id for account in summary.accounts]
    return {
        "holdings": holdings,
        "metrics": {
            "contributions_nok": str(summary.contributions_nok),
            "withdrawals_nok": str(summary.withdrawals_nok),
            "invested_nok": str(summary.holdings_value_nok),
            "income_ttm_nok": str(summary.income_ttm_nok),
            "projected_income_nok": str(summary.projected_income_nok),
            "unrealized_pl_nok": str(summary.unrealized_pl_nok),
            "realized_pl_nok": str(summary.realized_pl_nok),
            "holdings_count": summary.holdings_count,
            "largest_ticker": summary.largest_ticker,
            "largest_weight": str(summary.largest_weight),
            "hhi": str(summary.hhi),
            "xirr": str(summary.since_inception_xirr) if summary.since_inception_xirr else None,
            "time_weighted_return": (
                str(summary.time_weighted_return) if summary.time_weighted_return else None
            ),
            "health_counts": summary.health_counts.model_dump(),
        },
        "accounts": account_ids,
    }


def create_event_snapshot(
    db: Session,
    *,
    kind: SnapshotKind = SnapshotKind.EVENT,
    account_id: int | None = None,
    as_of: datetime | None = None,
) -> PortfolioSnapshot:
    summary = load_portfolio_summary(db, as_of=as_of or utcnow(), account_id=account_id)
    payload = _snapshot_payload(summary)
    snapshot = PortfolioSnapshot(
        as_of=(as_of or utcnow()).astimezone(UTC),
        kind=kind.value,
        total_value=summary.total_value_nok,
        cash=summary.cash_nok,
        cost_basis=summary.cost_basis_nok,
        dividend_yield=summary.current_yield,
        income_ttm=summary.income_ttm_nok,
        holdings=payload["holdings"],
        metrics=payload["metrics"],
        accounts=payload["accounts"],
    )
    db.add(snapshot)
    db.commit()
    db.refresh(snapshot)
    return snapshot


def latest_monthly_snapshot(db: Session) -> PortfolioSnapshot | None:
    return db.scalar(
        select(PortfolioSnapshot)
        .where(PortfolioSnapshot.kind == SnapshotKind.MONTHLY.value)
        .order_by(PortfolioSnapshot.as_of.desc())
        .limit(1)
    )
