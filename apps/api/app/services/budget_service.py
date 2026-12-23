"""Monthly budget plan: a smart version of the user's budget spreadsheet.

Each category has a default monthly amount, an active window (start/end month) and
per-month overrides, so nothing is copied across columns. Debts can carry a balance
(the plan stops paying once it is cleared) and savings goals can carry a target.
Past months are what happened; future months are the plan. Everything is computed
deterministically; insights are plain rule-based observations, never advice.
"""

from __future__ import annotations

import calendar
import uuid
from datetime import date
from decimal import ROUND_CEILING, Decimal, InvalidOperation
from typing import Any

from sqlalchemy.orm import Session

from app.domain.money import ZERO, money
from app.models import Setting

BUDGET_KEY = "budget_v1"
TYPES = ["fixed", "savings", "subscription", "debt", "other"]
TYPE_LABELS = {
    "fixed": "Fixed",
    "savings": "Savings",
    "subscription": "Subscriptions",
    "debt": "Debt",
    "other": "Other",
}


class BudgetProblem(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# ---------------------------------------------------------------- helpers


def _dec(value: Any) -> Decimal:
    if value in (None, "", "-"):
        return ZERO
    try:
        return Decimal(str(value).replace(",", ".").replace(" ", "").replace(" ", ""))
    except InvalidOperation as exc:
        raise BudgetProblem(f"'{value}' is not a number.") from exc


def month_key(value: str | date) -> str:
    if isinstance(value, date):
        return f"{value.year:04d}-{value.month:02d}"
    try:
        year, month = str(value).split("-")[:2]
        parsed = date(int(year), int(month), 1)
    except (ValueError, TypeError) as exc:
        raise BudgetProblem("Month must look like 2026-11.") from exc
    return f"{parsed.year:04d}-{parsed.month:02d}"


def add_months(key: str, count: int) -> str:
    year, month = (int(part) for part in key.split("-"))
    index = year * 12 + (month - 1) + count
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def months_between(first: str, last: str) -> list[str]:
    out = [first]
    while out[-1] < last:
        out.append(add_months(out[-1], 1))
    return out


def pay_date(data: dict[str, Any], key: str) -> date:
    """The day the salary for month `key` arrives: a per-month override (e.g. a bank
    holiday moves it to the 27th) or the usual payday clamped to the month's length."""
    override = (data.get("paydays") or {}).get(key)
    if override:
        return date.fromisoformat(override)
    year, month = (int(p) for p in key.split("-"))
    day = min(int(data.get("payday") or 1), calendar.monthrange(year, month)[1])
    return date(year, month, day)


def current_month(data: dict[str, Any] | None = None, today: date | None = None) -> str:
    """The budget month you are living in. A month starts when its salary arrives, so
    with payday 26 the "November" month runs from 26 Nov until December's salary."""
    today = today or date.today()
    key = month_key(today)
    if data is None:
        return key
    for candidate in (add_months(key, 1), key):
        if today >= pay_date(data, candidate):
            return candidate
    return add_months(key, -1)


def _load(db: Session) -> dict[str, Any]:
    row = db.get(Setting, BUDGET_KEY)
    data = dict(row.value) if row is not None and isinstance(row.value, dict) else {}
    data.setdefault("income_default", "0")
    data.setdefault("income", {})
    data.setdefault("categories", [])
    data.setdefault("goals", [])
    data.setdefault("payday", 1)
    data.setdefault("paydays", {})
    return data


def _save(db: Session, data: dict[str, Any]) -> None:
    row = db.get(Setting, BUDGET_KEY)
    if row is None:
        db.add(Setting(key=BUDGET_KEY, value=data))
    else:
        row.value = dict(data)
    db.commit()


# ---------------------------------------------------------------- engine


def _planned(category: dict[str, Any], key: str) -> Decimal:
    start = category.get("start") or "0000-01"
    end = category.get("end")
    if key < start or (end and key > end):
        return ZERO
    overrides = category.get("overrides") or {}
    if key in overrides:
        return _dec(overrides[key])
    return _dec(category.get("amount"))


def _income(data: dict[str, Any], key: str) -> Decimal:
    income = data.get("income") or {}
    if key in income:
        return _dec(income[key])
    return _dec(data.get("income_default"))


def category_series(category: dict[str, Any], keys: list[str]) -> dict[str, Decimal]:
    """Amounts per month, with debt payments stopping once the balance is cleared."""
    series = {key: _planned(category, key) for key in keys}
    balance_text = category.get("debt_balance")
    if category.get("type") == "debt" and balance_text not in (None, ""):
        remaining = _dec(balance_text)
        as_of = category.get("debt_as_of") or month_key(date.today())
        for key in keys:
            if key < as_of:
                continue
            pay = min(series[key], max(ZERO, remaining))
            series[key] = pay
            remaining -= pay
    return series


def _range(data: dict[str, Any], *, ahead: int = 12) -> list[str]:
    now = current_month(data)
    starts = [c.get("start") for c in data["categories"] if c.get("start")]
    explicit = [k for c in data["categories"] for k in (c.get("overrides") or {})]
    explicit += list((data.get("income") or {}).keys())
    first = min([*starts, add_months(now, -5)])
    last = max([*explicit, add_months(now, ahead)])
    return months_between(first, last)


def _pot_balance(
    category: dict[str, Any],
    series: dict[str, Decimal],
    now: str,
    checkpoint: dict[str, Any] | None,
) -> Decimal:
    """What is in a pot now: the last balance check plus contributions after it,
    or (without a check) the opening balance plus every contribution so far.
    A pot created after the check was not part of it, so it counts from its start."""
    if checkpoint and category["id"] in (checkpoint.get("balances") or {}):
        base = _dec((checkpoint.get("balances") or {}).get(category["id"]))
        after = checkpoint["month"]
        return base + sum((v for k, v in series.items() if after < k <= now), ZERO)
    return _dec(category.get("start_balance")) + sum(
        (v for k, v in series.items() if k <= now), ZERO
    )


# ---------------------------------------------------------------- savings goals
#
# A goal ("Bike: 30 000 kr by Jun 2027") is fed by one or more savings categories that
# carry its goal_id. Its balance is what it already had plus what is in the linked pots.
# Linked categories stop contributing once the goal is full, so the plan frees that
# money automatically (like a debt that is paid off).


def _first_open_month(now: str, checkpoint: dict[str, Any] | None) -> str:
    """First month whose contribution is not yet part of a known balance."""
    if checkpoint and checkpoint["month"] >= now:
        return add_months(checkpoint["month"], 1)
    return now


def _goal_links(data: dict[str, Any], goal_id: str) -> list[dict[str, Any]]:
    return [
        c
        for c in data["categories"]
        if c.get("goal_id") == goal_id and c.get("type") == "savings" and not c.get("invest")
    ]


def _goal_base(goal: dict[str, Any], links: list[dict[str, Any]], checkpoint: Any) -> Decimal:
    """The goal's own opening balance. Once a balance check is done after it was set and
    the goal has pots, the real pot balances already include that money."""
    if checkpoint and links and checkpoint["month"] >= (goal.get("balance_as_of") or "0000-01"):
        return ZERO
    return _dec(goal.get("start_balance"))


def _goal_saved(
    goal: dict[str, Any],
    links: list[dict[str, Any]],
    series: dict[str, dict[str, Decimal]],
    upto: str,
    checkpoint: dict[str, Any] | None,
) -> Decimal:
    return _goal_base(goal, links, checkpoint) + sum(
        (_pot_balance(c, series[c["id"]], upto, checkpoint) for c in links), ZERO
    )


def all_series(data: dict[str, Any], keys: list[str]) -> dict[str, dict[str, Decimal]]:
    """Every category's amounts per month, with goal-linked pots capped at the target."""
    series = {c["id"]: category_series(c, keys) for c in data["categories"]}
    now = current_month(data)
    checkpoint = data.get("checkpoint")
    open_from = _first_open_month(now, checkpoint)
    for goal in data.get("goals") or []:
        target = _dec(goal.get("target"))
        links = _goal_links(data, goal["id"])
        if target <= 0 or not links:
            continue
        running = _goal_saved(goal, links, series, add_months(open_from, -1), checkpoint)
        for key in keys:
            if key < open_from:
                continue
            for c in links:
                pay = min(series[c["id"]][key], max(ZERO, target - running))
                series[c["id"]][key] = pay
                running += pay
    return series


def _goal_view(
    data: dict[str, Any],
    goal: dict[str, Any],
    series: dict[str, dict[str, Decimal]],
    keys: list[str],
    now: str,
    leftover_now: Decimal,
) -> dict[str, Any]:
    checkpoint = data.get("checkpoint")
    links = _goal_links(data, goal["id"])
    open_from = _first_open_month(now, checkpoint)
    target = _dec(goal.get("target"))
    target_date = goal.get("target_date")
    saved_now = _goal_saved(goal, links, series, now, checkpoint)
    saved_before = _goal_saved(goal, links, series, add_months(open_from, -1), checkpoint)
    # What the plan puts in from now on, before the cap (the user's intent).
    planned = sum((_planned(c, open_from) for c in links), ZERO)

    eta: str | None = now if saved_now >= target else None
    if eta is None:
        running = saved_before
        for key in (k for k in keys if k >= open_from):
            running += sum((series[c["id"]][key] for c in links), ZERO)
            if running >= target:
                eta = key
                break
    if eta is None and planned > 0:
        # Beyond the visible range: extrapolate with the steady monthly amount.
        last = keys[-1]
        left = (
            target
            - saved_before
            - sum((series[c["id"]][k] for c in links for k in keys if k >= open_from), ZERO)
        )
        months_more = int((left / planned).to_integral_value(rounding=ROUND_CEILING))
        eta = add_months(last, months_more) if months_more < 600 else None

    gap = max(ZERO, target - saved_before)
    months_left = (
        len(months_between(open_from, target_date))
        if target_date and target_date >= open_from
        else 0
    )
    needed = money(gap / months_left) if months_left and gap > 0 else ZERO

    if saved_now >= target:
        status = "reached"
    elif not links or planned <= 0:
        status = "not_started"
    elif target_date and months_left == 0:
        status = "missed"
    elif target_date:
        status = "on_track" if eta and eta <= target_date else "behind"
    else:
        status = "on_track" if eta else "behind"

    suggestion = _goal_suggestion(
        status, needed, planned, eta, target_date, open_from, leftover_now, gap
    )
    return {
        "id": goal["id"],
        "name": goal.get("name") or "Goal",
        "target": str(money(target)),
        "target_date": target_date,
        "start_balance": str(money(_dec(goal.get("start_balance")))),
        "saved": str(money(max(saved_now, ZERO))),
        "progress": str(min(Decimal(1), max(ZERO, saved_now / target)).quantize(Decimal("0.001")))
        if target > 0
        else "0",
        "remaining": str(money(max(ZERO, target - saved_now))),
        "planned_per_month": str(money(planned)),
        "needed_per_month": str(needed),
        "shortfall_per_month": str(money(max(ZERO, needed - planned))),
        "to_save": str(money(gap)),
        "months_left": months_left,
        "first_open_month": open_from,
        "eta": eta,
        "status": status,
        "suggestion": suggestion,
        "categories": [
            {
                "id": c["id"],
                "name": c["name"],
                "amount": str(money(_planned(c, open_from))),
                "start": c.get("start"),
                "end": c.get("end"),
                "in_so_far": str(
                    money(sum((v for k, v in series[c["id"]].items() if k <= now), ZERO))
                ),
            }
            for c in links
        ],
    }


def _goal_suggestion(
    status: str,
    needed: Decimal,
    planned: Decimal,
    eta: str | None,
    target_date: str | None,
    open_from: str,
    leftover_now: Decimal,
    gap: Decimal,
) -> str:
    by = f" by {_label(target_date)}" if target_date else ""
    if status == "reached":
        return "Done. Its categories stop automatically, so that money is free again."
    if status == "missed":
        return "The date has passed. Pick a new date to get a fresh monthly amount."
    if status == "not_started":
        if needed > 0:
            return (
                f"Save {needed:,.0f} kr a month from {_label(open_from)} to get there{by}. "
                "Link a savings category to this goal to plan it."
            )
        return "Link a savings category to start filling it, or set a date to get a monthly amount."
    if status == "behind":
        if not target_date:
            return "The current plan never gets there. Add a monthly amount."
        short = needed - planned
        text = (
            f"You plan {planned:,.0f} kr a month but need {needed:,.0f} kr to make it{by}. "
            f"Add {short:,.0f} kr a month"
        )
        if eta:
            text += f", or expect to get there in {_label(eta)}"
        text += "."
        if leftover_now >= short > 0:
            text += f" This month's leftover ({leftover_now:,.0f} kr) would cover it."
        return text
    # on track
    if target_date and eta and eta < target_date:
        early = len(months_between(eta, target_date)) - 1
        text = f"On track: done in {_label(eta)}, {early} month{'s' if early != 1 else ''} early."
        if planned > needed * Decimal("1.15") and needed > 0:
            text += f" {needed:,.0f} kr a month would still make it on time."
        return text
    if eta:
        return f"On track: done in {_label(eta)}."
    return f"{gap:,.0f} kr to go."


def _goal_progress(
    category: dict[str, Any],
    series: dict[str, Decimal],
    now: str,
    checkpoint: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    if category.get("type") != "savings":
        return None
    saved = _pot_balance(category, series, now, checkpoint)
    target = ZERO if category.get("goal_id") else _dec(category.get("target"))
    out: dict[str, Any] = {"saved": str(money(saved)), "target": None, "eta": None}
    if target > 0:
        out["target"] = str(money(target))
        out["progress"] = str(min(Decimal(1), saved / target).quantize(Decimal("0.001")))
        running = saved
        eta = now if saved >= target else None
        if eta is None:
            for key in sorted(k for k in series if k > now):
                running += series[key]
                if running >= target:
                    eta = key
                    break
        out["eta"] = eta
        target_date = category.get("target_date")
        if target_date:
            out["target_date"] = target_date
            out["on_track"] = bool(eta and eta <= target_date)
            remaining_months = (
                len(months_between(add_months(now, 1), target_date)) if target_date > now else 0
            )
            gap = target - saved
            out["needed_per_month"] = (
                str(money(gap / remaining_months)) if remaining_months and gap > 0 else "0"
            )
    return out


def _debt_info(
    category: dict[str, Any], series: dict[str, Decimal], now: str
) -> dict[str, Any] | None:
    if category.get("type") != "debt":
        return None
    paid_off = None
    ordered = sorted(series)
    future_paying = [k for k in ordered if k >= now and series[k] > 0]
    if future_paying:
        paid_off = future_paying[-1]
    else:
        past = [k for k in ordered if k < now and series[k] > 0]
        paid_off = past[-1] if past else None
    balance = category.get("debt_balance")
    remaining = None
    if balance not in (None, ""):
        as_of = category.get("debt_as_of") or now
        remaining = _dec(balance) - sum((series[k] for k in ordered if as_of <= k < now), ZERO)
    last_payment = series[paid_off] if paid_off else ZERO
    return {
        "paid_off_after": paid_off,
        "remaining": str(money(max(ZERO, remaining))) if remaining is not None else None,
        "frees_per_month": str(money(last_payment)),
    }


def _insights(
    data: dict[str, Any],
    keys: list[str],
    series: dict[str, dict[str, Decimal]],
    totals: dict[str, Decimal],
    now: str,
) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    upcoming = [k for k in keys if k >= now][:13]

    for key in upcoming:
        leftover = _income(data, key) - totals[key]
        if leftover < 0:
            out.append(
                {
                    "tone": "bad",
                    "title": f"{_label(key)} is over budget by {abs(leftover):,.0f} kr",
                    "body": "You've planned more than you earn that month. "
                    "Trim a savings goal or move a payment.",
                }
            )
            break

    for category in data["categories"]:
        if category.get("type") != "debt":
            continue
        s = series[category["id"]]
        paying = [k for k in keys if s[k] > 0]
        if not paying:
            continue
        last = paying[-1]
        # A one-month heads-up before the last payment, then it disappears.
        if now == add_months(last, -1):
            freed = s[last]
            out.append(
                {
                    "tone": "good",
                    "title": f"Next month is the last {category['name']} payment",
                    "body": f"From {_label(add_months(last, 1))} you have about {freed:,.0f} kr "
                    "a month free. Decide where it goes: a savings goal or stocks.",
                }
            )

    checkpoint = data.get("checkpoint")
    if checkpoint:
        gap = _dec(checkpoint.get("expected")) - _dec(checkpoint.get("actual"))
        if gap > 0:
            out.append(
                {
                    "tone": "warn",
                    "title": f"{gap:,.0f} kr left your pots for unplanned spending",
                    "body": f"The plan expected {_dec(checkpoint.get('expected')):,.0f} kr by "
                    f"{_label(checkpoint['month'])}; "
                    f"you had {_dec(checkpoint.get('actual')):,.0f} kr. "
                    "Pots now count from the real balances.",
                }
            )

    subs = [c for c in data["categories"] if c.get("type") == "subscription"]
    if subs:
        monthly = sum((series[c["id"]][now] for c in subs), ZERO)
        if monthly > 0:
            out.append(
                {
                    "tone": "info",
                    "title": f"Subscriptions cost {monthly:,.0f} kr a month",
                    "body": f"That's {monthly * 12:,.0f} kr a year across "
                    f"{sum(1 for c in subs if series[c['id']][now] > 0)} subscriptions.",
                }
            )

    for category in data["categories"]:
        if category.get("type") == "savings":
            continue
        s = series[category["id"]]
        recent = [s[k] for k in keys if add_months(now, -6) <= k <= now and s[k] > 0]
        if len(recent) < 2:
            continue
        latest = recent[-1]
        before = next((v for v in reversed(recent) if v != latest), None)
        if before and latest >= before * Decimal("1.4") and latest - before >= 200:
            out.append(
                {
                    "tone": "warn",
                    "title": f"{category['name']} went up from {before:,.0f} to {latest:,.0f} kr",
                    "body": f"+{(latest - before) * 12:,.0f} kr a year. "
                    "Worth checking if that's still the right deal.",
                }
            )
            break

    income_now = _income(data, now)
    if income_now > 0:
        saving_now = sum(
            (series[c["id"]][now] for c in data["categories"] if c.get("type") == "savings"),
            ZERO,
        )
        rate = saving_now / income_now
        tone = "good" if rate >= Decimal("0.2") else "warn"
        out.append(
            {
                "tone": tone,
                "title": f"You put aside {rate:.0%} of your income",
                "body": (
                    "Above the 20% rule of thumb. Nice."
                    if rate >= Decimal("0.2")
                    else "Below the 20% rule of thumb. "
                    "Moving part of the leftover into a pot would close the gap."
                ),
            }
        )
    return out


def _label(key: str) -> str:
    year, month = (int(p) for p in key.split("-"))
    return date(year, month, 1).strftime("%b %Y")


def build_budget(db: Session) -> dict[str, Any]:
    data = _load(db)
    keys = _range(data)
    now = current_month(data)
    if now not in keys:
        keys = sorted({*keys, now})
    series = all_series(data, keys)
    totals = {key: sum((series[c["id"]][key] for c in data["categories"]), ZERO) for key in keys}

    months = []
    for key in keys:
        income = _income(data, key)
        by_type = {t: ZERO for t in TYPES}
        for c in data["categories"]:
            by_type[c.get("type", "other")] += series[c["id"]][key]
        months.append(
            {
                "month": key,
                "is_past": key < now,
                "is_current": key == now,
                "starts_on": pay_date(data, key).isoformat(),
                "pay_overridden": key in (data.get("paydays") or {}),
                "income": str(money(income)),
                "income_overridden": key in (data.get("income") or {}),
                "allocated": str(money(totals[key])),
                "leftover": str(money(income - totals[key])),
                "by_type": {t: str(money(v)) for t, v in by_type.items()},
            }
        )

    categories = []
    for c in data["categories"]:
        s = series[c["id"]]
        categories.append(
            {
                "id": c["id"],
                "name": c["name"],
                "type": c.get("type", "other"),
                "amount": str(money(_dec(c.get("amount")))),
                "start": c.get("start"),
                "end": c.get("end"),
                "invest": bool(c.get("invest")),
                "goal_id": c.get("goal_id"),
                "target": c.get("target"),
                "target_date": c.get("target_date"),
                "start_balance": c.get("start_balance") or "0",
                "debt_balance": c.get("debt_balance"),
                "values": {k: str(money(s[k])) for k in keys},
                "overridden": sorted((c.get("overrides") or {}).keys()),
                "goal": _goal_progress(c, s, now, data.get("checkpoint")),
                "debt": _debt_info(c, s, now),
                "year_total": str(money(sum((s[k] for k in keys if k[:4] == now[:4]), ZERO))),
            }
        )

    leftover_now = _income(data, now) - totals[now]
    goals = [_goal_view(data, g, series, keys, now, leftover_now) for g in data["goals"]]

    return {
        "current_month": now,
        "today": date.today().isoformat(),
        "payday": int(data.get("payday") or 1),
        "months": months,
        "goals": goals,
        "types": [{"id": t, "label": TYPE_LABELS[t]} for t in TYPES],
        "income_default": str(money(_dec(data.get("income_default")))),
        "categories": categories,
        "insights": _insights(data, keys, series, totals, now),
        "has_data": bool(data["categories"]),
        "checkpoint": data.get("checkpoint"),
    }


# ---------------------------------------------------------------- queries used elsewhere


def invest_amount(db: Session, key: str | None = None) -> Decimal | None:
    """Planned monthly amount for categories flagged as stock investing."""
    data = _load(db)
    key = key or current_month(data)
    flagged = [c for c in data["categories"] if c.get("invest")]
    if not flagged:
        return None
    return sum((_planned(c, key) for c in flagged), ZERO)


def goal_opening_cash(db: Session) -> Decimal:
    """Money goals already had when they were created ("already saved") that is not yet
    part of a balance check. It is real cash, so it counts towards wealth."""
    data = _load(db)
    checkpoint = data.get("checkpoint")
    return sum((_goal_base(g, _goal_links(data, g["id"]), checkpoint) for g in data["goals"]), ZERO)


def pot_opening_cash(db: Session) -> Decimal:
    """What savings pots already held when they were added ("already in this pot")."""
    return sum(
        (
            _dec(c.get("start_balance"))
            for c in _load(db)["categories"]
            if c.get("type") == "savings" and not c.get("invest")
        ),
        ZERO,
    )


def checkpoint_total(db: Session) -> tuple[str, Decimal] | None:
    """(month, total cash in pots + other savings) at the last balance check, plus pots
    created after the check (they weren't in it) up to that month."""
    data = _load(db)
    checkpoint = data.get("checkpoint")
    if not checkpoint:
        return None
    month = checkpoint["month"]
    covered = checkpoint.get("balances") or {}
    newer = [
        c
        for c in data["categories"]
        if c.get("type") == "savings" and not c.get("invest") and c["id"] not in covered
    ]
    extra = ZERO
    if newer:
        keys = _range(data)
        series = all_series(data, keys)
        extra = sum((_pot_balance(c, series[c["id"]], month, None) for c in newer), ZERO)
    return month, _dec(checkpoint.get("actual")) + extra


def first_month(db: Session) -> str | None:
    starts = [c.get("start") for c in _load(db)["categories"] if c.get("start")]
    return min(starts) if starts else None


def monthly_flows(db: Session, keys: list[str]) -> dict[str, dict[str, Decimal]]:
    """Per month: income, total planned, cash saving (savings goals not invested)."""
    data = _load(db)
    out: dict[str, dict[str, Decimal]] = {}
    if not data["categories"]:
        return out
    series = all_series(data, keys)
    for key in keys:
        allocated = sum((series[c["id"]][key] for c in data["categories"]), ZERO)
        saving = sum(
            (
                series[c["id"]][key]
                for c in data["categories"]
                if c.get("type") == "savings" and not c.get("invest")
            ),
            ZERO,
        )
        invest = sum((series[c["id"]][key] for c in data["categories"] if c.get("invest")), ZERO)
        out[key] = {
            "income": _income(data, key),
            "allocated": allocated,
            "saving": saving,
            "invest": invest,
        }
    return out


# ---------------------------------------------------------------- mutations


def _find(data: dict[str, Any], category_id: str) -> dict[str, Any]:
    for category in data["categories"]:
        if category["id"] == category_id:
            found: dict[str, Any] = category
            return found
    raise BudgetProblem("Category not found.", status_code=404)


def save_category(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    data = _load(db)
    name = str(payload.get("name") or "").strip()
    if not name:
        raise BudgetProblem("Give the category a name.")
    ctype = str(payload.get("type") or "other")
    if ctype not in TYPES:
        raise BudgetProblem("Unknown category type.")
    amount = _dec(payload.get("amount"))
    if amount < 0:
        raise BudgetProblem("Use a positive amount.")
    start = month_key(payload.get("start") or current_month(data))
    end = month_key(payload["end"]) if payload.get("end") else None
    if end and end < start:
        raise BudgetProblem("The end month is before the start month.")
    goal_id = payload.get("goal_id") or None
    if goal_id and (ctype != "savings" or payload.get("invest")):
        goal_id = None
    if goal_id and not any(g["id"] == goal_id for g in data["goals"]):
        raise BudgetProblem("That goal no longer exists.")
    fields = {
        "name": name[:80],
        "type": ctype,
        "amount": str(amount),
        "start": start,
        "end": end,
        "invest": bool(payload.get("invest")) and ctype == "savings",
        "goal_id": goal_id,
        "target": str(_dec(payload["target"])) if payload.get("target") else None,
        "target_date": month_key(payload["target_date"]) if payload.get("target_date") else None,
        "start_balance": str(_dec(payload.get("start_balance"))),
        "debt_balance": str(_dec(payload["debt_balance"]))
        if payload.get("debt_balance") not in (None, "")
        else None,
    }
    if ctype == "debt" and fields["debt_balance"] is not None:
        fields["debt_as_of"] = current_month(data)
    category_id = payload.get("id")
    if category_id:
        category = _find(data, str(category_id))
        category.update(fields)
    else:
        data["categories"].append({"id": uuid.uuid4().hex[:10], "overrides": {}, **fields})
    _save(db, data)
    return build_budget(db)


def save_goal(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    data = _load(db)
    name = str(payload.get("name") or "").strip()
    if not name:
        raise BudgetProblem("Give the goal a name.")
    target = _dec(payload.get("target"))
    if target <= 0:
        raise BudgetProblem("The target must be a positive amount.")
    target_date = month_key(payload["target_date"]) if payload.get("target_date") else None
    if target_date and target_date < current_month(data):
        raise BudgetProblem("Pick a date from this month on.")
    start_balance = _dec(payload.get("start_balance"))
    if start_balance < 0:
        raise BudgetProblem("Already saved can't be negative.")
    fields = {
        "name": name[:60],
        "target": str(target),
        "target_date": target_date,
        "start_balance": str(start_balance),
    }
    goal_id = payload.get("id")
    if goal_id:
        goal = next((g for g in data["goals"] if g["id"] == goal_id), None)
        if goal is None:
            raise BudgetProblem("Goal not found.", status_code=404)
        if _dec(goal.get("start_balance")) != start_balance:
            fields["balance_as_of"] = current_month(data)
        goal.update(fields)
    else:
        data["goals"].append(
            {"id": uuid.uuid4().hex[:10], "balance_as_of": current_month(data), **fields}
        )
    _save(db, data)
    return build_budget(db)


def delete_goal(db: Session, goal_id: str, with_categories: bool = False) -> dict[str, Any]:
    """Delete a goal. Its categories either become general savings (the money keeps
    counting) or are deleted with it."""
    data = _load(db)
    if not any(g["id"] == goal_id for g in data["goals"]):
        raise BudgetProblem("Goal not found.", status_code=404)
    data["goals"] = [g for g in data["goals"] if g["id"] != goal_id]
    if with_categories:
        data["categories"] = [c for c in data["categories"] if c.get("goal_id") != goal_id]
    else:
        for category in data["categories"]:
            if category.get("goal_id") == goal_id:
                category["goal_id"] = None
    _save(db, data)
    return build_budget(db)


def add_to_goal(db: Session, goal_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Put a one-off amount towards a goal in one month. It goes on top of the goal's
    category for that month; without a category, a one-month one is created."""
    data = _load(db)
    goal = next((g for g in data["goals"] if g["id"] == goal_id), None)
    if goal is None:
        raise BudgetProblem("Goal not found.", status_code=404)
    amount = _dec(payload.get("amount"))
    if amount <= 0:
        raise BudgetProblem("Use an amount above 0.")
    key = month_key(payload.get("month") or current_month(data))
    links = _goal_links(data, goal_id)
    if not links:
        data["categories"].append(
            {
                "id": uuid.uuid4().hex[:10],
                "name": goal.get("name") or "Goal",
                "type": "savings",
                "amount": str(amount),
                "start": key,
                "end": key,
                "overrides": {},
                "invest": False,
                "goal_id": goal_id,
                "target": None,
                "target_date": None,
                "start_balance": "0",
                "debt_balance": None,
            }
        )
        _save(db, data)
        return build_budget(db)
    # Prefer the category already paying in that month, else the main (largest) one.
    active = [c for c in links if _planned(c, key) > 0]
    target = max(active or links, key=lambda c: (_planned(c, key), _dec(c.get("amount"))))
    return set_cell(
        db,
        {
            "category_id": target["id"],
            "month": key,
            "amount": str(_planned(target, key) + amount),
            "scope": "month",
        },
    )


def delete_category(db: Session, category_id: str) -> dict[str, Any]:
    data = _load(db)
    _find(data, category_id)
    data["categories"] = [c for c in data["categories"] if c["id"] != category_id]
    # Money a balance check found in this pot is still in the bank: keep it as
    # "other savings" instead of leaving it on a category that no longer exists.
    checkpoint = data.get("checkpoint")
    if checkpoint and category_id in (checkpoint.get("balances") or {}):
        moved = _dec(checkpoint["balances"].pop(category_id))
        checkpoint["other"] = str(_dec(checkpoint.get("other")) + moved)
    _save(db, data)
    return build_budget(db)


def set_cell(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Change one month's amount. scope='month' overrides that month only;
    scope='onward' changes the default from that month on (keeping history)."""
    data = _load(db)
    _apply_cell(data, payload)
    _save(db, data)
    return build_budget(db)


def set_month(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Save a whole month at once: {"month": "2027-01", "scope": "month"|"onward",
    "cells": [{"category_id": "income"|<id>, "amount": "1234"}, ...]}. All or nothing."""
    data = _load(db)
    month = payload.get("month") or current_month(data)
    scope = payload.get("scope", "month")
    cells = payload.get("cells") or []
    if not isinstance(cells, list):
        raise BudgetProblem("Send the amounts as a list.")
    for cell in cells:
        _apply_cell(
            data,
            {
                "category_id": cell.get("category_id"),
                "amount": cell.get("amount"),
                "month": month,
                "scope": cell.get("scope", scope),
            },
        )
    _save(db, data)
    return build_budget(db)


def _apply_cell(data: dict[str, Any], payload: dict[str, Any]) -> None:
    key = month_key(payload.get("month") or current_month(data))
    value = _dec(payload.get("amount"))
    if value < 0:
        raise BudgetProblem("Use a positive amount.")
    scope = payload.get("scope", "month")
    target = payload.get("category_id")

    if target == "income":
        if scope == "onward":
            for k in list(data["income"]):
                if k >= key:
                    del data["income"][k]
            history_keys = [k for k in _range(data) if k < key and k not in data["income"]]
            old_default = data.get("income_default")
            for k in history_keys:
                data["income"][k] = old_default
            data["income_default"] = str(value)
        else:
            data["income"][key] = str(value)
        return

    category = _find(data, str(target))
    overrides: dict[str, str] = category.setdefault("overrides", {})
    if scope == "onward":
        start = category.get("start") or key
        for k in months_between(start, add_months(key, -1)) if start < key else []:
            if k not in overrides:
                overrides[k] = category.get("amount") or "0"
        for k in list(overrides):
            if k >= key:
                del overrides[k]
        category["amount"] = str(value)
        if key < start:
            category["start"] = key
        if category.get("end") and category["end"] < key:
            category["end"] = None
    else:
        overrides[key] = str(value)
        if key < (category.get("start") or key):
            for k in months_between(key, add_months(category["start"], -1)):
                overrides.setdefault(k, "0")
            overrides[key] = str(value)
            category["start"] = key
        if category.get("end") and key > category["end"]:
            for k in months_between(add_months(category["end"], 1), key):
                overrides.setdefault(k, "0")
            overrides[key] = str(value)
            category["end"] = None


def set_payday(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """{"day": 26} sets the usual payday; {"month": "2026-12", "date": "2026-12-27"}
    moves one month's salary date; {"month": ..., "date": null} resets it."""
    data = _load(db)
    if "day" in payload:
        try:
            day = int(payload["day"])
        except (TypeError, ValueError) as exc:
            raise BudgetProblem("Payday must be a day of the month.") from exc
        if not 1 <= day <= 31:
            raise BudgetProblem("Payday must be between 1 and 31.")
        data["payday"] = day
    if payload.get("month"):
        key = month_key(payload["month"])
        if payload.get("date"):
            try:
                chosen = date.fromisoformat(str(payload["date"]))
            except ValueError as exc:
                raise BudgetProblem("That isn't a valid date.") from exc
            usual = pay_date({"payday": data["payday"]}, key)
            if abs((chosen - usual).days) > 20:
                raise BudgetProblem(
                    f"Pick a date close to the usual payday ({usual.strftime('%-d %b')})."
                )
            data["paydays"][key] = chosen.isoformat()
        else:
            data["paydays"].pop(key, None)
    _clamp_checkpoint(data)
    _save(db, data)
    return build_budget(db)


def _clamp_checkpoint(data: dict[str, Any]) -> None:
    """A balance check can't belong to a month that hasn't started. When the payday
    moves the current month back, the check moves with it."""
    checkpoint = data.get("checkpoint")
    now = current_month(data)
    if checkpoint and checkpoint["month"] > now:
        checkpoint["month"] = now


def today_month(db: Session) -> str:
    return current_month(_load(db))


def set_income_default(db: Session, amount: Any) -> dict[str, Any]:
    data = _load(db)
    data["income_default"] = str(_dec(amount))
    _save(db, data)
    return build_budget(db)


def import_grid(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Replace the plan with a spreadsheet-style grid.

    payload = {"months": ["2026-05", ...], "income": [..per month..],
               "rows": [{"name", "type", "values": [..per month..], "target"?, ...}]}
    """
    keys = [month_key(m) for m in payload.get("months") or []]
    if not keys:
        raise BudgetProblem("No months in the grid.")
    income_values = [_dec(v) for v in payload.get("income") or []]
    income_map = {k: v for k, v in zip(keys, income_values, strict=False)}
    common_income = (
        max(set(income_map.values()), key=list(income_map.values()).count) if income_map else ZERO
    )
    data: dict[str, Any] = {
        "income_default": str(common_income),
        "income": {k: str(v) for k, v in income_map.items() if v != common_income},
        "categories": [],
        "goals": _load(db)["goals"],
    }
    for row in payload.get("rows") or []:
        values = [_dec(v) for v in row.get("values") or []]
        cells = dict(zip(keys, values, strict=False))
        active = [k for k in keys if cells.get(k, ZERO) > 0]
        if not active:
            continue
        first, last = active[0], active[-1]
        default = cells[last]
        trailing_empty = last != keys[-1]
        overrides = {
            k: str(cells.get(k, ZERO))
            for k in months_between(first, last)
            if cells.get(k, ZERO) != default
        }
        ctype = row.get("type") if row.get("type") in TYPES else "other"
        data["categories"].append(
            {
                "id": uuid.uuid4().hex[:10],
                "name": str(row["name"])[:80],
                "type": ctype,
                "amount": str(default),
                "start": first,
                "end": last if trailing_empty else None,
                "overrides": overrides,
                "invest": bool(row.get("invest")),
                "target": row.get("target"),
                "target_date": row.get("target_date"),
                "start_balance": "0",
                "debt_balance": None,
            }
        )
    _save(db, data)
    return build_budget(db)


def set_checkpoint(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Record real pot balances. Past months stay as history; from this month on the
    pots (and wealth) count from these amounts."""
    data = _load(db)
    key = month_key(payload.get("month") or current_month(data))
    pots = [c for c in data["categories"] if c.get("type") == "savings" and not c.get("invest")]
    raw = payload.get("balances") or {}
    balances: dict[str, str] = {}
    for pot in pots:
        value = _dec(raw.get(pot["id"]))
        if value < 0:
            raise BudgetProblem("Balances can't be negative.")
        balances[pot["id"]] = str(value)
    other = _dec(payload.get("other"))
    if other < 0:
        raise BudgetProblem("Balances can't be negative.")
    keys = _range(data)
    previous = data.get("checkpoint")
    series = all_series(data, keys)
    expected = sum((_pot_balance(p, series[p["id"]], key, previous) for p in pots), ZERO) + (
        _dec(previous.get("other")) if previous else ZERO
    )
    actual = sum((_dec(v) for v in balances.values()), ZERO) + other
    data["checkpoint"] = {
        "month": key,
        "date": date.today().isoformat(),
        "balances": balances,
        "other": str(other),
        "expected": str(money(expected)),
        "actual": str(money(actual)),
    }
    _save(db, data)
    return build_budget(db)


def clear_checkpoint(db: Session) -> dict[str, Any]:
    data = _load(db)
    data.pop("checkpoint", None)
    _save(db, data)
    return build_budget(db)
