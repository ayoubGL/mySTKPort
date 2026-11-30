"""Simple stock ideas: a curated energy/shipping universe ranked by a transparent score.

Every number here is computed deterministically from stored market data. The score is a
screening aid, not a forecast or a buy signal on its own.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.market_data import build_market_provider
from app.api.schemas import CandidateOut
from app.models import Instrument, WatchlistItem
from app.services import budget_service
from app.services.discover_service import list_candidates
from app.services.settings_service import get_user_settings

THEMES = ("Energy", "Shipping")

# Oslo Børs names the user follows. Yahoo tickers.
UNIVERSE: list[tuple[str, str, str]] = [
    ("EQNR.OL", "Equinor", "Energy"),
    ("AKRBP.OL", "Aker BP", "Energy"),
    ("VAR.OL", "Vår Energi", "Energy"),
    ("DNO.OL", "DNO", "Energy"),
    ("OKEA.OL", "OKEA", "Energy"),
    ("BWE.OL", "BW Energy", "Energy"),
    ("SUBC.OL", "Subsea7", "Energy"),
    ("TGS.OL", "TGS", "Energy"),
    ("FRO.OL", "Frontline", "Shipping"),
    ("HAFNI.OL", "Hafnia", "Shipping"),
    ("HAUTO.OL", "Höegh Autoliners", "Shipping"),
    ("WAWI.OL", "Wallenius Wilhelmsen", "Shipping"),
    ("MPCC.OL", "MPC Container Ships", "Shipping"),
    ("BWLPG.OL", "BW LPG", "Shipping"),
    ("ODF.OL", "Odfjell", "Shipping"),
    ("WWI.OL", "Wilh. Wilhelmsen", "Shipping"),
    ("SNI.OL", "Stolt-Nielsen", "Shipping"),
]

D = Decimal


def _clamp(value: Decimal, low: Decimal, high: Decimal) -> Decimal:
    return max(low, min(high, value))


@dataclass
class ScoredIdea:
    candidate: CandidateOut
    theme: str
    score: int
    verdict: str
    tone: str
    reasons: list[str]
    parts: dict[str, int]


def ensure_universe(db: Session) -> int:
    """Add any missing universe names to the watchlist. Returns how many were added."""
    added = 0
    for ticker, name, theme in UNIVERSE:
        instrument = db.scalar(select(Instrument).where(Instrument.ticker == ticker))
        if instrument is None:
            instrument = Instrument(
                ticker=ticker,
                name=name,
                currency="NOK",
                exchange="OL",
                country="Norway",
                sector="Energy" if theme == "Energy" else "Industrials",
                dividend_policy_flag="VARIABLE",
                is_etf=False,
                active=True,
            )
            db.add(instrument)
            db.flush()
        exists = db.scalar(
            select(WatchlistItem).where(WatchlistItem.instrument_id == instrument.id)
        )
        if exists is None:
            db.add(WatchlistItem(instrument_id=instrument.id, target_sector=theme))
            added += 1
    db.commit()
    return added


def _theme(candidate: CandidateOut) -> str:
    if candidate.target_sector in THEMES:
        return candidate.target_sector
    if (candidate.sector or "") == "Energy":
        return "Energy"
    return candidate.target_sector or candidate.sector or "Other"


def score_candidate(
    candidate: CandidateOut, *, max_stock_weight: Decimal, max_sector_weight: Decimal
) -> ScoredIdea:
    reasons: list[str] = []
    has_price = candidate.price > 0 and candidate.price_date is not None

    # 1. Quality (45%): the deterministic health model.
    if candidate.health_score is not None:
        quality = D(candidate.health_score)
    else:
        quality = D(40)
        reasons.append("Not enough history for a full health check yet.")

    # 2. Income (25%): yield, capped so a one-off payout can't dominate.
    yld = candidate.current_yield or D(0)
    income = _clamp(yld / D("0.08"), D(0), D(1)) * 100
    if yld > D("0.15"):
        income = D(55)
        reasons.append(f"Yield of {yld:.0%} is unusually high and may not repeat.")
    elif yld >= D("0.04"):
        reasons.append(f"Pays a solid dividend ({yld:.1%} over the last year).")
    elif yld > 0:
        reasons.append(f"Small dividend ({yld:.1%}).")
    else:
        reasons.append("No dividend paid in the last year.")

    # 3. Trend (15%): one-year price change, mapped from -30%..+40%.
    ret = candidate.one_year_return
    if ret is None:
        trend = D(50)
    else:
        trend = _clamp((ret + D("0.30")) / D("0.70"), D(0), D(1)) * 100
        if ret <= D("-0.20"):
            reasons.append(f"Price is down {abs(ret):.0%} over a year.")
        elif ret >= D("0.15"):
            reasons.append(f"Price is up {ret:.0%} over a year.")

    # 4. Fit (15%): does it keep your portfolio balanced?
    weight = candidate.current_weight or D(0)
    if candidate.held and weight >= max_stock_weight:
        fit = D(15)
        reasons.append(f"Already {weight:.0%} of your portfolio, at your size limit.")
    elif candidate.sector_weight >= max_sector_weight:
        fit = D(30)
        reasons.append("Your portfolio already has a lot in this sector.")
    elif candidate.held:
        fit = D(80)
    else:
        fit = D(100)

    total = quality * D("0.45") + income * D("0.25") + trend * D("0.15") + fit * D("0.15")
    score = int(total.quantize(D(1)))

    flags = [flag for flag in candidate.health_flags if flag and not flag.startswith("Missing")]
    healthy = candidate.health_status == "HEALTHY"

    if not has_price:
        verdict, tone = "Waiting for data", "muted"
        score = 0
    elif candidate.health_status == "RED_FLAG":
        verdict, tone = "Avoid for now", "bad"
        if flags:
            reasons.insert(0, flags[0])
    elif candidate.held and score >= 65 and candidate.health_status != "INSUFFICIENT_DATA":
        verdict, tone = "Keep investing", "good"
    elif candidate.held:
        verdict, tone = "Hold, don't add", "warn"
    elif score >= 80 and healthy:
        verdict, tone = "Strong candidate", "good"
    elif score >= 65:
        verdict, tone = "Worth a look", "ok"
    else:
        verdict, tone = "Wait", "warn"
    if tone != "bad" and flags:
        reasons.append(flags[0])

    return ScoredIdea(
        candidate=candidate,
        theme=_theme(candidate),
        score=score,
        verdict=verdict,
        tone=tone,
        reasons=reasons[:4],
        parts={
            "quality": int(quality),
            "income": int(income),
            "trend": int(trend),
            "fit": int(fit),
        },
    )


def _idea_dict(idea: ScoredIdea) -> dict[str, Any]:
    c = idea.candidate
    return {
        "watchlist_id": c.watchlist_id,
        "ticker": c.ticker,
        "name": c.name,
        "theme": idea.theme,
        "currency": c.currency,
        "price": str(c.price),
        "price_date": c.price_date.isoformat() if c.price_date else None,
        "held": c.held,
        "weight": str(c.current_weight),
        "dividend_yield": str(c.current_yield),
        "one_year_return": str(c.one_year_return) if c.one_year_return is not None else None,
        "health_status": c.health_status,
        "score": idea.score,
        "verdict": idea.verdict,
        "tone": idea.tone,
        "reasons": idea.reasons,
        "parts": idea.parts,
        "income_per_1000_nok": str(c.income_per_1000_nok),
        "in_universe": c.target_sector in THEMES,
    }


def build_ideas(db: Session) -> dict[str, Any]:
    settings = get_user_settings(db)
    constraints = settings.constraints
    candidates = list_candidates(db).items
    scored = [
        score_candidate(
            candidate,
            max_stock_weight=constraints.max_stock_weight,
            max_sector_weight=constraints.max_sector_weight,
        )
        for candidate in candidates
    ]
    tone_rank = {"good": 0, "ok": 0, "warn": 0, "bad": 1, "muted": 2}
    scored.sort(key=lambda idea: (tone_rank.get(idea.tone, 5), -idea.score, idea.candidate.ticker))
    planned = budget_service.invest_amount(db)
    budget = planned if planned and planned > 0 else settings.monthly_budget

    eligible = [i for i in scored if i.score > 0 and i.candidate.health_status != "RED_FLAG"]
    pick: dict[str, Any] | None = None
    if eligible:
        best = eligible[0]
        held_best = next((i for i in eligible if i.candidate.held), None)
        if held_best is not None and held_best.score >= best.score - 5:
            choice, mode = held_best, "keep"
        else:
            choice, mode = best, "new"
        name = choice.candidate.name
        if mode == "keep":
            headline = f"Keep investing in {name}"
            why = (
                f"It still scores {choice.score}/100, close to the best idea on your list, "
                "and adding to what you know keeps things simple."
            )
        else:
            headline = f"Consider {name}"
            why = f"It has the highest score on your list ({choice.score}/100)" + (
                ", ahead of what you already hold." if held_best else "."
            )
        pick = {
            "mode": mode,
            "headline": headline,
            "why": why,
            "amount_nok": str(budget),
            "idea": _idea_dict(choice),
            "runner_up": _idea_dict(eligible[1]) if len(eligible) > 1 else None,
        }

    waiting = sum(1 for i in scored if i.score == 0)
    return {
        "pick": pick,
        "ideas": [_idea_dict(i) for i in scored],
        "themes": ["All", *THEMES],
        "monthly_budget": str(budget),
        "waiting_for_data": waiting,
        "method": (
            "Score = 45% quality (health check on earnings, debt and dividend record) + "
            "25% dividend income (capped) + 15% one-year trend + 15% fit with your portfolio. "
            "A screening aid, not a forecast or financial advice."
        ),
    }


def search_market(db: Session, query: str) -> list[dict[str, Any]]:
    settings = get_user_settings(db)
    provider = build_market_provider(settings.providers.market_data)
    results = provider.search(query, limit=10)
    tracked = {
        row.ticker
        for row in db.scalars(
            select(Instrument).join(WatchlistItem, WatchlistItem.instrument_id == Instrument.id)
        ).all()
    }
    output: list[dict[str, Any]] = []
    for item in results:
        if item.quote_type and item.quote_type.upper() not in {"EQUITY", "ETF", "MUTUALFUND"}:
            continue
        output.append(
            {
                "ticker": item.ticker,
                "name": item.name,
                "exchange": item.exchange,
                "type": item.quote_type,
                "tracked": item.ticker.upper() in tracked,
            }
        )
    return output
