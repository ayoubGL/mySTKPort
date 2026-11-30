"""Monthly budget plan: a smart version of the user's budget spreadsheet.

Each category has a default monthly amount, an active window (start/end month) and
per-month overrides, so nothing is copied across columns. Debts can carry a balance
(the plan stops paying once it is cleared) and savings goals can carry a target.
Past months are what happened; future months are the plan. Everything is computed
deterministically; insights are plain rule-based observations, never advice.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal, InvalidOperation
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


def current_month() -> str:
    return month_key(date.today())


def _load(db: Session) -> dict[str, Any]:
    row = db.get(Setting, BUDGET_KEY)
    data = dict(row.value) if row is not None and isinstance(row.value, dict) else {}
    data.setdefault("income_default", "0")
    data.setdefault("income", {})
    data.setdefault("categories", [])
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
        as_of = category.get("debt_as_of") or current_month()
        for key in keys:
            if key < as_of:
                continue
            pay = min(series[key], max(ZERO, remaining))
            series[key] = pay
            remaining -= pay
    return series


def _range(data: dict[str, Any], *, ahead: int = 12) -> list[str]:
    now = current_month()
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
    or (without a check) the opening balance plus every contribution so far."""
    if checkpoint:
        base = _dec((checkpoint.get("balances") or {}).get(category["id"]))
        after = checkpoint["month"]
        return base + sum((v for k, v in series.items() if after < k <= now), ZERO)
    return _dec(category.get("start_balance")) + sum(
        (v for k, v in series.items() if k <= now), ZERO
    )


def _goal_progress(
    category: dict[str, Any],
    series: dict[str, Decimal],
    now: str,
    checkpoint: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    if category.get("type") != "savings":
        return None
    saved = _pot_balance(category, series, now, checkpoint)
    target = _dec(category.get("target"))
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
        if last >= add_months(now, -1):
            freed = s[last]
            out.append(
                {
                    "tone": "good",
                    "title": f"{category['name']} is paid off after {_label(last)}",
                    "body": f"That frees about {freed:,.0f} kr a month from "
                    f"{_label(add_months(last, 1))}. "
                    "Decide now where it goes: a savings goal or stocks.",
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
    now = current_month()
    if now not in keys:
        keys = sorted({*keys, now})
    series = {c["id"]: category_series(c, keys) for c in data["categories"]}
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

    return {
        "current_month": now,
        "months": months,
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
    key = key or current_month()
    flagged = [c for c in data["categories"] if c.get("invest")]
    if not flagged:
        return None
    return sum((_planned(c, key) for c in flagged), ZERO)


def checkpoint_total(db: Session) -> tuple[str, Decimal] | None:
    """(month, total cash in pots + other savings) from the last balance check."""
    checkpoint = _load(db).get("checkpoint")
    if not checkpoint:
        return None
    return checkpoint["month"], _dec(checkpoint.get("actual"))


def first_month(db: Session) -> str | None:
    starts = [c.get("start") for c in _load(db)["categories"] if c.get("start")]
    return min(starts) if starts else None


def monthly_flows(db: Session, keys: list[str]) -> dict[str, dict[str, Decimal]]:
    """Per month: income, total planned, cash saving (savings goals not invested)."""
    data = _load(db)
    out: dict[str, dict[str, Decimal]] = {}
    if not data["categories"]:
        return out
    series = {c["id"]: category_series(c, keys) for c in data["categories"]}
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
    start = month_key(payload.get("start") or current_month())
    end = month_key(payload["end"]) if payload.get("end") else None
    if end and end < start:
        raise BudgetProblem("The end month is before the start month.")
    fields = {
        "name": name[:80],
        "type": ctype,
        "amount": str(amount),
        "start": start,
        "end": end,
        "invest": bool(payload.get("invest")) and ctype == "savings",
        "target": str(_dec(payload["target"])) if payload.get("target") else None,
        "target_date": month_key(payload["target_date"]) if payload.get("target_date") else None,
        "start_balance": str(_dec(payload.get("start_balance"))),
        "debt_balance": str(_dec(payload["debt_balance"]))
        if payload.get("debt_balance") not in (None, "")
        else None,
    }
    if ctype == "debt" and fields["debt_balance"] is not None:
        fields["debt_as_of"] = current_month()
    category_id = payload.get("id")
    if category_id:
        category = _find(data, str(category_id))
        category.update(fields)
    else:
        data["categories"].append({"id": uuid.uuid4().hex[:10], "overrides": {}, **fields})
    _save(db, data)
    return build_budget(db)


def delete_category(db: Session, category_id: str) -> dict[str, Any]:
    data = _load(db)
    _find(data, category_id)
    data["categories"] = [c for c in data["categories"] if c["id"] != category_id]
    _save(db, data)
    return build_budget(db)


def set_cell(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    """Change one month's amount. scope='month' overrides that month only;
    scope='onward' changes the default from that month on (keeping history)."""
    data = _load(db)
    key = month_key(payload.get("month") or current_month())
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
        _save(db, data)
        return build_budget(db)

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
    _save(db, data)
    return build_budget(db)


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
    key = month_key(payload.get("month") or current_month())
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
    expected = sum(
        (_pot_balance(p, category_series(p, keys), key, previous) for p in pots), ZERO
    ) + (_dec(previous.get("other")) if previous else ZERO)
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
