"""Dividend health scoring.

This is an explainable heuristic, not a credit rating. Every component exposes its raw
input, the threshold band used, its weight and its contribution. Variable/special-dividend
payers are evaluated with income-stability logic rather than dividend-aristocrat logic.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any, Literal

from app.domain.enums import DividendPolicy, HealthStatus
from app.domain.money import ZERO

ComponentState = Literal["good", "neutral", "warn", "missing"]

COMPONENT_WEIGHTS: dict[str, int] = {
    "fcf_payout": 18,
    "earnings_payout": 10,
    "growth": 14,
    "cut_history": 14,
    "leverage": 12,
    "interest_coverage": 8,
    "stability": 10,
    "yield_sanity": 8,
    "valuation": 6,
}

LUMPY_SECTORS = {
    "Energy",
    "Materials",
    "Industrials",
    "Shipping",
    "Marine",
    "Seafood",
    "Consumer Discretionary",
}

SECTOR_LEVERAGE_TOLERANCE: dict[str, Decimal] = {
    "Utilities": Decimal("1.4"),
    "Telecommunications": Decimal("1.35"),
    "Communication Services": Decimal("1.35"),
    "Real Estate": Decimal("1.4"),
    "Consumer Staples": Decimal("1.05"),
    "Health Care": Decimal("1.0"),
    "Financials": Decimal("0"),
    "Energy": Decimal("0.8"),
    "Materials": Decimal("0.85"),
    "Industrials": Decimal("0.85"),
    "Information Technology": Decimal("0.8"),
}


@dataclass(frozen=True)
class HealthInput:
    instrument_id: int
    ticker: str
    as_of: date
    dividend_policy: DividendPolicy = DividendPolicy.UNKNOWN
    sector: str | None = None
    is_etf: bool = False
    payout_ratio_earnings: Decimal | None = None
    payout_ratio_fcf: Decimal | None = None
    dividend_growth_years: int | None = None
    years_since_last_cut: Decimal | None = None
    cuts_last_10_years: int | None = None
    net_debt_ebitda: Decimal | None = None
    interest_coverage: Decimal | None = None
    earnings_volatility: Decimal | None = None
    cash_flow_volatility: Decimal | None = None
    pe_ratio: Decimal | None = None
    sector_pe_median: Decimal | None = None
    dividend_yield: Decimal | None = None
    dividend_yield_5y_average: Decimal | None = None
    data_age_days: int | None = None


@dataclass(frozen=True)
class HealthComponent:
    key: str
    label: str
    value: Decimal | None
    unit: str
    display_value: str
    threshold: str
    score: int | None
    weight: int
    contribution: Decimal | None
    state: ComponentState
    explanation: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "value": str(self.value) if self.value is not None else None,
            "unit": self.unit,
            "display_value": self.display_value,
            "threshold": self.threshold,
            "score": self.score,
            "weight": self.weight,
            "contribution": str(self.contribution) if self.contribution is not None else None,
            "state": self.state,
            "explanation": self.explanation,
        }


@dataclass(frozen=True)
class HealthAssessment:
    instrument_id: int
    ticker: str
    as_of: date
    score: int | None
    status: HealthStatus
    confidence: Decimal
    components: tuple[HealthComponent, ...]
    flags: tuple[str, ...]
    policy_note: str

    def as_dict(self) -> dict[str, Any]:
        return {
            "instrument_id": self.instrument_id,
            "ticker": self.ticker,
            "as_of": self.as_of.isoformat(),
            "score": self.score,
            "status": self.status.value,
            "confidence": str(self.confidence),
            "components": [c.as_dict() for c in self.components],
            "flags": list(self.flags),
            "policy_note": self.policy_note,
        }


def _state(score: int | None) -> ComponentState:
    if score is None:
        return "missing"
    if score >= 70:
        return "good"
    if score >= 45:
        return "neutral"
    return "warn"


def _pct(value: Decimal | None) -> str:
    return f"{value * 100:.1f}%" if value is not None else "—"


def _num(value: Decimal | None, places: int = 2) -> str:
    return f"{value:.{places}f}" if value is not None else "—"


def _is_lumpy(inp: HealthInput) -> bool:
    return (
        inp.dividend_policy
        in (
            DividendPolicy.VARIABLE,
            DividendPolicy.SPECIAL,
            DividendPolicy.MIXED,
        )
        or (inp.sector or "") in LUMPY_SECTORS
    )


def _score_payout(ratio: Decimal | None, kind: str, lumpy: bool) -> int | None:
    if ratio is None:
        return None
    if ratio <= 0:
        return 0
    if kind == "fcf":
        bands = (
            [
                (Decimal("0.35"), 100),
                (Decimal("0.50"), 95),
                (Decimal("0.65"), 82),
                (Decimal("0.80"), 60),
                (Decimal("1.00"), 25),
            ]
            if not lumpy
            else [
                (Decimal("0.50"), 100),
                (Decimal("0.70"), 92),
                (Decimal("0.90"), 72),
                (Decimal("1.10"), 42),
                (Decimal("1.30"), 18),
            ]
        )
    else:
        bands = (
            [
                (Decimal("0.50"), 100),
                (Decimal("0.65"), 90),
                (Decimal("0.80"), 65),
                (Decimal("1.00"), 30),
            ]
            if not lumpy
            else [
                (Decimal("0.60"), 100),
                (Decimal("0.85"), 85),
                (Decimal("1.05"), 55),
                (Decimal("1.25"), 20),
            ]
        )
    for cap, score in bands:
        if ratio <= cap:
            return score
    return 8 if ratio <= bands[-1][0] * Decimal("1.25") else 0


def _component(
    key: str,
    label: str,
    value: Decimal | None,
    unit: str,
    display: str,
    threshold: str,
    score: int | None,
    explanation: str,
) -> HealthComponent:
    weight = COMPONENT_WEIGHTS[key]
    contribution = Decimal(score) * Decimal(weight) / Decimal("100") if score is not None else None
    return HealthComponent(
        key=key,
        label=label,
        value=value,
        unit=unit,
        display_value=display,
        threshold=threshold,
        score=score,
        weight=weight,
        contribution=contribution,
        state=_state(score),
        explanation=explanation,
    )


def _score_growth(years: int | None, lumpy: bool) -> int | None:
    if years is None:
        return None
    if lumpy:
        if years >= 5:
            return 100
        if years >= 3:
            return 80
        if years >= 2:
            return 60
        if years >= 1:
            return 40
        return 20
    if years >= 10:
        return 100
    if years >= 7:
        return 85
    if years >= 5:
        return 70
    if years >= 3:
        return 45
    if years >= 1:
        return 20
    return 0


def _score_cuts(cuts: int | None, lumpy: bool) -> int | None:
    if cuts is None:
        return None
    if cuts <= 0:
        return 100
    if lumpy:
        return {1: 65, 2: 35}.get(cuts, 10)
    return {1: 55, 2: 18}.get(cuts, 0)


def _leverage_tolerance(inp: HealthInput) -> Decimal:
    if inp.sector == "Financials":
        return ZERO
    return SECTOR_LEVERAGE_TOLERANCE.get(inp.sector or "", Decimal("1.0"))


def _score_leverage(ratio: Decimal | None, tolerance: Decimal) -> int | None:
    if ratio is None or tolerance <= 0:
        return None
    if ratio < 0:
        return 100
    adjusted = ratio / tolerance
    if adjusted <= Decimal("1"):
        return 100
    if adjusted <= Decimal("2"):
        return 82
    if adjusted <= Decimal("3"):
        return 58
    if adjusted <= Decimal("4.5"):
        return 22
    return 0


def _score_coverage(coverage: Decimal | None) -> int | None:
    if coverage is None:
        return None
    if coverage >= 10:
        return 100
    if coverage >= 6:
        return 90
    if coverage >= 4:
        return 75
    if coverage >= 3:
        return 55
    if coverage >= 2:
        return 30
    if coverage >= 1.5:
        return 10
    return 0


def _score_stability(earnings_vol: Decimal | None, cash_vol: Decimal | None) -> int | None:
    values = [v for v in (earnings_vol, cash_vol) if v is not None]
    if not values:
        return None
    volatility = sum(values) / Decimal(len(values))
    if volatility <= Decimal("0.10"):
        return 100
    if volatility <= Decimal("0.20"):
        return 86
    if volatility <= Decimal("0.35"):
        return 68
    if volatility <= Decimal("0.50"):
        return 42
    if volatility <= Decimal("0.70"):
        return 18
    return 5


def _score_yield_sanity(current: Decimal | None, average: Decimal | None) -> int | None:
    if current is None or average is None or average <= 0:
        return None
    ratio = current / average
    if ratio > Decimal("1.8"):
        return 30
    if ratio > Decimal("1.4"):
        return 62
    if ratio >= Decimal("0.6"):
        return 100
    if ratio >= Decimal("0.4"):
        return 52
    return 28


def _score_valuation(pe: Decimal | None, median: Decimal | None) -> int | None:
    if pe is None or median is None or median <= 0:
        return None
    if pe <= 0:
        return 15
    ratio = pe / median
    if ratio <= Decimal("0.80"):
        return 100
    if ratio <= Decimal("1.00"):
        return 85
    if ratio <= Decimal("1.25"):
        return 62
    if ratio <= Decimal("1.50"):
        return 38
    return 20


def assess_dividend_health(inp: HealthInput) -> HealthAssessment:
    lumpy = _is_lumpy(inp)
    tolerance = _leverage_tolerance(inp)
    fcf_score = _score_payout(inp.payout_ratio_fcf, "fcf", lumpy)
    earnings_score = _score_payout(inp.payout_ratio_earnings, "earnings", lumpy)

    fcf_component = _component(
        "fcf_payout",
        "Free-cash-flow payout",
        inp.payout_ratio_fcf,
        "ratio",
        _pct(inp.payout_ratio_fcf),
        (
            "At or below 50% scores best for variable payers; above 110% is a warning"
            if lumpy
            else "At or below 35% scores best; above 80% is a warning"
        ),
        fcf_score,
        "Cash coverage matters more than accounting earnings.",
    )
    earnings_component = _component(
        "earnings_payout",
        "Earnings payout",
        inp.payout_ratio_earnings,
        "ratio",
        _pct(inp.payout_ratio_earnings),
        (
            "At or below 60% scores best for variable payers; above 105% is a warning"
            if lumpy
            else "At or below 50% scores best; above 80% is a warning"
        ),
        earnings_score,
        "Accounting payout supports the cash view but is more cyclical.",
    )
    growth_component = _component(
        "growth",
        "Dividend growth",
        Decimal(inp.dividend_growth_years) if inp.dividend_growth_years is not None else None,
        "years",
        (f"{inp.dividend_growth_years} yrs" if inp.dividend_growth_years is not None else "—"),
        (
            "3+ growing years is solid for a variable payer"
            if lumpy
            else "7+ years of increases scores best"
        ),
        _score_growth(inp.dividend_growth_years, lumpy),
        "Longer growth histories receive more credit, with lower expectations for variable payers.",
    )
    cut_component = _component(
        "cut_history",
        "Cut history (10y)",
        Decimal(inp.cuts_last_10_years) if inp.cuts_last_10_years is not None else None,
        "cuts",
        (f"{inp.cuts_last_10_years} cut(s)" if inp.cuts_last_10_years is not None else "—"),
        "No cut scores best; two or more cuts are a serious warning",
        _score_cuts(inp.cuts_last_10_years, lumpy),
        "Actual reductions are more informative than the dividend's advertised yield.",
    )
    leverage_component = _component(
        "leverage",
        "Leverage",
        inp.net_debt_ebitda,
        "x",
        _num(inp.net_debt_ebitda, 1) + ("x" if inp.net_debt_ebitda is not None else ""),
        (
            "Not meaningful for banks"
            if tolerance == 0
            else (
                "Sector-adjusted comfort zone; net debt/EBITDA above "
                f"{tolerance * 4:.1f}x is a warning"
            )
        ),
        _score_leverage(inp.net_debt_ebitda, tolerance),
        "Higher debt makes a dividend more fragile in a downturn.",
    )
    coverage_component = _component(
        "interest_coverage",
        "Interest coverage",
        inp.interest_coverage,
        "x",
        _num(inp.interest_coverage, 1) + ("x" if inp.interest_coverage is not None else ""),
        "At or above 6x scores best; below 2x is a warning",
        _score_coverage(inp.interest_coverage),
        "How comfortably operating profit covers interest costs.",
    )
    stability_component = _component(
        "stability",
        "Cash-flow stability",
        inp.cash_flow_volatility,
        "ratio",
        _pct(inp.cash_flow_volatility),
        "Lower variation scores better; above 50% is a warning",
        _score_stability(inp.earnings_volatility, inp.cash_flow_volatility),
        "A dividend backed by steadier cash generation is more resilient.",
    )
    yield_component = _component(
        "yield_sanity",
        "Yield vs own history",
        (
            inp.dividend_yield / inp.dividend_yield_5y_average
            if inp.dividend_yield is not None
            and inp.dividend_yield_5y_average is not None
            and inp.dividend_yield_5y_average > 0
            else None
        ),
        "ratio",
        (
            f"{inp.dividend_yield * 100:.1f}% vs {inp.dividend_yield_5y_average * 100:.1f}% 5y avg"
            if inp.dividend_yield is not None and inp.dividend_yield_5y_average is not None
            else "—"
        ),
        "Within 0.6–1.4× its five-year average scores best; a spike above 1.8× is a warning",
        _score_yield_sanity(inp.dividend_yield, inp.dividend_yield_5y_average),
        "An unusually high yield is treated as a risk signal, never as a bonus.",
    )
    valuation_component = _component(
        "valuation",
        "Valuation sanity",
        inp.pe_ratio,
        "x",
        _num(inp.pe_ratio, 1) + ("x" if inp.pe_ratio is not None else ""),
        "P/E at or below the sector median scores best; this is not a buy signal",
        _score_valuation(inp.pe_ratio, inp.sector_pe_median),
        "A cheap-looking multiple can reflect a deteriorating business.",
    )

    components = (
        fcf_component,
        earnings_component,
        growth_component,
        cut_component,
        leverage_component,
        coverage_component,
        stability_component,
        yield_component,
        valuation_component,
    )
    available_weight = sum(c.weight for c in components if c.score is not None)
    available_points = sum((c.contribution for c in components if c.contribution is not None), ZERO)
    raw_score = (
        available_points / Decimal(available_weight) * Decimal("100")
        if available_weight > 0
        else None
    )

    freshness = Decimal("1")
    if inp.data_age_days is not None and inp.data_age_days > 30:
        freshness = max(Decimal("0.55"), Decimal("1") - Decimal(inp.data_age_days - 30) / 365)
    confidence = (
        (Decimal(available_weight) / Decimal("100")) * freshness if available_weight > 0 else ZERO
    )

    flags: list[str] = []
    critical = False
    if inp.payout_ratio_fcf is not None and inp.payout_ratio_fcf > Decimal("1.2"):
        flags.append("Free-cash-flow payout above 120% — the dividend may not be covered.")
        critical = True
    if inp.cuts_last_10_years is not None and inp.cuts_last_10_years > 0:
        flags.append(f"{inp.cuts_last_10_years} dividend cut(s) in the last 10 years.")
    if (
        inp.cuts_last_10_years is not None
        and inp.cuts_last_10_years > 0
        and inp.years_since_last_cut is not None
        and inp.years_since_last_cut < 1
    ):
        flags.append("Dividend cut within the last 12 months.")
        critical = True
    if tolerance > 0 and inp.net_debt_ebitda is not None:
        adjusted = inp.net_debt_ebitda / tolerance
        if adjusted > Decimal("4.5"):
            flags.append("Leverage is well above the sector-comfortable range.")
            critical = True
        elif adjusted > Decimal("3"):
            flags.append("Leverage is on the high side for this sector.")
    if inp.interest_coverage is not None and inp.interest_coverage < Decimal("1.5"):
        flags.append("Operating profit barely covers interest.")
        critical = True
    if (
        inp.dividend_yield is not None
        and inp.dividend_yield_5y_average is not None
        and inp.dividend_yield_5y_average > 0
        and inp.dividend_yield / inp.dividend_yield_5y_average > Decimal("1.8")
    ):
        flags.append(
            "Yield is unusually high versus its own five-year history; "
            "treat yield as a risk signal."
        )
    if inp.payout_ratio_earnings is not None and inp.payout_ratio_earnings > 1:
        flags.append("Dividends exceed accounting earnings.")
    if inp.is_etf:
        flags.append("Fund/ETF: company payout metrics may not apply.")
    if lumpy:
        flags.append("Variable or special dividends make income less predictable.")
    missing = [c.label for c in components if c.score is None]
    if missing:
        flags.append("Missing data: " + ", ".join(missing) + ".")

    if available_weight == 0 or confidence < Decimal("0.45") or raw_score is None:
        status = HealthStatus.INSUFFICIENT_DATA
        score: int | None = None
        flags.append("Not enough reliable data for a health score.")
    else:
        score = int(raw_score.quantize(Decimal("1")))
        if critical or score < 45:
            status = HealthStatus.RED_FLAG
        elif score < 70:
            status = HealthStatus.WATCH
        else:
            status = HealthStatus.HEALTHY
    if inp.data_age_days is not None and inp.data_age_days > 120:
        flags.append("Fundamentals are more than four months old.")

    if lumpy:
        policy_note = (
            "Variable/special payer: scored on cash coverage, balance-sheet resilience and "
            "income variability rather than consecutive-increase streaks."
        )
    elif inp.dividend_policy == DividendPolicy.REGULAR:
        policy_note = "Regular dividend policy; standard payout and consistency thresholds apply."
    else:
        policy_note = (
            "Dividend policy is not confirmed; standard thresholds apply and confidence is "
            "affected by missing policy data."
        )

    return HealthAssessment(
        instrument_id=inp.instrument_id,
        ticker=inp.ticker,
        as_of=inp.as_of,
        score=score,
        status=status,
        confidence=confidence.quantize(Decimal("0.001")),
        components=components,
        flags=tuple(dict.fromkeys(flags)),
        policy_note=policy_note,
    )


def health_is_fundable(status: HealthStatus | str) -> bool:
    """Hard rule used by the planner: red flags and unknowable quality are never funded."""
    return status in (HealthStatus.HEALTHY, HealthStatus.WATCH)


def health_status_from_string(value: str) -> HealthStatus:
    try:
        return HealthStatus(str(value).strip().upper())
    except ValueError:
        return HealthStatus.INSUFFICIENT_DATA


def compare_health(current: str, required: str) -> bool:
    order = {
        HealthStatus.RED_FLAG: 0,
        HealthStatus.INSUFFICIENT_DATA: 0,
        HealthStatus.WATCH: 1,
        HealthStatus.HEALTHY: 2,
    }
    return order[health_status_from_string(current)] >= order[health_status_from_string(required)]
