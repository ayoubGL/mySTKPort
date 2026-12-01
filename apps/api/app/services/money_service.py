"""Personal money tracker: monthly income/spending, wealth over time and yearly goals.

Stored as one JSON document in the settings table. Wealth = cash savings (your starting
savings plus what you saved each month, minus money moved into the broker) + the value
of your investments, rebuilt from transactions and stored prices for every month-end.
"""

from __future__ import annotations

import calendar
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.money import ZERO, money
from app.domain.positions import rebuild_positions
from app.models import Account, Setting, Transaction
from app.services import budget_service
from app.services.history_service import _price_nok
from app.services.portfolio_service import _as_transaction_record, load_portfolio_summary

MONEY_KEY = "money_v1"
CATEGORIES = ["Housing", "Food", "Transport", "Bills", "Fun", "Other"]


class MoneyProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _dec(value: Any) -> Decimal:
    if value in (None, ""):
        return ZERO
    try:
        return Decimal(str(value).replace(",", ".").replace(" ", ""))
    except InvalidOperation as exc:
        raise MoneyProblem(f"'{value}' is not a number.") from exc


def _load(db: Session) -> dict[str, Any]:
    row = db.get(Setting, MONEY_KEY)
    data = dict(row.value) if row is not None and isinstance(row.value, dict) else {}
    data.setdefault("start_savings", "0")
    data.setdefault("start_month", None)
    data.setdefault("months", {})
    data.setdefault("goals", {})
    return data


def _save(db: Session, data: dict[str, Any]) -> None:
    row = db.get(Setting, MONEY_KEY)
    if row is None:
        db.add(Setting(key=MONEY_KEY, value=data))
    else:
        row.value = dict(data)
    db.commit()


def _month_key(value: str) -> str:
    try:
        year, month = value.split("-")
        parsed = date(int(year), int(month), 1)
    except (ValueError, TypeError) as exc:
        raise MoneyProblem("Month must look like 2026-11.") from exc
    return f"{parsed.year:04d}-{parsed.month:02d}"


def _month_end(key: str) -> date:
    year, month = (int(part) for part in key.split("-"))
    return date(year, month, calendar.monthrange(year, month)[1])


def _next_month(key: str) -> str:
    year, month = (int(part) for part in key.split("-"))
    return f"{year + (month // 12):04d}-{month % 12 + 1:02d}"


def _months_between(first: str, last: str) -> list[str]:
    out = [first]
    while out[-1] < last:
        out.append(_next_month(out[-1]))
    return out


def _current_key(today: date | None = None) -> str:
    today = today or date.today()
    return f"{today.year:04d}-{today.month:02d}"


def _spending(entry: dict[str, Any]) -> Decimal:
    categories = entry.get("categories") or {}
    by_category = sum((_dec(v) for v in categories.values()), ZERO)
    explicit = _dec(entry.get("spending"))
    return explicit if explicit > 0 else by_category


def _investment_series(
    db: Session, month_keys: list[str]
) -> tuple[dict[str, Decimal], dict[str, Decimal]]:
    """Investment value and net money moved into the broker, per month."""
    account_ids = [
        a.id for a in db.scalars(select(Account).where(Account.archived.is_(False))).all()
    ]
    txns = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.account_id.in_(account_ids or [-1]))
            .order_by(Transaction.trade_date, Transaction.id)
        ).all()
    )
    records = [_as_transaction_record(t) for t in txns]
    values: dict[str, Decimal] = {}
    flows: dict[str, Decimal] = {}
    for key in month_keys:
        end = min(_month_end(key), date.today())
        start = date(end.year, end.month, 1)
        subset = [r for r in records if r.trade_date <= end]
        rebuilt = rebuild_positions(subset)
        total = sum(rebuilt.cash_by_account.values(), ZERO)
        for (_, instrument_id), pos in rebuilt.positions.items():
            if pos.quantity <= 0:
                continue
            priced = _price_nok(db, instrument_id, end)
            total += pos.quantity * priced[0] if priced else pos.cost_basis_nok
        values[key] = money(total)
        flow = ZERO
        for r in records:
            if start <= r.trade_date <= end and r.type in {"DEPOSIT", "WITHDRAWAL"}:
                amount = r.total or ZERO
                flow += amount if r.type == "DEPOSIT" else -amount
        flows[key] = money(flow)
    return values, flows


def build_money(db: Session) -> dict[str, Any]:
    data = _load(db)
    months: dict[str, dict[str, Any]] = data["months"]
    now_key = budget_service.today_month(db)
    first = data.get("start_month") or (min(months) if months else None)
    if first is None:
        year, month = date.today().year, date.today().month
        back = (year * 12 + month - 1) - 11
        first = f"{back // 12:04d}-{back % 12 + 1:02d}"
        budget_first = budget_service.first_month(db)
        if budget_first and budget_first < first:
            first = budget_first
    last = max([now_key, *months.keys()])
    keys = _months_between(first, last)
    invest_values, broker_flows = _investment_series(db, keys)
    # The budget plan (if set up) supplies income/spending/saving for months not
    # entered by hand. Only months up to now count towards wealth.
    flows = budget_service.monthly_flows(db, keys)
    checkpoint = budget_service.checkpoint_total(db)

    goal_cash = budget_service.goal_opening_cash(db)
    # Before any balance check, pots start from what they already held. A check
    # replaces all of that with the real balances.
    cash = _dec(data["start_savings"]) + goal_cash + budget_service.pot_opening_cash(db)
    rows: list[dict[str, Any]] = []
    for key in keys:
        entry = months.get(key) or {}
        flow = flows.get(key) if key <= now_key else None
        invested = invest_values.get(key, ZERO)
        if entry:
            income = _dec(entry.get("income"))
            spending = _spending(entry)
            saved = income - spending
            # Money moved into Nordnet already shows up in the investment value.
            to_invest = broker_flows.get(key, ZERO)
            to_cash = saved - to_invest
            cash += to_cash
            source = "manual"
        elif flow is not None and flow["income"] > 0:
            income = flow["income"]
            saved = flow["saving"] + flow["invest"]
            spending = flow["allocated"] - saved
            to_cash, to_invest = flow["saving"], flow["invest"]
            cash += to_cash
            source = "budget"
        else:
            income = spending = saved = to_cash = to_invest = ZERO
            source = None
        if checkpoint is not None and key == min(checkpoint[0], keys[-1]):
            # A balance check replaces the computed cash with what is really there.
            cash = checkpoint[1] + goal_cash
        rows.append(
            {
                "month": key,
                "tracked": source is not None,
                "source": source,
                "income": str(money(income)),
                "spending": str(money(spending)),
                "saved": str(money(saved)),
                "to_cash": str(money(to_cash)),
                "to_invest": str(money(to_invest)),
                "savings_rate": str((saved / income).quantize(Decimal("0.001")))
                if income > 0
                else None,
                "categories": {k: str(_dec(v)) for k, v in (entry.get("categories") or {}).items()},
                "note": entry.get("note") or "",
                "cash_savings": str(money(cash)),
                "investments": str(invested),
                "wealth": str(money(cash + invested)),
            }
        )

    summary = load_portfolio_summary(db)
    investments_now = money(summary.total_value_nok)
    tracked_rows = [r for r in rows if r["tracked"]]
    recent = tracked_rows[-3:]
    avg_income = sum((Decimal(r["income"]) for r in recent), ZERO) / len(recent) if recent else ZERO
    avg_spending = (
        sum((Decimal(r["spending"]) for r in recent), ZERO) / len(recent) if recent else ZERO
    )
    # What actually went into pots and stocks. The budget's unplanned leftover is not
    # counted as saved: it may well be spent.
    avg_saved = sum((Decimal(r["saved"]) for r in recent), ZERO) / len(recent) if recent else ZERO
    wealth_now = Decimal(rows[-1]["wealth"]) if rows else investments_now

    def _avg(field: str) -> Decimal:
        return sum((Decimal(r[field]) for r in recent), ZERO) / len(recent) if recent else ZERO

    invest_value_now = Decimal(rows[-1]["investments"]) if rows else investments_now
    # What each kind of target counts, and how fast that grows a month.
    measures = {
        "total": (wealth_now, avg_saved),
        "cash": (wealth_now - invest_value_now, _avg("to_cash")),
        "investing": (invest_value_now, _avg("to_invest")),
    }

    today = date.today()
    goals_out: list[dict[str, Any]] = []
    for key, goal in data["goals"].items():
        year = int(goal.get("year") or str(key).split("-")[0])
        target = _dec(goal.get("target_wealth"))
        measure = goal.get("measure") if goal.get("measure") in measures else "total"
        value_now, past_pace = measures[measure]
        # The months still to come up to December of the target year, from the budget.
        last = f"{year:04d}-12"
        future = _months_between(_next_month(now_key), last) if last > now_key else []
        flows = budget_service.monthly_flows(db, future) if future else {}
        planned = [
            (
                f["saving"]
                if measure == "cash"
                else f["invest"]
                if measure == "investing"
                else f["saving"] + f["invest"]
            )
            for f in flows.values()
        ]
        has_plan = any(p > 0 for p in planned)
        projected = value_now + sum(planned, ZERO)
        months_left = len(future)
        gap = target - value_now
        needed = money(gap / months_left) if months_left and gap > 0 else ZERO
        pace = money(sum(planned, ZERO) / months_left) if has_plan and months_left else past_pace
        if gap <= 0:
            status = "reached"
        elif months_left == 0:
            status = "missed"
        elif has_plan:
            status = "on_track" if projected >= target else "behind"
        elif pace >= needed:
            status = "on_track"
        else:
            status = "behind"
        goals_out.append(
            {
                "id": str(key),
                "year": year,
                "target_wealth": str(money(target)),
                "label": goal.get("label") or "",
                "measure": measure,
                "current": str(money(value_now)),
                "pace_per_month": str(money(pace)),
                "pace_source": "plan" if has_plan else "history",
                "projected": str(money(projected)) if has_plan else None,
                "short_by": str(money(max(ZERO, target - projected))) if has_plan else None,
                "months_left": months_left,
                "gap": str(money(max(ZERO, gap))),
                "needed_per_month": str(needed),
                "progress": str(
                    min(Decimal(1), max(ZERO, value_now / target)).quantize(Decimal("0.001"))
                )
                if target > 0
                else "0",
                "status": status,
            }
        )
    order = {"total": 0, "cash": 1, "investing": 2}
    goals_out.sort(key=lambda g: (int(str(g["year"])), order[str(g["measure"])]))
    active = [g for g in goals_out if g["status"] in {"behind", "on_track"}]
    goal_need = Decimal(str(active[0]["needed_per_month"])) if active else ZERO
    rule_of_thumb = money(avg_income * Decimal("0.20"))
    suggested = max(goal_need, rule_of_thumb)
    if active:
        save_reason = (
            f"To reach your {active[0]['year']} goal you need about {goal_need:,.0f} kr a month."
        )
        if rule_of_thumb > goal_need:
            save_reason += " Saving 20% of income gets you there faster."
    elif avg_income > 0:
        save_reason = "A simple rule: save at least 20% of what you earn."
    else:
        save_reason = "Add this month's income and spending to get a suggestion."

    current_entry = months.get(now_key) or {}
    return {
        "today": today.isoformat(),
        "current_month": now_key,
        "categories": CATEGORIES,
        "start_savings": str(money(_dec(data["start_savings"]))),
        "start_month": first,
        "wealth_now": str(money(wealth_now)),
        "investments_now": str(investments_now),
        "cash_savings_now": str(money(wealth_now - Decimal(rows[-1]["investments"])))
        if rows
        else "0",
        "wealth_change_12m": str(money(wealth_now - Decimal(rows[-13]["wealth"])))
        if len(rows) >= 13
        else str(money(wealth_now - Decimal(rows[0]["wealth"])))
        if rows
        else "0",
        "avg_income": str(money(avg_income)),
        "avg_spending": str(money(avg_spending)),
        "avg_saved": str(money(avg_saved)),
        "savings_rate": str((avg_saved / avg_income).quantize(Decimal("0.001")))
        if avg_income > 0
        else None,
        "suggested_saving": str(suggested),
        "save_reason": save_reason,
        "this_month": {
            "month": now_key,
            "tracked": bool(current_entry),
            "income": str(_dec(current_entry.get("income"))),
            "spending": str(_spending(current_entry)) if current_entry else "0",
            "categories": {
                k: str(_dec(v)) for k, v in (current_entry.get("categories") or {}).items()
            },
        },
        "months": rows,
        "goals": goals_out,
    }


def save_month(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    data = _load(db)
    key = _month_key(str(payload.get("month") or budget_service.today_month(db)))
    categories = {
        str(k): str(_dec(v)) for k, v in (payload.get("categories") or {}).items() if _dec(v) != 0
    }
    income = _dec(payload.get("income"))
    spending = _dec(payload.get("spending"))
    if income < 0 or spending < 0 or any(_dec(v) < 0 for v in categories.values()):
        raise MoneyProblem("Use positive amounts.")
    entry = {
        "income": str(income),
        "spending": str(spending) if spending > 0 else "",
        "categories": categories,
        "note": str(payload.get("note") or "")[:500],
    }
    data["months"][key] = entry
    if not data.get("start_month") or key < data["start_month"]:
        data["start_month"] = key
    _save(db, data)
    return build_money(db)


def delete_month(db: Session, month: str) -> dict[str, Any]:
    data = _load(db)
    data["months"].pop(_month_key(month), None)
    _save(db, data)
    return build_money(db)


def save_profile(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    data = _load(db)
    if "start_savings" in payload:
        data["start_savings"] = str(_dec(payload["start_savings"]))
    if payload.get("start_month"):
        data["start_month"] = _month_key(str(payload["start_month"]))
    _save(db, data)
    return build_money(db)


def goal_key(year: int, measure: str) -> str:
    """One target per year and kind: "2027" (cash + investing), "2027-cash", ..."""
    return str(year) if measure == "total" else f"{year}-{measure}"


def save_goal(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    data = _load(db)
    try:
        year = int(str(payload.get("year")))
    except (TypeError, ValueError) as exc:
        raise MoneyProblem("Pick a year for the goal.") from exc
    if year < date.today().year or year > date.today().year + 60:
        raise MoneyProblem("Pick a year between now and 60 years ahead.")
    target = _dec(payload.get("target_wealth"))
    if target <= 0:
        raise MoneyProblem("The goal must be a positive amount.")
    measure = str(payload.get("measure") or "total")
    if measure not in {"total", "cash", "investing"}:
        raise MoneyProblem("Count cash, investing or both.")
    key = goal_key(year, measure)
    replaces = str(payload.get("replaces") or "")
    if replaces and replaces != key:
        data["goals"].pop(replaces, None)
    data["goals"][key] = {
        "year": year,
        "target_wealth": str(target),
        "label": str(payload.get("label") or "")[:120],
        "measure": measure,
    }
    _save(db, data)
    return build_money(db)


def delete_goal(db: Session, goal_id: str) -> dict[str, Any]:
    data = _load(db)
    data["goals"].pop(str(goal_id), None)
    _save(db, data)
    return build_money(db)
