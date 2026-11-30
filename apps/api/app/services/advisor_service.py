"""Personal finance advisor: rule-based nudges, a daily quote and an optional AI note.

All numbers come from the budget, money and ideas services. The optional Claude note
only rephrases those computed facts; it is told never to add numbers of its own and
never to give buy/sell instructions. Without an API key everything else still works.
"""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import utcnow
from app.domain.money import ZERO
from app.models import Setting
from app.services import budget_service, ideas_service, money_service

logger = logging.getLogger(__name__)

NOTE_KEY = "advisor_note_v1"
ADVISOR_MODEL = "claude-opus-5-5"

# Only quotes with a well-documented source. "tags" pick a fitting one for the moment.
QUOTES: list[dict[str, Any]] = [
    {
        "text": "Beware of little expenses; a small leak will sink a great ship.",
        "author": "Benjamin Franklin",
        "source": "Poor Richard's Almanack",
        "tags": ["overspend", "subscriptions"],
    },
    {
        "text": "Saving is a hedge against life's inevitable ability to surprise the hell out "
        "of you at the worst possible moment.",
        "author": "Morgan Housel",
        "source": "The Psychology of Money",
        "tags": ["overspend", "buffer"],
    },
    {
        "text": "Spending money to show people how much money you have is the fastest way to "
        "have less money.",
        "author": "Morgan Housel",
        "source": "The Psychology of Money",
        "tags": ["overspend"],
    },
    {
        "text": "Annual income twenty pounds, annual expenditure nineteen nineteen and six, "
        "result happiness. Annual income twenty pounds, annual expenditure twenty pounds "
        "ought and six, result misery.",
        "author": "Charles Dickens",
        "source": "David Copperfield (Mr Micawber)",
        "tags": ["over_budget", "buffer"],
    },
    {
        "text": "It is not the man who has too little, but the man who craves more, that is poor.",
        "author": "Seneca",
        "source": "Letters to Lucilius, 2",
        "tags": ["overspend", "general"],
    },
    {
        "text": "Price is what you pay. Value is what you get.",
        "author": "Warren Buffett",
        "source": "Berkshire Hathaway letter, 2008",
        "tags": ["investing"],
    },
    {
        "text": "Rule No. 1: Never lose money. Rule No. 2: Never forget rule No. 1.",
        "author": "Warren Buffett",
        "source": "",
        "tags": ["investing", "risk"],
    },
    {
        "text": "The individual investor should act consistently as an investor and not as a "
        "speculator.",
        "author": "Benjamin Graham",
        "source": "The Intelligent Investor",
        "tags": ["investing", "risk"],
    },
    {
        "text": "The four most dangerous words in investing are: 'this time it's different.'",
        "author": "Sir John Templeton",
        "source": "",
        "tags": ["investing", "risk"],
    },
    {
        "text": "Know what you own, and know why you own it.",
        "author": "Peter Lynch",
        "source": "",
        "tags": ["investing"],
    },
    {
        "text": "Wealth is what you don't see.",
        "author": "Morgan Housel",
        "source": "The Psychology of Money",
        "tags": ["good", "general"],
    },
    {
        "text": "Den som sparer, den har.",
        "author": "Norwegian proverb",
        "source": "Whoever saves, has.",
        "tags": ["good", "buffer", "general"],
    },
]


def _dec(value: Any) -> Decimal:
    try:
        return Decimal(str(value))
    except Exception:
        return ZERO


def _kr(value: Decimal) -> str:
    return f"{value:,.0f} kr".replace(",", " ")


def _label(key: str) -> str:
    year, month = (int(p) for p in key.split("-"))
    return date(year, month, 1).strftime("%B %Y")


def _msg(
    kind: str, tone: str, title: str, body: str, action: str | None = None, href: str | None = None
) -> dict[str, Any]:
    return {
        "kind": kind,
        "tone": tone,
        "title": title,
        "body": body,
        "action": action,
        "href": href,
    }


def build_messages(db: Session) -> tuple[list[dict[str, Any]], set[str], dict[str, Any]]:
    """Rule-based messages, the tags describing the situation, and the raw facts."""
    budget = budget_service.build_budget(db)
    money = money_service.build_money(db)
    ideas = ideas_service.build_ideas(db)
    now = budget["current_month"]
    messages: list[dict[str, Any]] = []
    tags: set[str] = set()
    facts: dict[str, Any] = {"month": _label(now)}

    current = next((m for m in budget["months"] if m["month"] == now), None)
    if current:
        leftover = _dec(current["leftover"])
        income = _dec(current["income"])
        facts.update(
            income=_kr(income), planned=_kr(_dec(current["allocated"])), leftover=_kr(leftover)
        )
        if leftover < 0:
            tags.add("over_budget")
            messages.append(
                _msg(
                    "alert",
                    "bad",
                    f"You're {_kr(-leftover)} over budget in {_label(now)}",
                    "Pause one savings pot this month or move a payment. Don't borrow to cover it.",
                    "Open budget",
                    "/money",
                )
            )
        elif leftover >= 500:
            messages.append(
                _msg(
                    "tip",
                    "good",
                    f"{_kr(leftover)} is still unplanned this month",
                    "Give it a job before it disappears: a buffer pot for surprises is a "
                    "good home for it.",
                    "Open budget",
                    "/money",
                )
            )

    checkpoint = budget.get("checkpoint")
    if checkpoint:
        gap = _dec(checkpoint.get("expected")) - _dec(checkpoint.get("actual"))
        facts["last_balance_check"] = checkpoint.get("date")
        if gap > 0:
            tags.add("overspend")
            facts["unplanned_spending"] = _kr(gap)
            messages.append(
                _msg(
                    "nudge",
                    "warn",
                    f"{_kr(gap)} went to things outside the plan",
                    "It happens. The fix is a small 'Unexpected' pot each month, so surprises "
                    "don't eat your Morocco or bike money.",
                    "Add a pot",
                    "/money",
                )
            )
        days = (date.today() - date.fromisoformat(checkpoint["date"])).days
        if days > 35:
            messages.append(
                _msg(
                    "reminder",
                    "info",
                    f"Your balances were last checked {days} days ago",
                    "Two minutes with your bank app keeps every number here honest.",
                    "Update balances",
                    "/money",
                )
            )
    elif budget.get("has_data"):
        messages.append(
            _msg(
                "reminder",
                "info",
                "Your pot balances are estimates",
                "Check your bank once and type the real amounts. From then on the totals are real.",
                "Update balances",
                "/money",
            )
        )

    rate = money.get("savings_rate")
    if rate is not None:
        r = _dec(rate)
        facts["savings_rate"] = f"{r:.0%}"
        if r >= Decimal("0.2"):
            tags.add("good")
            messages.append(
                _msg(
                    "praise",
                    "good",
                    f"You keep {r:.0%} of what you earn",
                    "That's above the 20% rule of thumb. "
                    "Consistency beats intensity: keep it boring.",
                )
            )
        else:
            messages.append(
                _msg(
                    "nudge",
                    "warn",
                    f"You keep {r:.0%} of what you earn",
                    "Aim for 20%. The easiest win is moving part of the leftover into a pot "
                    "on payday, before you see it.",
                )
            )

    for goal in money.get("goals", []):
        if goal["status"] == "behind":
            messages.append(
                _msg(
                    "alert",
                    "warn",
                    f"Your {goal['year']} goal is slipping",
                    f"You need about {_kr(_dec(goal['needed_per_month']))} a month for "
                    f"{goal['months_left']} months; you're saving less than that.",
                    "See goals",
                    "/money",
                )
            )
            break
        if goal["status"] == "on_track":
            facts[f"goal_{goal['year']}"] = (
                f"{_dec(goal['progress']):.0%} of {_kr(_dec(goal['target_wealth']))}"
            )

    for category in budget["categories"]:
        debt = category.get("debt")
        if debt and debt.get("paid_off_after") and debt["paid_off_after"] < now:
            freed = _dec(debt["frees_per_month"])
            if freed > 0 and debt["paid_off_after"] >= budget_service.add_months(now, -2):
                messages.append(
                    _msg(
                        "tip",
                        "good",
                        f"{category['name']} is gone: {_kr(freed)} a month is free",
                        "Money that isn't given a job gets spent. Point it at a pot or at stocks "
                        "now, while it still feels new.",
                        "Open budget",
                        "/money",
                    )
                )
                break

    for category in budget["categories"]:
        goal = category.get("goal") or {}
        if goal.get("target") and goal.get("eta"):
            months_away = len(budget_service.months_between(now, goal["eta"])) - 1
            if 0 < months_away <= 2:
                messages.append(
                    _msg(
                        "praise",
                        "good",
                        f"{category['name']} hits its target in {_label(goal['eta'])}",
                        "Almost there. Decide now what that money does next.",
                    )
                )

    subs = sum(
        (
            _dec(c["values"].get(now, 0))
            for c in budget["categories"]
            if c["type"] == "subscription"
        ),
        ZERO,
    )
    if subs > 0:
        tags.add("subscriptions")
        facts["subscriptions_per_month"] = _kr(subs)

    pick = ideas.get("pick")
    if pick:
        tags.add("investing")
        facts["investing_pick"] = pick["headline"]
        facts["monthly_investing"] = _kr(_dec(pick["amount_nok"]))
        messages.append(
            _msg(
                "invest",
                "info",
                pick["headline"],
                f"{pick['why']} Your plan puts {_kr(_dec(pick['amount_nok']))} into stocks this "
                "month. A screening aid, not a promise.",
                "See ideas",
                "/ideas",
            )
        )
    owned_bad = [i for i in ideas.get("ideas", []) if i["held"] and i["tone"] == "bad"]
    if owned_bad:
        tags.add("risk")
        messages.append(
            _msg(
                "alert",
                "warn",
                f"{owned_bad[0]['name']} is flagged",
                (owned_bad[0]["reasons"] or ["Its health check failed."])[0]
                + " Don't add more until it recovers.",
                "See ideas",
                "/ideas",
            )
        )

    facts["wealth_now"] = _kr(_dec(money.get("wealth_now")))
    order = {"alert": 0, "nudge": 1, "reminder": 2, "tip": 3, "invest": 4, "praise": 5}
    messages.sort(key=lambda m: order.get(m["kind"], 9))
    return messages, tags, facts


def quote_for(tags: set[str], today: date | None = None) -> dict[str, Any]:
    today = today or date.today()
    priority = ["over_budget", "overspend", "risk", "subscriptions", "investing", "good", "buffer"]
    pool = []
    for tag in priority:
        if tag in tags:
            pool = [q for q in QUOTES if tag in q["tags"]]
            break
    # Rotate daily, and every few days fall back to the full list for variety.
    if not pool or today.toordinal() % 3 == 0:
        pool = QUOTES
    quote = pool[today.toordinal() % len(pool)]
    return {k: quote[k] for k in ("text", "author", "source")}


def build_advisor(db: Session) -> dict[str, Any]:
    messages, tags, facts = build_messages(db)
    settings = get_settings()
    note = _cached_note(db, facts)
    hour = utcnow().hour + 1  # Oslo, roughly
    greeting = "Good morning" if hour < 11 else "Good afternoon" if hour < 17 else "Good evening"
    return {
        "greeting": greeting,
        "headline": _headline(messages),
        "messages": messages,
        "quote": quote_for(tags),
        "ai_available": settings.openrouter_configured or settings.llm_configured,
        "ai_provider": _provider_label(),
        "note": note,
    }


def _headline(messages: list[dict[str, Any]]) -> str:
    alerts = sum(1 for m in messages if m["kind"] == "alert")
    if alerts:
        if alerts == 1:
            return "1 thing needs your attention."
        return f"{alerts} things need your attention."
    if any(m["kind"] == "nudge" for m in messages):
        return "Mostly on track, with one thing worth fixing."
    return "You're on track. Keep doing the boring things."


# ------------------------------------------------------------------ AI note


def _facts_hash(facts: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(facts, sort_keys=True).encode()).hexdigest()[:16]


def _cached_note(db: Session, facts: dict[str, Any]) -> dict[str, Any] | None:
    row = db.get(Setting, NOTE_KEY)
    if row is None or not isinstance(row.value, dict):
        return None
    value = dict(row.value)
    value["stale"] = (
        value.get("facts_hash") != _facts_hash(facts)
        or value.get("date") != date.today().isoformat()
    )
    return value


SYSTEM_PROMPT = """You are a calm, warm personal finance coach writing a short note to one person \
in Norway who is building savings and investing a small amount monthly on Oslo Børs.

Rules:
- Use ONLY the facts provided. Never introduce a number that is not in the facts.
- No buy/sell instructions, no price predictions, no tax or legal advice.
- 70-110 words, plain English, second person, no headings, no bullet points, no emojis.
- Acknowledge one thing going well, name the single most important thing to fix, and end \
with one concrete small action for this week.
- Tone: honest, encouraging, never preachy."""


def _provider_label() -> str | None:
    settings = get_settings()
    if settings.openrouter_configured:
        return f"OpenRouter · {settings.openrouter_model}"
    if settings.llm_configured:
        return f"Anthropic · {ADVISOR_MODEL}"
    return None


def _user_prompt(messages: list[dict[str, Any]], facts: dict[str, Any]) -> str:
    return (
        "Facts about my money this month (JSON):\n"
        + json.dumps(facts, ensure_ascii=False, indent=2)
        + "\n\nSignals the app already raised:\n"
        + "\n".join(f"- {m['title']}" for m in messages[:6])
        + "\n\nWrite my note."
    )


def _write_with_openrouter(prompt: str) -> tuple[str | None, str | None, str]:
    """OpenRouter's OpenAI-compatible chat completions endpoint. Returns (text, error, model)."""
    import httpx

    settings = get_settings()
    model = settings.openrouter_model
    try:
        response = httpx.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {settings.anthropic_api_key.strip()}",
                "X-Title": "Dividend Compass",
            },
            json={
                "model": model,
                # Reasoning models think before answering; leave room and keep it brief.
                "max_tokens": 4000,
                "reasoning": {"effort": "low", "exclude": True},
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
            },
            timeout=60.0,
        )
    except httpx.HTTPError:
        return None, "Could not reach OpenRouter.", model
    if response.status_code == 401:
        return None, "The OpenRouter API key on the server was rejected.", model
    if response.status_code == 402:
        return None, "Your OpenRouter account is out of credits.", model
    if response.status_code == 429:
        return None, "Too many requests right now. Try again in a minute.", model
    if response.status_code >= 400:
        logger.warning("OpenRouter note failed", extra={"status": response.status_code})
        return None, "The AI note could not be written right now.", model
    try:
        payload = response.json()
        choice = payload["choices"][0]
        text = (choice["message"].get("content") or "").strip()
        if not text and choice.get("finish_reason") == "length":
            return None, "The AI ran out of room before writing. Try again.", model
        model = payload.get("model") or model
    except (ValueError, KeyError, IndexError, TypeError):
        return None, "OpenRouter returned an unexpected answer.", model
    return (text or None), (None if text else "The AI returned an empty note."), model


def _write_with_anthropic(prompt: str) -> tuple[str | None, str | None, str]:
    import anthropic

    settings = get_settings()
    client = anthropic.Anthropic(api_key=settings.anthropic_api_key, timeout=60.0, max_retries=2)
    try:
        response = client.beta.messages.create(
            model=ADVISOR_MODEL,
            max_tokens=16000,
            output_config={"effort": "low"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": prompt}],
        )
    except anthropic.AuthenticationError:
        return None, "The Anthropic API key on the server was rejected.", ADVISOR_MODEL
    except anthropic.RateLimitError:
        return None, "Too many requests right now. Try again in a minute.", ADVISOR_MODEL
    except anthropic.APIStatusError as exc:
        logger.warning("Advisor note failed", extra={"status": exc.status_code})
        return None, "The AI note could not be written right now.", ADVISOR_MODEL
    except anthropic.APIConnectionError:
        return None, "Could not reach the AI service.", ADVISOR_MODEL
    if response.stop_reason == "refusal":
        return None, "The AI declined to write a note this time.", ADVISOR_MODEL
    text = "".join(b.text for b in response.content if b.type == "text").strip()
    return (text or None), (None if text else "The AI returned an empty note."), response.model


def generate_note(db: Session) -> dict[str, Any]:
    settings = get_settings()
    if not (settings.openrouter_configured or settings.llm_configured):
        return {"error": "Add an API key (ANTHROPIC_API_KEY) on the server to enable the note."}
    messages, _, facts = build_messages(db)
    prompt = _user_prompt(messages, facts)
    if settings.openrouter_configured:
        text, error, model = _write_with_openrouter(prompt)
    else:
        text, error, model = _write_with_anthropic(prompt)
    if error or not text:
        return {"error": error or "The AI returned an empty note."}
    note = {
        "text": text,
        "date": date.today().isoformat(),
        "facts_hash": _facts_hash(facts),
        "model": model,
    }
    row = db.get(Setting, NOTE_KEY)
    if row is None:
        db.add(Setting(key=NOTE_KEY, value=note))
    else:
        row.value = note
    db.commit()
    return {**note, "stale": False}
