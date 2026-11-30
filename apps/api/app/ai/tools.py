"""Typed, deterministic tools exposed to the assistant.

Every tool wraps existing app services. Tools never place orders, never fetch authenticated
broker pages and never mutate the portfolio; the only write is the plan generator's normal
idempotent suggestion snapshot when the monthly plan is requested.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from decimal import Decimal, InvalidOperation
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.schemas import IncomeProjectionRequest, WhatIfAddition, WhatIfRemoval, WhatIfRequest
from app.config import get_settings
from app.models import Account, PortfolioSnapshot
from app.services.discover_service import list_candidates
from app.services.health_service import latest_health_for_ticker
from app.services.journal_service import list_facts, search_entries
from app.services.plan_service import generate_plan
from app.services.portfolio_service import load_portfolio_summary
from app.services.projection_service import (
    ProjectionProblem,
    build_goal_projection,
    build_income_projection,
)
from app.services.reporting_service import build_dividends_page, get_holding_detail
from app.services.sandbox_service import SandboxProblem, run_what_if
from app.services.settings_service import get_user_settings

MAX_TOOL_CHARS = 45_000


@dataclass
class ToolResult:
    name: str
    ok: bool
    as_of: str
    source: str
    data: Any
    summary: str
    is_error: bool = False

    def envelope(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "tool": self.name,
            "ok": self.ok,
            "source": self.source,
            "as_of": self.as_of,
            "data": self.data,
        }
        if self.is_error:
            payload["error"] = self.summary
        else:
            payload["summary"] = self.summary
        return payload

    def content(self) -> str:
        text = json.dumps(self.envelope(), ensure_ascii=False, default=str, separators=(",", ":"))
        if len(text) > MAX_TOOL_CHARS:
            envelope = self.envelope()
            preview = json.dumps(envelope.get("data"), ensure_ascii=False, default=str)
            envelope["data"] = {
                "truncated": True,
                "note": "Tool output exceeded the local context budget; preview only.",
                "requested_tool": self.name,
                "preview": preview[: MAX_TOOL_CHARS // 2],
            }
            envelope.pop("summary", None)
            envelope["summary"] = "Tool output was truncated to protect the context budget."
            text = json.dumps(envelope, ensure_ascii=False, default=str, separators=(",", ":"))
        return text


@dataclass
class ToolContext:
    db: Session
    include_journal_context: bool = True


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _money(value: Any) -> str:
    return format(Decimal(str(value)), "f")


def _as_of(value: datetime | date | None) -> str:
    if value is None:
        return _now_iso()
    if isinstance(value, datetime):
        return value.isoformat()
    return value.isoformat()


def _compact_holding(holding: Any) -> dict[str, Any]:
    return {
        "ticker": holding.ticker,
        "name": holding.name,
        "sector": holding.sector,
        "country": holding.country,
        "currency": holding.currency,
        "is_etf": holding.is_etf,
        "quantity": _money(holding.quantity),
        "price": _money(holding.price),
        "price_date": _as_of(holding.price_date) if holding.price_date else None,
        "market_value_nok": _money(holding.market_value_nok),
        "weight": _money(holding.weight),
        "unrealized_pl_nok": _money(holding.unrealized_pl_nok),
        "unrealized_pct": _money(holding.unrealized_pct),
        "income_ttm_nok": _money(holding.income_ttm_nok),
        "projected_income_nok": _money(holding.projected_income_nok),
        "current_yield": _money(holding.current_yield),
        "yield_on_cost": _money(holding.yield_on_cost),
        "health_score": holding.health_score,
        "health_status": holding.health_status,
        "data_warnings": holding.data_warnings,
    }


def _compact_action(action: Any) -> dict[str, Any]:
    return {
        "action": action.action,
        "title": action.title,
        "summary": action.summary,
        "primary_ticker": action.primary_ticker,
        "allocations": [
            {
                "ticker": item.ticker,
                "name": item.name,
                "shares": item.shares,
                "price_nok": _money(item.price_nok),
                "gross_nok": _money(item.gross_nok),
                "fee_nok": _money(item.fee_nok),
                "total_nok": _money(item.total_nok),
                "sector": item.sector,
                "health_status": item.health_status,
            }
            for item in action.allocations
        ],
        "gross_nok": _money(action.gross_nok),
        "fees_nok": _money(action.fees_nok),
        "leftover_nok": _money(action.leftover_nok),
        "fee_drag": _money(action.fee_drag),
        "score": _money(action.score),
        "score_breakdown": action.score_breakdown,
        "before": action.before,
        "after": action.after,
        "rules_fired": [
            {"code": rule.code, "kind": rule.kind, "message": rule.message}
            for rule in action.rules_fired
        ],
        "what_would_change": action.what_would_change,
    }


def _portfolio_core(summary: Any, *, include_holdings: bool = True) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "as_of": _as_of(summary.as_of),
        "base_currency": summary.currency,
        "demo_mode": summary.demo_mode,
        "total_value_nok": _money(summary.total_value_nok),
        "holdings_value_nok": _money(summary.holdings_value_nok),
        "cash_nok": _money(summary.cash_nok),
        "cost_basis_nok": _money(summary.cost_basis_nok),
        "unrealized_pl_nok": _money(summary.unrealized_pl_nok),
        "unrealized_pct": _money(summary.unrealized_pct),
        "realized_pl_nok": _money(summary.realized_pl_nok),
        "income_ttm_nok": _money(summary.income_ttm_nok),
        "projected_income_nok": _money(summary.projected_income_nok),
        "current_yield": _money(summary.current_yield),
        "yield_on_cost": _money(summary.yield_on_cost),
        "total_return_pct": _money(summary.total_return_pct),
        "since_inception_xirr": (
            _money(summary.since_inception_xirr)
            if summary.since_inception_xirr is not None
            else None
        ),
        "time_weighted_return": (
            _money(summary.time_weighted_return)
            if summary.time_weighted_return is not None
            else None
        ),
        "contributions_nok": _money(summary.contributions_nok),
        "withdrawals_nok": _money(summary.withdrawals_nok),
        "holdings_count": summary.holdings_count,
        "largest_ticker": summary.largest_ticker,
        "largest_weight": _money(summary.largest_weight),
        "hhi": _money(summary.hhi),
        "foreign_currency_weight": _money(summary.foreign_currency_weight),
        "cash_weight": _money(summary.cash_weight),
        "health_counts": summary.health_counts.model_dump(),
        "weighted_health_score": (
            _money(summary.weighted_health_score)
            if summary.weighted_health_score is not None
            else None
        ),
        "sector_weights": {key: _money(value) for key, value in summary.sector_weights.items()},
        "country_weights": {key: _money(value) for key, value in summary.country_weights.items()},
        "currency_weights": {key: _money(value) for key, value in summary.currency_weights.items()},
        "income_by_month": [
            {"month": item.month, "amount_nok": _money(item.amount_nok)}
            for item in summary.income_by_month
        ],
        "benchmark": (
            _compact_benchmark(summary.benchmark) if summary.benchmark is not None else None
        ),
        "tax": summary.tax.model_dump(mode="json") if summary.tax is not None else None,
        "alerts": [
            {
                "severity": alert.severity,
                "category": alert.category,
                "title": alert.title,
                "message": alert.message,
            }
            for alert in summary.alerts
        ],
        "concentration_warnings": summary.concentration_warnings,
        "data_quality": summary.data_quality.model_dump(mode="json"),
        "active_account": (
            summary.active_account.model_dump(mode="json") if summary.active_account else None
        ),
    }
    if include_holdings:
        payload["holdings"] = [_compact_holding(item) for item in summary.holdings]
    return payload


def _compact_benchmark(benchmark: Any) -> dict[str, Any]:
    return {
        "ticker": benchmark.ticker,
        "name": benchmark.name,
        "portfolio_twr": (
            _money(benchmark.portfolio_twr) if benchmark.portfolio_twr is not None else None
        ),
        "benchmark_return": (
            _money(benchmark.benchmark_return) if benchmark.benchmark_return is not None else None
        ),
        "excess_return": (
            _money(benchmark.excess_return) if benchmark.excess_return is not None else None
        ),
        "period_start": _as_of(benchmark.period_start) if benchmark.period_start else None,
        "period_end": _as_of(benchmark.period_end),
        "data_as_of": _as_of(benchmark.data_as_of) if benchmark.data_as_of else None,
        "note": benchmark.note,
    }


def tool_get_portfolio_summary(ctx: ToolContext, _: dict[str, Any]) -> ToolResult:
    summary = load_portfolio_summary(ctx.db)
    is_empty = summary.holdings_count == 0
    return ToolResult(
        name="get_portfolio_summary",
        ok=True,
        as_of=_as_of(summary.as_of),
        source="Dividend Compass portfolio snapshot (deterministic)",
        data=_portfolio_core(summary),
        summary=(
            "Portfolio is empty."
            if is_empty
            else f"{summary.holdings_count} holdings; total {_money(summary.total_value_nok)} NOK."
        ),
    )


def tool_get_holding_detail(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    ticker = str(payload.get("ticker", "")).strip().upper()
    if not ticker:
        raise ValueError("ticker is required")
    detail = get_holding_detail(ctx.db, ticker, range_label="1y")
    if detail is None:
        found = latest_health_for_ticker(ctx.db, ticker)
        if found is None:
            raise ValueError(f"{ticker} is not held and no local instrument data exists")
        instrument, health = found
        return ToolResult(
            name="get_holding_detail",
            ok=True,
            as_of=_as_of(health.as_of),
            source="Dividend Compass health data (deterministic)",
            data={
                "ticker": instrument.ticker,
                "name": instrument.name,
                "held": False,
                "health": {
                    "score": health.score,
                    "status": health.status,
                    "confidence": _money(health.confidence),
                    "flags": health.flags,
                    "policy_note": health.inputs.get("policy_note"),
                    "components": health.components,
                },
            },
            summary=f"{ticker} is not held; local health score returned.",
        )
    holding_dict = _compact_holding(detail.holding)
    health_data = None
    if detail.health is not None:
        health_data = detail.health.model_dump(mode="json")
    data = {
        "as_of": _as_of(detail.as_of),
        "held": True,
        "holding": holding_dict,
        "health": health_data,
        "health_history": [item.model_dump(mode="json") for item in detail.health_history],
        "dividends": [item.model_dump(mode="json") for item in detail.dividends[:12]],
        "recent_transactions": [item.model_dump(mode="json") for item in detail.transactions[:12]],
        "price_history": [
            {"date": _as_of(point.date), "close": _money(point.close), "currency": point.currency}
            for point in detail.price_history[-60:]
        ],
        "fundamentals": (
            {
                "as_of": _as_of(detail.fundamentals.as_of),
                "provider": detail.fundamentals.provider,
                "payload": detail.fundamentals.payload,
            }
            if detail.fundamentals is not None
            else None
        ),
        "tax": detail.tax.model_dump(mode="json") if detail.tax is not None else None,
        "range_label": detail.range_label,
    }
    return ToolResult(
        name="get_holding_detail",
        ok=True,
        as_of=_as_of(detail.as_of),
        source="Dividend Compass holding detail (deterministic)",
        data=data,
        summary=f"{ticker}: {detail.holding.name}, status {detail.holding.health_status}.",
    )


def tool_get_health_scores(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    ticker = str(payload.get("ticker") or "").strip().upper()
    summary = load_portfolio_summary(ctx.db)
    held_ids = {holding.instrument_id: holding.ticker for holding in summary.holdings}
    watch = list_candidates(ctx.db)
    rows: list[dict[str, Any]] = []
    seen: set[int] = set()
    tickers = (
        [ticker]
        if ticker
        else [
            *[h.ticker for h in summary.holdings],
            *[c.ticker for c in watch.items],
        ]
    )
    for candidate_ticker in dict.fromkeys(tickers):
        found = latest_health_for_ticker(ctx.db, candidate_ticker)
        if found is None:
            continue
        instrument, health = found
        if instrument.id in seen:
            continue
        seen.add(instrument.id)
        rows.append(
            {
                "ticker": instrument.ticker,
                "name": instrument.name,
                "held": instrument.id in held_ids,
                "score": health.score,
                "status": health.status,
                "confidence": _money(health.confidence),
                "flags": health.flags,
                "as_of": _as_of(health.as_of),
                "policy_note": health.inputs.get("policy_note"),
                "components": [
                    {
                        "key": component.get("key"),
                        "label": component.get("label"),
                        "display_value": component.get("display_value"),
                        "threshold": component.get("threshold"),
                        "state": component.get("state"),
                        "weight": component.get("weight"),
                        "explanation": component.get("explanation"),
                    }
                    for component in health.components
                ],
            }
        )
    latest = max((row["as_of"] for row in rows), default=_now_iso())
    return ToolResult(
        name="get_health_scores",
        ok=bool(rows),
        as_of=latest,
        source="Dividend Compass stored health scores (deterministic)",
        data={"rows": rows},
        summary=f"{len(rows)} health scores returned.",
        is_error=not rows,
    )


def tool_get_monthly_plan(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    budget: Decimal | None = None
    if payload.get("budget_nok") not in (None, ""):
        try:
            budget = Decimal(str(payload["budget_nok"]))
        except InvalidOperation as exc:
            raise ValueError("budget_nok must be a decimal number") from exc
    cash = Decimal("0")
    if payload.get("cash_nok") not in (None, ""):
        try:
            cash = Decimal(str(payload["cash_nok"]))
        except InvalidOperation as exc:
            raise ValueError("cash_nok must be a decimal number") from exc
    plan = generate_plan(ctx.db, budget_override=budget, requested_cash=cash)
    data = {
        "id": plan.id,
        "created_at": _as_of(plan.created_at),
        "as_of": _as_of(plan.as_of),
        "budget_nok": _money(plan.budget_nok),
        "cash_nok": _money(plan.cash_nok),
        "deployable_nok": _money(plan.deployable_nok),
        "fee_schedule_configured": plan.fee_schedule_configured,
        "candidate_count": plan.candidate_count,
        "recommended": _compact_action(plan.recommended),
        "alternatives": [_compact_action(action) for action in plan.alternatives[:4]],
        "target_weights": {key: _money(value) for key, value in plan.target_weights.items()},
        "target_cash_weight": _money(plan.target_cash_weight),
        "excluded": [
            {"ticker": item.ticker, "name": item.name, "reasons": item.reasons}
            for item in plan.excluded
        ],
        "notes": plan.notes,
        "objective_weights": plan.objective_weights,
        "followed": plan.followed,
    }
    return ToolResult(
        name="get_monthly_plan",
        ok=True,
        as_of=_as_of(plan.created_at),
        source="Dividend Compass allocation engine (deterministic)",
        data=data,
        summary=f"Recommended: {plan.recommended.title}.",
    )


def tool_get_history(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    raw = payload.get("as_of")
    if raw in (None, ""):
        raise ValueError("as_of (YYYY-MM-DD) is required")
    try:
        requested = date.fromisoformat(str(raw))
    except ValueError as exc:
        raise ValueError("as_of must be an ISO date like 2026-06-30") from exc
    as_of_dt = datetime.combine(requested, time(23, 59, 59), tzinfo=UTC)
    summary = load_portfolio_summary(ctx.db, as_of=as_of_dt)
    snapshot = ctx.db.scalar(
        select(PortfolioSnapshot)
        .where(PortfolioSnapshot.as_of <= as_of_dt)
        .order_by(PortfolioSnapshot.as_of.desc())
        .limit(1)
    )
    data = _portfolio_core(summary)
    data["requested_as_of"] = requested.isoformat()
    data["nearest_recorded_snapshot"] = (
        {
            "id": snapshot.id,
            "as_of": _as_of(snapshot.as_of),
            "kind": snapshot.kind,
            "total_value_nok": _money(snapshot.total_value),
            "cash_nok": _money(snapshot.cash),
        }
        if snapshot
        else None
    )
    return ToolResult(
        name="get_history",
        ok=True,
        as_of=_as_of(summary.as_of),
        source="Dividend Compass reconstructed history (deterministic)",
        data=data,
        summary=(
            f"Portfolio reconstructed at {requested.isoformat()}: "
            f"{summary.holdings_count} holdings."
        ),
    )


def tool_get_dividends(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    ticker = str(payload.get("ticker") or "").strip().upper()
    page = build_dividends_page(ctx.db)
    if ticker:
        detail = get_holding_detail(ctx.db, ticker, range_label="1y")
        if detail is None:
            raise ValueError(f"{ticker} is not held")
        return ToolResult(
            name="get_dividends",
            ok=True,
            as_of=_as_of(detail.as_of),
            source="Dividend Compass recorded dividends (deterministic)",
            data={
                "ticker": ticker,
                "dividends": [item.model_dump(mode="json") for item in detail.dividends],
                "income": _compact_holding(detail.holding),
                "notes": page.notes,
            },
            summary=f"{len(detail.dividends)} recorded dividends for {ticker}.",
        )
    data = {
        "as_of": _as_of(page.as_of),
        "demo_mode": page.demo_mode,
        "income_ttm_nok": _money(page.income_ttm_nok),
        "projected_income_nok": _money(page.projected_income_nok),
        "current_yield": _money(page.current_yield),
        "yield_on_cost": _money(page.yield_on_cost),
        "monthly_average_nok": _money(page.monthly_average_nok),
        "next_12m_estimate_nok": _money(page.next_12m_estimate_nok),
        "income_by_month": [
            {"month": item.month, "amount_nok": _money(item.amount_nok)}
            for item in page.income_by_month
        ],
        "income_by_year": [item.model_dump(mode="json") for item in page.income_by_year],
        "upcoming": [item.model_dump(mode="json") for item in page.upcoming[:12]],
        "recent": [item.model_dump(mode="json") for item in page.recent[:12]],
        "tax": page.tax.model_dump(mode="json") if page.tax else None,
        "notes": page.notes,
    }
    return ToolResult(
        name="get_dividends",
        ok=True,
        as_of=_as_of(page.as_of),
        source="Dividend Compass dividend ledger (deterministic)",
        data=data,
        summary=f"TTM dividends {_money(page.income_ttm_nok)} NOK.",
    )


def tool_run_what_if(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    additions: list[WhatIfAddition] = []
    removals: list[WhatIfRemoval] = []
    for raw in payload.get("additions") or []:
        additions.append(
            WhatIfAddition(ticker=str(raw["ticker"]), amount_nok=Decimal(str(raw["amount_nok"])))
        )
    for raw in payload.get("removals") or []:
        removals.append(
            WhatIfRemoval(ticker=str(raw["ticker"]), amount_nok=Decimal(str(raw["amount_nok"])))
        )
    if not additions and not removals:
        raise ValueError("At least one addition or removal is required")
    result = run_what_if(
        ctx.db,
        WhatIfRequest(
            additions=additions,
            removals=removals,
            note="Assistant what-if scenario; ephemeral and not persisted.",
        ),
    )
    data = result.model_dump(mode="json")
    data["persisted"] = False
    return ToolResult(
        name="run_what_if",
        ok=True,
        as_of=_now_iso(),
        source="Dividend Compass what-if sandbox (deterministic; not persisted)",
        data=data,
        summary="Scenario calculated. It is not a forecast and nothing was saved.",
    )


def tool_get_projection(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    settings = get_user_settings(ctx.db)
    horizon = int(payload.get("horizon_years") or settings.projections.horizon_years)
    horizon = max(1, min(30, horizon))
    monthly: Decimal | None = None
    if payload.get("monthly_contribution_nok") not in (None, ""):
        monthly = Decimal(str(payload["monthly_contribution_nok"]))
    projection = build_income_projection(
        ctx.db,
        IncomeProjectionRequest(horizon_years=horizon, monthly_contribution=monthly),
    )
    data: dict[str, Any] = {
        "as_of": _now_iso(),
        "horizon_years": projection.assumptions.horizon_years,
        "assumptions": projection.assumptions.model_dump(mode="json"),
        "labels": projection.labels,
        "notes": projection.notes,
        "scenarios": {
            scenario_name: [row.model_dump(mode="json") for row in rows[-5:]]
            for scenario_name, scenario_rows in projection.scenarios.items()
            for rows in [scenario_rows.get("reinvested", [])]
        },
    }
    try:
        goal_projection = build_goal_projection(ctx.db)
        data["goal"] = {
            "goal": goal_projection.goal.model_dump(mode="json"),
            "years_to_target": goal_projection.years_to_target,
            "required_monthly_contribution_nok": (
                _money(goal_projection.required_monthly_contribution_nok)
                if goal_projection.required_monthly_contribution_nok is not None
                else None
            ),
            "probability_of_goal_nok": (
                _money(goal_projection.probability_of_goal_nok)
                if goal_projection.probability_of_goal_nok is not None
                else None
            ),
            "bands": [band.model_dump(mode="json") for band in goal_projection.bands],
            "assumptions": goal_projection.assumptions,
            "notes": goal_projection.notes,
            "seed": goal_projection.seed,
        }
    except ProjectionProblem as exc:
        data["goal"] = {"available": False, "reason": str(exc)}
    except Exception as exc:
        data["goal"] = {"available": False, "reason": f"Goal projection unavailable: {exc}"}
    return ToolResult(
        name="get_projection",
        ok=True,
        as_of=_now_iso(),
        source="Dividend Compass projection engine (scenario, not a forecast)",
        data=data,
        summary=f"Income scenarios over {horizon} years. Not a forecast.",
    )


def tool_get_news(ctx: ToolContext, _: dict[str, Any]) -> ToolResult:
    return ToolResult(
        name="get_news",
        ok=False,
        as_of=_now_iso(),
        source="No news provider configured",
        data={
            "available": False,
            "headlines": [],
            "reason": (
                "No licensed news or filings provider is configured in this build. "
                "The assistant cannot see news and must not invent it."
            ),
        },
        summary="News and filings are unavailable: no provider is configured.",
        is_error=True,
    )


def tool_search_notes(ctx: ToolContext, payload: dict[str, Any]) -> ToolResult:
    query = str(payload.get("query") or "").strip()
    if not query:
        raise ValueError("query is required")
    if not ctx.include_journal_context:
        return ToolResult(
            name="search_notes",
            ok=False,
            as_of=_now_iso(),
            source="Local decision journal",
            data={"disabled": True, "entries": []},
            summary="Journal access is disabled in assistant settings.",
            is_error=True,
        )
    entries = search_entries(ctx.db, query, limit=5)
    data = {
        "query": query,
        "entries": [
            {
                "id": entry.id,
                "date": _as_of(entry.date),
                "title": entry.title,
                "body": entry.body[:2500],
                "tags": entry.tags,
                "linked_suggestion_id": entry.linked_suggestion_id,
            }
            for entry in entries
        ],
    }
    return ToolResult(
        name="search_notes",
        ok=True,
        as_of=_now_iso(),
        source="Local full-text decision-journal search",
        data=data,
        summary=f"{len(entries)} matching journal entries.",
    )


def tool_get_settings_and_rules(ctx: ToolContext, _: dict[str, Any]) -> ToolResult:
    settings = get_user_settings(ctx.db)
    facts = list_facts(ctx.db)
    config = get_settings()
    accounts = [
        {
            "id": account.id,
            "name": account.name,
            "type": account.type,
            "base_currency": account.base_currency,
            "is_demo": account.is_demo,
        }
        for account in settings_accounts(ctx)
    ]
    tax_parameter = settings.tax.for_year(settings.tax.active_year)
    data = {
        "as_of": _now_iso(),
        "base_currency": settings.base_currency,
        "locale": settings.locale,
        "language": settings.language,
        "monthly_budget_nok": _money(settings.monthly_budget),
        "constraints": settings.constraints.model_dump(mode="json"),
        "fee_schedule": settings.fee_schedule.model_dump(mode="json"),
        "benchmark": settings.benchmark.model_dump(mode="json"),
        "projection_settings": settings.projections.model_dump(mode="json"),
        "tax": {
            "active_year": settings.tax.active_year,
            "parameter": tax_parameter.model_dump(mode="json"),
            "effective_rate": _money(tax_parameter.effective_rate),
            "disclaimer": "Informational estimate only; not tax advice.",
        },
        "assistant": settings.assistant.model_dump(mode="json"),
        "accounts": accounts,
        "pinned_facts": [
            {
                "key": fact.key,
                "value": fact.value,
                "source": fact.source,
                "updated_at": _as_of(fact.updated_at),
            }
            for fact in facts
        ],
        "llm": {
            "configured": config.llm_configured,
            "model": config.llm_model if config.llm_configured else None,
            "demo_coach": bool(
                not config.llm_configured and config.demo_mode and config.demo_assistant
            ),
        },
    }
    return ToolResult(
        name="get_settings_and_rules",
        ok=True,
        as_of=_now_iso(),
        source="Dividend Compass user settings and pinned facts",
        data=data,
        summary="User rules, constraints, fees, tax parameters and pinned facts.",
    )


def settings_accounts(ctx: ToolContext) -> list[Account]:
    return list(
        ctx.db.scalars(
            select(Account).where(Account.archived.is_(False)).order_by(Account.id)
        ).all()
    )


TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_portfolio_summary",
        "description": (
            "Current portfolio snapshot: total value, cash, yield, income, returns, "
            "concentration, health counts, holdings, benchmark, tax summary, alerts and "
            "data-freshness warnings. Call this before making a claim about the portfolio."
        ),
        "input_schema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "get_holding_detail",
        "description": (
            "Detailed deterministic data for one ticker: held quantity, price, income, health "
            "components and flags, recorded dividends, recent transactions, local price "
            "history and fundamentals. Use for questions about a specific holding or watchlist "
            "name. If the ticker is not held, returns its local health data and held=false."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "ticker": {"type": "string", "description": "Yahoo-style ticker, e.g. EQNR.OL"}
            },
            "required": ["ticker"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_health_scores",
        "description": (
            "Latest stored dividend-health scores and component explanations for held names "
            "or the whole watchlist. Use when discussing safety, payout coverage, leverage, "
            "dividend cuts, stability or red flags. Never invent a score."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "ticker": {
                    "type": "string",
                    "description": "Optional single ticker; omit for holdings and watchlist.",
                }
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_monthly_plan",
        "description": (
            "Run or reuse the deterministic monthly allocation recommendation with the user's "
            "budget, constraints and fee schedule. Returns the recommended action, ranked "
            "alternatives, rules fired, excluded names, before/after metrics, fee drag and "
            "what would change it. It may persist an idempotent suggestion in local history."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "budget_nok": {"type": "string", "description": "Optional budget override"},
                "cash_nok": {"type": "string", "description": "Optional cash to deploy"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_history",
        "description": (
            "Reconstruct the portfolio as of a past date using recorded transactions, prices "
            "and FX, and identify the nearest stored snapshot. Use for 'what did it look like "
            "then' questions. History is reconstructed, not a live market feed."
        ),
        "input_schema": {
            "type": "object",
            "properties": {"as_of": {"type": "string", "description": "ISO date YYYY-MM-DD"}},
            "required": ["as_of"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_dividends",
        "description": (
            "Dividend ledger summary: trailing and projected income, yield, monthly/yearly "
            "breakdown, upcoming and recent payments, tax summary and notes. Optionally filter "
            "to one held ticker."
        ),
        "input_schema": {
            "type": "object",
            "properties": {"ticker": {"type": "string", "description": "Optional held ticker"}},
            "additionalProperties": False,
        },
    },
    {
        "name": "run_what_if",
        "description": (
            "Ephemeral scenario: add external capital to, or sell an amount from, one or more "
            "tickers. Returns before/after yield, income, concentration and sector weights. "
            "Does not apply broker fees or save anything. Clearly call it a scenario."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "additions": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ticker": {"type": "string"},
                            "amount_nok": {"type": "string"},
                        },
                        "required": ["ticker", "amount_nok"],
                        "additionalProperties": False,
                    },
                },
                "removals": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ticker": {"type": "string"},
                            "amount_nok": {"type": "string"},
                        },
                        "required": ["ticker", "amount_nok"],
                        "additionalProperties": False,
                    },
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_projection",
        "description": (
            "Deterministic income-scenario projection and, when a goal exists, its seeded "
            "Monte Carlo bands, required contribution and simulated goal probability. These "
            "are scenarios, not forecasts. Never turn them into a price target or promise."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "horizon_years": {"type": "integer", "minimum": 1, "maximum": 30},
                "monthly_contribution_nok": {"type": "string"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "get_news",
        "description": (
            "Check whether licensed news or filings are available. Use for news questions. "
            "If unavailable, say so; never invent headlines or events."
        ),
        "input_schema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "search_notes",
        "description": (
            "Full-text search the user's own decision journal for relevant past decisions, "
            "written rules or reflections. This is user-authored text, not market data."
        ),
        "input_schema": {
            "type": "object",
            "properties": {"query": {"type": "string", "description": "Keywords to search for"}},
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_settings_and_rules",
        "description": (
            "Current user settings: monthly budget, constraints, fee schedule, benchmark, "
            "tax parameters and pinned facts. Needed when applying rules, discussing taxes or "
            "fees, or checking account type. Never expose secrets; none are returned."
        ),
        "input_schema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
]

TOOL_NAMES = {tool["name"] for tool in TOOLS}

_HANDLERS = {
    "get_portfolio_summary": tool_get_portfolio_summary,
    "get_holding_detail": tool_get_holding_detail,
    "get_health_scores": tool_get_health_scores,
    "get_monthly_plan": tool_get_monthly_plan,
    "get_history": tool_get_history,
    "get_dividends": tool_get_dividends,
    "run_what_if": tool_run_what_if,
    "get_projection": tool_get_projection,
    "get_news": tool_get_news,
    "search_notes": tool_search_notes,
    "get_settings_and_rules": tool_get_settings_and_rules,
}


def execute_tool(
    db: Session, name: str, payload: dict[str, Any], *, include_journal_context: bool = True
) -> ToolResult:
    handler = _HANDLERS.get(name)
    if handler is None:
        return ToolResult(
            name=name,
            ok=False,
            as_of=_now_iso(),
            source="Dividend Compass tool registry",
            data={},
            summary=f"Unknown tool: {name}",
            is_error=True,
        )
    try:
        return handler(ToolContext(db=db, include_journal_context=include_journal_context), payload)
    except (ValueError, SandboxProblem, ProjectionProblem) as exc:
        return ToolResult(
            name=name,
            ok=False,
            as_of=_now_iso(),
            source="Dividend Compass tool error",
            data={},
            summary=str(exc),
            is_error=True,
        )
    except Exception as exc:
        return ToolResult(
            name=name,
            ok=False,
            as_of=_now_iso(),
            source="Dividend Compass tool error",
            data={},
            summary=f"{type(exc).__name__}: {exc}",
            is_error=True,
        )


def tool_names_for_display() -> list[str]:
    return [tool["name"] for tool in TOOLS]
