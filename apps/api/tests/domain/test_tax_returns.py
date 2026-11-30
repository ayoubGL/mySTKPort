"""Tax estimates, XIRR and time-weighted-return tests."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from app.domain.enums import AccountType
from app.domain.returns import CashFlow, ReturnPeriod, simple_return, time_weighted_return, xirr
from app.domain.tax import TaxParameters, estimate_tax, tax_on_withdrawal

PARAMS = TaxParameters(
    general_rate=Decimal("0.22"),
    adjustment_factor=Decimal("1.72"),
    shielding_rate=Decimal("0.034"),
    withholding_rate_default=Decimal("0.15"),
    year=2026,
    provisional=True,
)


def test_effective_rate_matches_2026_sourced_parameters() -> None:
    assert PARAMS.effective_rate == Decimal("0.3784")


def test_ask_defers_annual_dividend_tax_and_taxes_withdrawal_gain() -> None:
    estimate = estimate_tax(
        account_type=AccountType.ASK,
        params=PARAMS,
        gross_dividends_nok=Decimal("10000"),
        shielding_base_nok=Decimal("100000"),
        portfolio_value_nok=Decimal("120000"),
        net_contributions_nok=Decimal("80000"),
        foreign_withholding_nok=Decimal("1500"),
    )
    assert estimate.norwegian_dividend_tax_nok == Decimal("0.00")
    assert estimate.after_tax_dividends_nok == Decimal("10000.00")
    assert estimate.deferred_tax_nok > 0
    assert estimate.tax_if_sold_today_nok == Decimal("0.00")
    withdrawal_tax = tax_on_withdrawal(
        account_type=AccountType.ASK,
        params=PARAMS,
        withdrawal_nok=Decimal("10000"),
        portfolio_value_nok=Decimal("120000"),
        net_contributions_nok=Decimal("80000"),
    )
    assert withdrawal_tax > 0


def test_regular_account_taxes_dividends_annually() -> None:
    estimate = estimate_tax(
        account_type=AccountType.REGULAR,
        params=PARAMS,
        gross_dividends_nok=Decimal("10000"),
        shielding_base_nok=Decimal("100000"),
        portfolio_value_nok=Decimal("120000"),
        net_contributions_nok=Decimal("80000"),
        foreign_withholding_nok=Decimal("1500"),
    )
    assert estimate.estimated_shielding_nok == Decimal("3400.00")
    assert estimate.norwegian_dividend_tax_nok == Decimal("2497.44")
    assert estimate.after_tax_dividends_nok == Decimal("7502.56")
    assert estimate.tax_if_sold_today_nok > 0
    assert estimate.provisional is True


def test_tax_never_returns_negative_values() -> None:
    estimate = estimate_tax(
        account_type=AccountType.REGULAR,
        params=PARAMS,
        gross_dividends_nok=Decimal("-100"),
        shielding_base_nok=Decimal("-1"),
        portfolio_value_nok=Decimal("-1"),
        net_contributions_nok=Decimal("1000"),
        foreign_withholding_nok=Decimal("-5"),
    )
    assert estimate.gross_dividends_nok >= 0
    assert estimate.after_tax_dividends_nok >= 0
    assert (
        tax_on_withdrawal(
            account_type=AccountType.REGULAR,
            params=PARAMS,
            withdrawal_nok=Decimal("-5"),
            portfolio_value_nok=Decimal("1000"),
            net_contributions_nok=Decimal("500"),
        )
        == 0
    )


def test_xirr_simple_one_year() -> None:
    start = date(2025, 1, 1)
    result = xirr(
        [
            CashFlow(start, Decimal("-1000")),
            CashFlow(start + timedelta(days=365), Decimal("1100")),
        ]
    )
    assert result is not None
    assert Decimal("0.0999") < result < Decimal("0.1001")


def test_xirr_requires_two_signs_and_time() -> None:
    start = date(2025, 1, 1)
    assert xirr([CashFlow(start, Decimal("-1000"))]) is None
    assert (
        xirr(
            [
                CashFlow(start, Decimal("-1000")),
                CashFlow(start, Decimal("1000")),
            ]
        )
        is None
    )


def test_time_weighted_return_chains_periods() -> None:
    result = time_weighted_return(
        [
            ReturnPeriod(Decimal("1000"), Decimal("1100")),
            ReturnPeriod(Decimal("1100"), Decimal("1045")),
        ]
    )
    assert result is not None
    assert result.quantize(Decimal("0.0001")) == Decimal("0.0450")


def test_time_weighted_return_skips_undefined_base() -> None:
    assert time_weighted_return([ReturnPeriod(Decimal("0"), Decimal("100"))]) is None
    result = time_weighted_return(
        [ReturnPeriod(Decimal("0"), Decimal("100")), ReturnPeriod(Decimal("100"), Decimal("110"))]
    )
    assert result == Decimal("0.1")


def test_simple_return() -> None:
    assert simple_return(Decimal("100"), Decimal("110")) == Decimal("0.1")
    assert simple_return(Decimal("0"), Decimal("110")) is None


@pytest.mark.parametrize("account_type", [AccountType.ASK, AccountType.REGULAR])
def test_tax_estimate_has_notes(account_type: AccountType) -> None:
    estimate = estimate_tax(
        account_type=account_type,
        params=PARAMS,
        gross_dividends_nok=Decimal("1000"),
        shielding_base_nok=Decimal("10000"),
        portfolio_value_nok=Decimal("12000"),
        net_contributions_nok=Decimal("9000"),
    )
    assert "tax" in estimate.annual_note.lower()
    assert (
        "withdraw" in estimate.withdrawal_note.lower() or "sold" in estimate.withdrawal_note.lower()
    )
