"""Tax-estimate endpoint assembly. Informational only."""

from __future__ import annotations

from decimal import Decimal

from sqlalchemy.orm import Session

from app.api.schemas import TaxEstimateOut, TaxParameterOut, TaxSummaryOut
from app.domain.enums import AccountType
from app.domain.money import money
from app.domain.tax import TaxParameters, estimate_tax, tax_on_withdrawal
from app.services.portfolio_service import load_portfolio_summary
from app.services.settings_service import get_user_settings


def build_tax_estimate(
    db: Session,
    *,
    account_type: str | None = None,
    withdrawal_nok: Decimal | None = None,
) -> TaxEstimateOut:
    settings = get_user_settings(db)
    summary = load_portfolio_summary(db)
    requested_type = AccountType(
        account_type or (summary.active_account.type if summary.active_account else "REGULAR")
    )
    year = settings.tax.active_year
    parameter = settings.tax.for_year(year)
    params = TaxParameters(
        general_rate=parameter.general_rate,
        adjustment_factor=parameter.adjustment_factor,
        shielding_rate=parameter.shielding_rate,
        withholding_rate_default=parameter.withholding_rate_default,
        year=parameter.year,
        provisional=parameter.provisional,
        source_label=parameter.source_label,
        source_url=parameter.source_url,
    )
    withholding = summary.tax.foreign_withholding_nok if summary.tax else Decimal("0")
    estimate = estimate_tax(
        account_type=requested_type,
        params=params,
        gross_dividends_nok=summary.income_ttm_nok,
        shielding_base_nok=summary.cost_basis_nok,
        portfolio_value_nok=summary.total_value_nok,
        net_contributions_nok=summary.contributions_nok,
        foreign_withholding_nok=withholding,
    )
    withdrawal = money(withdrawal_nok or Decimal("0"))
    withdrawal_tax = tax_on_withdrawal(
        account_type=requested_type,
        params=params,
        withdrawal_nok=withdrawal,
        portfolio_value_nok=summary.total_value_nok,
        net_contributions_nok=summary.contributions_nok,
    )
    if requested_type == AccountType.ASK:
        notes = [
            "ASK delays dividend and gain taxation until withdrawal above net contributions.",
            "The shielding estimate uses current contributions and is not a tax return.",
        ]
    else:
        notes = [
            "Regular accounts are taxed annually on dividends after estimated shielding.",
            "Foreign withholding is treated as a creditable prepayment in this "
            "simplified estimate.",
        ]
    if parameter.provisional:
        notes.append(
            f"The shielding rate for {year} is provisional in this database. "
            "Skatteetaten publishes the final rate the following January."
        )
    notes.append("Informational estimate only. This is not tax or legal advice.")
    return TaxEstimateOut(
        year=year,
        requested_account_type=requested_type.value,
        estimate=TaxSummaryOut(**estimate.as_dict()),
        parameters=TaxParameterOut(
            year=parameter.year,
            effective_rate=parameter.general_rate * parameter.adjustment_factor,
            general_rate=parameter.general_rate,
            adjustment_factor=parameter.adjustment_factor,
            shielding_rate=parameter.shielding_rate,
            source_label=parameter.source_label,
            source_url=parameter.source_url,
            provisional=parameter.provisional,
            notes=parameter.notes,
        ),
        hypothetical_withdrawal_nok=withdrawal,
        tax_on_withdrawal_nok=withdrawal_tax,
        pre_tax_income_nok=summary.income_ttm_nok,
        after_tax_income_nok=estimate.after_tax_dividends_nok,
        pre_tax_value_nok=summary.total_value_nok,
        after_tax_value_nok=estimate.after_tax_value_if_withdrawn_nok,
        notes=notes,
    )
