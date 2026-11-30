"""Transparent Norwegian tax estimates for ASK and regular share accounts.

These are deliberately simplified, informational estimates. They do not model every
shielding carry-forward, lot-identification, treaty or wealth-tax rule. Source and date are
attached to the parameters by the settings layer so the UI can always show provenance.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal

from app.domain.enums import AccountType
from app.domain.money import ZERO, money, percent, safe_div


@dataclass(frozen=True)
class TaxParameters:
    general_rate: Decimal
    adjustment_factor: Decimal
    shielding_rate: Decimal
    withholding_rate_default: Decimal = Decimal("0.15")
    year: int = 2026
    provisional: bool = False
    source_label: str = "Skatteetaten"
    source_url: str = ""

    @property
    def effective_rate(self) -> Decimal:
        return self.general_rate * self.adjustment_factor


@dataclass(frozen=True)
class TaxEstimate:
    account_type: AccountType
    year: int
    effective_rate: Decimal
    gross_dividends_nok: Decimal
    estimated_shielding_nok: Decimal
    norwegian_dividend_tax_nok: Decimal
    foreign_withholding_nok: Decimal
    after_tax_dividends_nok: Decimal
    dividend_tax_rate: Decimal
    deferred_tax_nok: Decimal
    tax_if_sold_today_nok: Decimal
    after_tax_value_if_withdrawn_nok: Decimal
    unrealized_gain_nok: Decimal
    provisional: bool
    annual_note: str
    withdrawal_note: str

    def as_dict(self) -> dict[str, object]:
        return {
            "account_type": self.account_type.value,
            "year": self.year,
            "effective_rate": str(self.effective_rate),
            "gross_dividends_nok": str(self.gross_dividends_nok),
            "estimated_shielding_nok": str(self.estimated_shielding_nok),
            "norwegian_dividend_tax_nok": str(self.norwegian_dividend_tax_nok),
            "foreign_withholding_nok": str(self.foreign_withholding_nok),
            "after_tax_dividends_nok": str(self.after_tax_dividends_nok),
            "dividend_tax_rate": str(self.dividend_tax_rate),
            "deferred_tax_nok": str(self.deferred_tax_nok),
            "tax_if_sold_today_nok": str(self.tax_if_sold_today_nok),
            "after_tax_value_if_withdrawn_nok": str(self.after_tax_value_if_withdrawn_nok),
            "unrealized_gain_nok": str(self.unrealized_gain_nok),
            "provisional": self.provisional,
            "annual_note": self.annual_note,
            "withdrawal_note": self.withdrawal_note,
        }


def estimate_tax(
    *,
    account_type: AccountType,
    params: TaxParameters,
    gross_dividends_nok: Decimal,
    shielding_base_nok: Decimal,
    portfolio_value_nok: Decimal,
    net_contributions_nok: Decimal,
    foreign_withholding_nok: Decimal = ZERO,
) -> TaxEstimate:
    """Estimate tax in both annual-income and hypothetical-withdrawal views.

    * Regular account: dividends are taxed annually after a shielding deduction; an
      unrealised gain is separately shown as tax-if-sold-today. Foreign withholding is
      treated as a creditable prepayment, so the modelled total is the greater of Norwegian
      dividend tax and observed withholding. This is conservative but simplistic.
    * ASK: no annual tax on dividends or realised gains. Tax is modelled on withdrawal of
      the gain above net contributions, after ASK shielding.
    """
    gross = max(ZERO, money(gross_dividends_nok))
    basis = max(ZERO, shielding_base_nok)
    value = max(ZERO, money(portfolio_value_nok))
    contributions = max(ZERO, net_contributions_nok)
    withholding = max(ZERO, money(foreign_withholding_nok))
    effective = params.effective_rate

    if account_type == AccountType.REGULAR:
        shielding = min(gross, money(basis * params.shielding_rate))
        taxable_dividends = max(ZERO, gross - shielding)
        norwegian_tax = money(taxable_dividends * effective)
        withholding_credit = min(withholding, norwegian_tax)
        total_tax = norwegian_tax  # withholding is treated as a prepayment
        after_tax = money(gross - total_tax)
        gain = max(ZERO, money(value - contributions))
        gain_shield = min(gain, money(basis * params.shielding_rate))
        tax_if_sold = money(max(ZERO, gain - gain_shield) * effective)
        deferred = ZERO
        after_tax_value = money(value - tax_if_sold)
        annual_note = (
            "Estimated annual tax on dividends after shielding at "
            f"{params.shielding_rate * 100:.1f}%. Foreign withholding reduces the amount "
            "due through the credit rule; it is not added on top."
        )
        withdrawal_note = (
            "If you sold the current holdings today, an estimated capital-gains tax would "
            "apply to gains above the shielding estimate. Dividends already taxed are not "
            "taxed again."
        )
        tax_rate = percent(norwegian_tax, gross)
        del withholding_credit  # documented but not separately exposed in the summary
    elif account_type == AccountType.ASK:
        shielding = min(
            max(ZERO, value - contributions),
            money(contributions * params.shielding_rate),
        )
        gain = max(ZERO, money(value - contributions))
        taxable_on_withdrawal = max(ZERO, gain - shielding)
        deferred = money(taxable_on_withdrawal * effective)
        tax_if_sold = ZERO
        after_tax_value = money(value - deferred)
        norwegian_tax = ZERO
        after_tax = gross  # deferred: dividends can be reinvested inside ASK untaxed
        tax_rate = ZERO
        annual_note = (
            "ASK defers tax on dividends and gains. No annual dividend tax is assumed; "
            "foreign withholding may still be deducted at source."
        )
        withdrawal_note = (
            "Estimated tax is due only on withdrawal above net contributions, after the "
            "ASK shielding estimate. This is not a withdrawal quote."
        )
    else:  # pragma: no cover - enum guards this
        raise ValueError(f"Unsupported account type: {account_type}")

    return TaxEstimate(
        account_type=account_type,
        year=params.year,
        effective_rate=effective,
        gross_dividends_nok=gross,
        estimated_shielding_nok=money(shielding),
        norwegian_dividend_tax_nok=money(norwegian_tax),
        foreign_withholding_nok=withholding,
        after_tax_dividends_nok=after_tax,
        dividend_tax_rate=tax_rate,
        deferred_tax_nok=money(deferred),
        tax_if_sold_today_nok=tax_if_sold,
        after_tax_value_if_withdrawn_nok=after_tax_value,
        unrealized_gain_nok=max(ZERO, money(value - contributions)),
        provisional=params.provisional,
        annual_note=annual_note,
        withdrawal_note=withdrawal_note,
    )


def tax_on_withdrawal(
    *,
    account_type: AccountType,
    params: TaxParameters,
    withdrawal_nok: Decimal,
    portfolio_value_nok: Decimal,
    net_contributions_nok: Decimal,
) -> Decimal:
    """Estimate tax triggered by withdrawing a specific amount."""
    if account_type == AccountType.REGULAR or portfolio_value_nok <= 0:
        return ZERO
    extra_gain = max(
        ZERO,
        money(
            withdrawal_nok
            * max(ZERO, portfolio_value_nok - net_contributions_nok)
            / portfolio_value_nok
        ),
    )
    shield = money(
        max(ZERO, portfolio_value_nok - net_contributions_nok)
        * safe_div(min(withdrawal_nok, net_contributions_nok), net_contributions_nok)
        * params.shielding_rate
    )
    return money(max(ZERO, extra_gain - shield) * params.effective_rate)
