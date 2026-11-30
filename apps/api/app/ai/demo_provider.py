"""A deterministic, clearly-labelled demo coach for offline demo mode.

This is *not* a language model. It selects a small set of real tools and templates a calm
answer from their structured output. Every number it prints was returned by a tool.
"""

from __future__ import annotations

import json
import re
from collections.abc import AsyncIterator, Sequence
from decimal import Decimal, InvalidOperation
from typing import Any

from app.ai.provider import LLMProvider, LLMTextDelta, LLMTurn, ModelToolCall

MONEY_RE = re.compile(r"(?<![\w.])(\d[\d  ]*(?:[.,]\d+)?)\s*(?:NOK|kr|kroner)", re.I)
TICKER_RE = re.compile(r"\b([A-Z]{2,5}\.[A-Z]{2,3})\b")
MONTHS = {
    1: "January",
    2: "February",
    3: "March",
    4: "April",
    5: "May",
    6: "June",
    7: "July",
    8: "August",
    9: "September",
    10: "October",
    11: "November",
    12: "December",
}


def _decimal(raw: Any) -> Decimal | None:
    try:
        return Decimal(str(raw))
    except (InvalidOperation, TypeError, ValueError):
        return None


def _money(raw: Any) -> str:
    value = _decimal(raw)
    if value is None:
        return str(raw)
    return f"{value:,.0f}".replace(",", " ")


def _percent(raw: Any, *, already_percent: bool = False) -> str:
    value = _decimal(raw)
    if value is None:
        return str(raw)
    if not already_percent:
        value *= 100
    return f"{value:.2f}%"


def _safe(payload: dict[str, Any], *keys: str, default: Any = None) -> Any:
    current: Any = payload
    for key in keys:
        if not isinstance(current, dict):
            return default
        current = current.get(key)
        if current is None:
            return default
    return current


def _tool_payloads(messages: Sequence[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}
    for message in messages:
        content = message.get("content")
        if not isinstance(content, list):
            continue
        for block in content:
            if not isinstance(block, dict) or block.get("type") != "tool_result":
                continue
            raw = block.get("content")
            if not isinstance(raw, str):
                continue
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError:
                continue
            name = payload.get("tool")
            if isinstance(name, str):
                found[name] = payload
    return found


def _user_question(messages: Sequence[dict[str, Any]]) -> str:
    for message in reversed(messages):
        if message.get("role") != "user":
            continue
        content = message.get("content")
        if isinstance(content, str):
            return content
    return ""


def _has_tool_results(messages: Sequence[dict[str, Any]]) -> bool:
    for message in messages:
        content = message.get("content")
        if isinstance(content, list) and any(
            isinstance(block, dict) and block.get("type") == "tool_result" for block in content
        ):
            return True
    return False


def _select_calls(question: str, available: set[str]) -> tuple[list[ModelToolCall], bool]:
    lower = question.lower()
    tickers = TICKER_RE.findall(question.upper())
    ticker = tickers[0] if tickers else None
    commands: list[tuple[str, dict[str, Any]]] = []

    prediction = any(
        phrase in lower
        for phrase in (
            "price target",
            "target price",
            "go up",
            "go down",
            "rise",
            "fall",
            "will it",
            "forecast",
            "prediction",
        )
    )
    monthly = any(word in lower for word in ("monthly review", "month review", "review my month"))
    planning = any(
        word in lower
        for word in (
            "this month",
            "monthly plan",
            "what should i buy",
            "where should i invest",
            "contribution",
            "buy with",
            "allocate",
        )
    )
    dividends = any(word in lower for word in ("dividend", "income", "yield", "payout"))
    health = any(
        word in lower
        for word in ("health", "risk", "safe", "cut", "red flag", "quality", "sustain")
    )
    projection = any(
        word in lower
        for word in ("projection", "project", "goal", "future", "retire", "years", "by 20")
    )
    notes = any(word in lower for word in ("note", "journal", "rule", "decision", "wrote"))
    what_if = any(word in lower for word in ("what if", "what-if", "add", "sell", "buy")) and bool(
        ticker
    )

    if prediction:
        commands.append(("get_health_scores", {"ticker": ticker} if ticker else {}))
    if monthly:
        commands.extend(
            [
                ("get_portfolio_summary", {}),
                ("get_monthly_plan", {}),
                ("get_dividends", {}),
                ("get_health_scores", {}),
            ]
        )
    elif what_if:
        amount_match = MONEY_RE.search(question)
        amount = amount_match.group(1) if amount_match else "1000"
        amount = amount.replace(" ", "").replace(",", ".")
        action = "removals" if any(word in lower for word in ("sell", "remove")) else "additions"
        commands.append(("run_what_if", {action: [{"ticker": ticker, "amount_nok": amount}]}))
        commands.append(("get_portfolio_summary", {}))
    elif planning:
        commands.extend([("get_portfolio_summary", {}), ("get_monthly_plan", {})])
        if ticker:
            commands.append(("get_holding_detail", {"ticker": ticker}))
    elif ticker and (health or not (dividends or projection or notes)):
        commands.extend(
            [("get_holding_detail", {"ticker": ticker}), ("get_health_scores", {"ticker": ticker})]
        )
    elif health:
        commands.append(("get_health_scores", {}))
    elif projection:
        commands.extend([("get_projection", {}), ("get_portfolio_summary", {})])
    elif dividends:
        commands.extend([("get_dividends", {}), ("get_portfolio_summary", {})])
    elif notes:
        commands.append(("search_notes", {"query": question[:120]}))
        commands.append(("get_settings_and_rules", {}))
    else:
        commands.append(("get_portfolio_summary", {}))

    if any(word in lower for word in ("fee", "fees", "tax", "rule", "budget", "constraint")):
        commands.append(("get_settings_and_rules", {}))
    if any(word in lower for word in ("news", "headline", "filing")):
        commands.append(("get_news", {}))

    unique: list[tuple[str, dict[str, Any]]] = []
    seen: set[tuple[str, str]] = set()
    for name, payload in commands:
        if name not in available:
            continue
        key = (name, json.dumps(payload, sort_keys=True))
        if key in seen:
            continue
        seen.add(key)
        unique.append((name, payload))

    calls = [
        ModelToolCall(id=f"toolu_demo_{index}", name=name, input=payload)
        for index, (name, payload) in enumerate(unique, start=1)
    ]
    return calls, prediction


def _summary_text(payloads: dict[str, dict[str, Any]]) -> str:
    summary = payloads.get("get_portfolio_summary")
    if not summary or not summary.get("ok"):
        return ""
    data = summary.get("data") or {}
    as_of = str(data.get("as_of") or "")[:10]
    health = data.get("health_counts") or {}
    top = data.get("holdings") or []
    top_line = ""
    if top:
        leaders = ", ".join(
            f"{item.get('ticker')} ({_percent(item.get('weight'))})" for item in top[:3]
        )
        top_line = f" Your largest positions are {leaders}."
    return (
        f"Your portfolio summary as of {as_of} shows {_money(data.get('total_value_nok'))} NOK "
        f"in total, with {_money(data.get('cash_nok'))} NOK in cash. Trailing twelve-month "
        f"dividends are {_money(data.get('income_ttm_nok'))} NOK, a current yield of "
        f"{_percent(data.get('current_yield'))}. The recorded health mix is "
        f"{health.get('healthy', 0)} healthy, {health.get('watch', 0)} on watch, "
        f"{health.get('red_flag', 0)} red-flag and {health.get('insufficient_data', 0)} "
        f"with insufficient data.{top_line}"
    )


def _plan_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_monthly_plan")
    if not payload or not payload.get("ok"):
        return ""
    data = payload.get("data") or {}
    action = data.get("recommended") or {}
    parts = [f"The engine's current recommendation is “{action.get('title', 'no action')}”."]
    if action.get("summary"):
        parts.append(str(action["summary"]))
    allocations = action.get("allocations") or []
    if allocations:
        lines = [
            f"{item.get('shares')} × {item.get('ticker')} at {_money(item.get('price_nok'))} NOK "
            f"= {_money(item.get('gross_nok'))} NOK, fee {_money(item.get('fee_nok'))} NOK"
            for item in allocations
        ]
        parts.append("It is built from: " + "; ".join(lines) + ".")
    if action.get("what_would_change"):
        parts.append("It would change if: " + "; ".join(action["what_would_change"][:3]) + ".")
    if not data.get("fee_schedule_configured"):
        parts.append(
            "Broker fees are not yet confirmed in your settings, so fee drag is incomplete."
        )
    if action.get("before") or action.get("after"):
        before = action.get("before") or {}
        after = action.get("after") or {}
        if before.get("current_yield") is not None and after.get("current_yield") is not None:
            parts.append(
                f"Portfolio yield would move from {_percent(before.get('current_yield'))} to "
                f"{_percent(after.get('current_yield'))}; largest position weight from "
                f"{_percent(before.get('largest_weight'))} to "
                f"{_percent(after.get('largest_weight'))}."
            )
    return " ".join(parts)


def _health_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_health_scores")
    if not payload or not payload.get("ok"):
        return ""
    rows = _safe(payload, "data", "rows", default=[]) or []
    lines = []
    for row in rows[:6]:
        flags = row.get("flags") or []
        flag_text = f" Flags: {'; '.join(flags[:2])}." if flags else ""
        lines.append(
            f"{row.get('ticker')} scores "
            f"{row.get('score') if row.get('score') is not None else '—'} "
            f"({str(row.get('status', '')).replace('_', ' ').title()}), confidence "
            f"{_percent(row.get('confidence'))}.{flag_text}"
        )
    if not lines:
        return ""
    return "Health scores from your stored data: " + " ".join(lines)


def _holding_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_holding_detail")
    if not payload or not payload.get("ok"):
        return ""
    data = payload.get("data") or {}
    holding = data.get("holding") or {}
    if not data.get("held"):
        health = data.get("health") or {}
        return (
            f"{data.get('ticker')} is not held. Its local health score is "
            f"{health.get('score') if health.get('score') is not None else 'unavailable'} "
            f"({health.get('status', 'unknown')}), from data as of "
            f"{str(health.get('as_of') or payload.get('as_of') or '')[:10]}."
        )
    health = data.get("health") or {}
    return (
        f"{holding.get('name')} ({holding.get('ticker')}) is {_percent(holding.get('weight'))} "
        f"of the portfolio at {_money(holding.get('market_value_nok'))} NOK. It contributes "
        f"{_money(holding.get('income_ttm_nok'))} NOK of trailing dividends at a "
        f"{_percent(holding.get('current_yield'))} yield. Health score: "
        f"{health.get('score') if health.get('score') is not None else 'unavailable'} "
        f"({str(health.get('status', 'unknown')).replace('_', ' ').title()}), confidence "
        f"{_percent(health.get('confidence'))}."
    )


def _dividend_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_dividends")
    if not payload or not payload.get("ok"):
        return ""
    data = payload.get("data") or {}
    upcoming = data.get("upcoming") or []
    next_line = (
        f" {len(upcoming)} upcoming payment(s) are recorded in the local calendar."
        if upcoming
        else " No upcoming payments are recorded."
    )
    return (
        f"Trailing dividends are {_money(data.get('income_ttm_nok'))} NOK, with a forward "
        f"estimate of {_money(data.get('next_12m_estimate_nok'))} NOK. Current yield is "
        f"{_percent(data.get('current_yield'))}; yield on cost is "
        f"{_percent(data.get('yield_on_cost'))}.{next_line}"
    )


def _projection_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_projection")
    if not payload or not payload.get("ok"):
        return ""
    data = payload.get("data") or {}
    scenarios = data.get("scenarios") or {}
    lines = []
    for name in ("low", "base", "high"):
        rows = scenarios.get(name) or []
        if rows:
            last = rows[-1]
            lines.append(
                f"{name}: {_money(last.get('monthly_income_nok'))} NOK monthly income in "
                f"{last.get('calendar_year')}, with cumulative dividends of "
                f"{_money(last.get('cumulative_dividends_nok'))} NOK"
            )
    goal = data.get("goal") or {}
    goal_line = ""
    if goal and goal.get("goal"):
        probability = goal.get("probability_of_goal_nok")
        goal_line = (
            f" The seeded simulation puts the probability of reaching "
            f"{_money((goal.get('goal') or {}).get('target_monthly_income'))} NOK per month by "
            f"{(goal.get('goal') or {}).get('target_year')} at "
            f"{_percent(probability)}."
            if probability is not None
            else ""
        )
    if not lines and not goal_line:
        return ""
    return (
        "These are scenario outputs, not forecasts. "
        + ("; ".join(lines) + ". " if lines else "")
        + goal_line
        + " Dividends can be cut, and the simulation is only as good as its stated assumptions."
    )


def _what_if_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("run_what_if")
    if not payload or not payload.get("ok"):
        return ""
    data = payload.get("data") or {}
    before = data.get("before") or {}
    after = data.get("after") or {}
    return (
        f"In this unsaved scenario, yield moves from {_percent(before.get('current_yield'))} to "
        f"{_percent(after.get('current_yield'))}; income from "
        f"{_money(before.get('income_nok'))} to {_money(after.get('income_nok'))} NOK; the "
        f"largest position from {_percent(before.get('largest_weight'))} to "
        f"{_percent(after.get('largest_weight'))}. It ignores broker fees and is not a "
        "forecast."
    )


def _notes_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("search_notes")
    if not payload or not payload.get("ok"):
        return ""
    entries = _safe(payload, "data", "entries", default=[]) or []
    if not entries:
        return "I did not find a matching note in your local decision journal."
    titles = "; ".join(f"{entry.get('date')} — {entry.get('title')}" for entry in entries[:3])
    return f"Relevant notes in your own journal: {titles}."


def _settings_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_settings_and_rules")
    if not payload or not payload.get("ok"):
        return ""
    data = payload.get("data") or {}
    constraints = data.get("constraints") or {}
    fee = data.get("fee_schedule") or {}
    tax = data.get("tax") or {}
    facts = data.get("pinned_facts") or []
    fact_line = (
        " Your pinned rules are: "
        + "; ".join(f"{fact.get('key')}: {fact.get('value')}" for fact in facts[:4])
        + "."
        if facts
        else ""
    )
    return (
        f"Your monthly budget is {_money(data.get('monthly_budget_nok'))} NOK. "
        f"Constraints: maximum single stock {_percent(constraints.get('max_stock_weight'))}, "
        f"maximum sector {_percent(constraints.get('max_sector_weight'))}, minimum "
        f"{constraints.get('min_holdings')} holdings. Fees are "
        f"{'configured' if fee.get('entered_by_user') else 'not yet confirmed'}. "
        f"The active tax year is {tax.get('active_year')}, and that shielding rate is "
        f"{'provisional' if (tax.get('parameter') or {}).get('provisional') else 'final'}."
        f"{fact_line}"
    )


def _news_text(payloads: dict[str, dict[str, Any]]) -> str:
    payload = payloads.get("get_news")
    if not payload:
        return ""
    return (
        "I cannot see news or filings: no licensed news provider is configured in this build, "
        "so I will not invent headlines."
    )


def _build_answer(question: str, payloads: dict[str, dict[str, Any]], prediction: bool) -> str:
    lower = question.lower()
    monthly = any(word in lower for word in ("monthly review", "month review", "review my month"))
    blocks: list[str] = []
    if prediction:
        blocks.append(
            "I can't predict prices or set a price target, and no tool in this app contains a "
            "forecast. I can look at dividend coverage and the risks in your local data instead."
        )
    if monthly:
        changed = _summary_text(payloads)
        plan = _plan_text(payloads)
        health = _health_text(payloads)
        dividends = _dividend_text(payloads)
        blocks.extend(
            [
                "**What changed**\n" + (changed or "No portfolio summary is available."),
                "**What the engine recommends**\n" + (plan or "No plan is available."),
                "**Risks to watch**\n"
                + " ".join(item for item in (health, dividends) if item)
                + " This is not a forecast; check data freshness and your latest notes.",
                "**Question to reflect on**\nDoes this month's contribution still fit the rules "
                "you wrote down, rather than the position you feel most attached to?",
            ]
        )
    else:
        for text in (
            _summary_text(payloads),
            _holding_text(payloads),
            _plan_text(payloads),
            _health_text(payloads),
            _dividend_text(payloads),
            _projection_text(payloads),
            _what_if_text(payloads),
            _notes_text(payloads),
            _settings_text(payloads),
            _news_text(payloads),
        ):
            if text and text not in blocks:
                blocks.append(text)
        if not blocks:
            errors = [
                payload.get("summary") for payload in payloads.values() if not payload.get("ok")
            ]
            blocks.append(
                "I could not load the local data needed for that answer."
                + (f" The tool reported: {errors[0]}." if errors else "")
            )
        if not prediction:
            blocks.append(
                "One useful question to reflect on: is this decision driven by your written "
                "rules and cash-flow needs, or by a recent price move?"
            )
    blocks.append(
        "Source: local Dividend Compass tools, as of the dates shown. Informational only, not "
        "financial or tax advice."
    )
    return "\n\n".join(blocks)


def _chunks(text: str) -> list[str]:
    return [part for part in re.split(r"(\s+)", text) if part]


class DemoCoachProvider(LLMProvider):
    name = "demo-coach"
    model = "deterministic-demo"

    def stream_turn(
        self,
        *,
        system: Sequence[dict[str, Any]] | str,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
        max_tokens: int = 4096,
    ) -> AsyncIterator[LLMTextDelta | LLMTurn]:
        return self._stream(messages=messages, tools=tools)

    async def _stream(
        self,
        *,
        messages: Sequence[dict[str, Any]],
        tools: Sequence[dict[str, Any]],
    ) -> AsyncIterator[LLMTextDelta | LLMTurn]:
        question = _user_question(messages)
        available = {str(tool.get("name")) for tool in tools}
        lower = question.lower().strip()

        if _has_tool_results(messages):
            payloads = _tool_payloads(messages)
            _, prediction = _select_calls(question, available)
            text = _build_answer(question, payloads, prediction)
            for chunk in _chunks(text):
                yield LLMTextDelta(text=chunk)
            content = [{"type": "text", "text": text}]
            yield LLMTurn(
                content=content,
                text=text,
                tool_calls=[],
                stop_reason="end_turn",
                usage={"input_tokens": 0, "output_tokens": 0},
            )
            return

        if (
            re.fullmatch(r"(hi|hello|hey|good (morning|afternoon|evening))[! .]*", lower)
            or not lower
        ):
            text = (
                "Hello. I'm the deterministic demo coach. I can read your local portfolio, "
                "health scores, dividends, plan and journal through tools — and I label every "
                "figure's source. Ask about the monthly plan, a holding, or a risk you're "
                "weighing. This demo answer is not AI-generated and is not financial advice."
            )
            for chunk in _chunks(text):
                yield LLMTextDelta(text=chunk)
            yield LLMTurn(
                content=[{"type": "text", "text": text}],
                text=text,
                tool_calls=[],
                stop_reason="end_turn",
                usage={"input_tokens": 0, "output_tokens": 0},
            )
            return

        calls, _ = _select_calls(question, available)
        if not calls:
            text = (
                "I can help with the local portfolio, dividends, holding health, the monthly "
                "plan, historical snapshots and your decision journal. Tell me which of those "
                "you want to look at, and I'll pull the relevant local data."
            )
            for chunk in _chunks(text):
                yield LLMTextDelta(text=chunk)
            yield LLMTurn(
                content=[{"type": "text", "text": text}],
                text=text,
                tool_calls=[],
                stop_reason="end_turn",
                usage={"input_tokens": 0, "output_tokens": 0},
            )
            return

        tool_content: list[dict[str, Any]] = [
            {
                "type": "tool_use",
                "id": call.id,
                "name": call.name,
                "input": call.input,
            }
            for call in calls
        ]
        yield LLMTurn(
            content=tool_content,
            text="",
            tool_calls=calls,
            stop_reason="tool_use",
            usage={"input_tokens": 0, "output_tokens": 0},
        )
