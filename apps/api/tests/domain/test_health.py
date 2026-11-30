"""Sector-aware dividend-health scoring tests."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from app.domain.enums import DividendPolicy, HealthStatus
from app.domain.health import (
    HealthInput,
    assess_dividend_health,
    compare_health,
    health_is_fundable,
    health_status_from_string,
)

TODAY = date(2026, 11, 26)


def strong_input() -> HealthInput:
    return HealthInput(
        instrument_id=1,
        ticker="STRONG",
        as_of=TODAY,
        dividend_policy=DividendPolicy.REGULAR,
        sector="Consumer Staples",
        payout_ratio_earnings=Decimal("0.55"),
        payout_ratio_fcf=Decimal("0.45"),
        dividend_growth_years=12,
        years_since_last_cut=Decimal("15"),
        cuts_last_10_years=0,
        net_debt_ebitda=Decimal("1.1"),
        interest_coverage=Decimal("5.5"),
        earnings_volatility=Decimal("0.12"),
        cash_flow_volatility=Decimal("0.10"),
        pe_ratio=Decimal("30"),
        sector_pe_median=Decimal("20"),
        dividend_yield=Decimal("0.035"),
        dividend_yield_5y_average=Decimal("0.032"),
        data_age_days=1,
    )


def test_strong_regular_payer_scores_healthy() -> None:
    result = assess_dividend_health(strong_input())
    assert result.status == HealthStatus.HEALTHY
    assert result.score is not None and result.score >= 80
    assert result.confidence >= Decimal("0.9")
    assert all(component.state != "missing" for component in result.components)


def test_weak_payer_is_red_flagged_with_explanations() -> None:
    weak = HealthInput(
        instrument_id=2,
        ticker="WEAK",
        as_of=TODAY,
        sector="Energy",
        payout_ratio_earnings=Decimal("1.4"),
        payout_ratio_fcf=Decimal("1.5"),
        dividend_growth_years=0,
        years_since_last_cut=Decimal("0.2"),
        cuts_last_10_years=4,
        net_debt_ebitda=Decimal("4.5"),
        interest_coverage=Decimal("1.2"),
        earnings_volatility=Decimal("0.5"),
        cash_flow_volatility=Decimal("0.5"),
        pe_ratio=Decimal("40"),
        sector_pe_median=Decimal("15"),
        dividend_yield=Decimal("0.12"),
        dividend_yield_5y_average=Decimal("0.05"),
        data_age_days=1,
    )
    result = assess_dividend_health(weak)
    assert result.status in {HealthStatus.RED_FLAG, HealthStatus.WATCH}
    assert result.score is not None and result.score < 45
    assert any("cut" in flag.lower() for flag in result.flags)
    fcf = next(component for component in result.components if component.key == "fcf_payout")
    assert fcf.state == "warn"
    assert "coverage" in fcf.threshold.lower() or "coverage" in fcf.explanation.lower()


def test_missing_data_is_insufficient_and_not_fabricated() -> None:
    result = assess_dividend_health(HealthInput(instrument_id=3, ticker="MISSING", as_of=TODAY))
    assert result.status == HealthStatus.INSUFFICIENT_DATA
    assert result.score is None
    assert result.confidence == 0
    assert len(result.components) == 9
    assert any("not enough" in flag.lower() for flag in result.flags)


def test_variable_payer_has_policy_specific_explanation() -> None:
    inp = HealthInput(
        instrument_id=4,
        ticker="VAR",
        as_of=TODAY,
        dividend_policy=DividendPolicy.VARIABLE,
        sector="Energy",
        payout_ratio_earnings=Decimal("0.5"),
        payout_ratio_fcf=Decimal("0.35"),
        dividend_growth_years=4,
        years_since_last_cut=Decimal("2"),
        cuts_last_10_years=1,
        net_debt_ebitda=Decimal("0.5"),
        interest_coverage=Decimal("4"),
        earnings_volatility=Decimal("0.2"),
        cash_flow_volatility=Decimal("0.15"),
        pe_ratio=Decimal("12"),
        sector_pe_median=Decimal("14"),
        dividend_yield=Decimal("0.06"),
        dividend_yield_5y_average=Decimal("0.05"),
        data_age_days=1,
    )
    result = assess_dividend_health(inp)
    assert "Variable/special payer" in result.policy_note
    assert any("Variable or special" in flag for flag in result.flags)


def test_stale_data_reduces_confidence_and_flags() -> None:
    fresh = assess_dividend_health(strong_input())
    stale = assess_dividend_health(
        HealthInput(
            **{
                **strong_input().__dict__,
                "data_age_days": 120,
            }
        )
    )
    assert stale.confidence < fresh.confidence
    assert stale.confidence < Decimal("0.9")


def test_assessment_is_deterministic() -> None:
    first = assess_dividend_health(strong_input()).as_dict()
    second = assess_dividend_health(strong_input()).as_dict()
    assert first == second


def test_health_helpers() -> None:
    assert health_is_fundable(HealthStatus.HEALTHY)
    assert health_is_fundable("WATCH")
    assert not health_is_fundable(HealthStatus.RED_FLAG)
    assert not health_is_fundable(HealthStatus.INSUFFICIENT_DATA)
    assert compare_health("HEALTHY", "WATCH")
    assert not compare_health("WATCH", "HEALTHY")
    assert health_status_from_string("healthy") == HealthStatus.HEALTHY
    assert health_status_from_string("unknown") == HealthStatus.INSUFFICIENT_DATA
