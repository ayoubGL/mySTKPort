"""Typed HTTP contracts.

Monetary and rate decimals are serialized as JSON strings to preserve exactness and to make
the generated TypeScript types unambiguous.
"""

from __future__ import annotations

from datetime import date, datetime
from datetime import date as ApiDate
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, WithJsonSchema

ApiDecimal = Annotated[
    Decimal,
    PlainSerializer(lambda value: format(value, "f"), return_type=str),
    WithJsonSchema({"type": "string"}),
]

JsonValue = dict[str, Any]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class MetaOut(BaseModel):
    app_name: str
    version: str
    demo_mode: bool
    onboarding_completed: bool
    llm_configured: bool
    llm_model: str
    demo_assistant_available: bool
    api_time: datetime
    base_currency: str
    locale: str
    database_fts: bool


class HealthOut(BaseModel):
    status: str
    database: str
    fts: bool
    version: str
    time: datetime


class AccountOut(ORMModel):
    id: int
    name: str
    type: str
    base_currency: str
    is_demo: bool
    archived: bool
    created_at: datetime


class AccountCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    type: Literal["ASK", "REGULAR"]
    base_currency: str = Field(default="NOK", pattern=r"^[A-Z]{3}$")


class AccountUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    archived: bool | None = None


class ProviderStatusOut(BaseModel):
    provider: str
    last_attempt: datetime | None
    last_success: datetime | None
    last_error: str | None
    calls: int


class DataQualityOut(BaseModel):
    complete: bool
    stale: bool
    price_age_days: int | None
    prices_as_of: date | None
    warnings: list[str]
    providers: list[ProviderStatusOut]
    demo_data: bool


class HoldingOut(BaseModel):
    instrument_id: int
    ticker: str
    name: str
    sector: str | None
    country: str | None
    currency: str
    is_etf: bool
    quantity: ApiDecimal
    price: ApiDecimal
    price_currency: str
    price_date: date | None
    average_cost_nok: ApiDecimal
    cost_basis_nok: ApiDecimal
    market_value_nok: ApiDecimal
    weight: ApiDecimal
    unrealized_pl_nok: ApiDecimal
    unrealized_pct: ApiDecimal
    realized_pl_nok: ApiDecimal
    income_ttm_nok: ApiDecimal
    projected_income_nok: ApiDecimal
    current_yield: ApiDecimal
    yield_on_cost: ApiDecimal
    day_change_nok: ApiDecimal
    health_score: int | None
    health_status: str
    health_confidence: ApiDecimal | None
    data_warnings: list[str]


class BenchmarkComparisonOut(BaseModel):
    ticker: str
    name: str
    portfolio_twr: ApiDecimal | None
    benchmark_return: ApiDecimal | None
    excess_return: ApiDecimal | None
    period_start: date | None
    period_end: date
    data_as_of: date | None
    note: str


class TaxSummaryOut(BaseModel):
    account_type: str
    year: int
    effective_rate: ApiDecimal
    gross_dividends_nok: ApiDecimal
    estimated_shielding_nok: ApiDecimal
    norwegian_dividend_tax_nok: ApiDecimal
    foreign_withholding_nok: ApiDecimal
    after_tax_dividends_nok: ApiDecimal
    dividend_tax_rate: ApiDecimal
    deferred_tax_nok: ApiDecimal
    tax_if_sold_today_nok: ApiDecimal
    after_tax_value_if_withdrawn_nok: ApiDecimal
    unrealized_gain_nok: ApiDecimal
    provisional: bool
    annual_note: str
    withdrawal_note: str


class TimelinePointOut(BaseModel):
    date: date
    total_value_nok: ApiDecimal
    invested_nok: ApiDecimal
    cash_nok: ApiDecimal
    contributions_nok: ApiDecimal
    cost_basis_nok: ApiDecimal


class IncomeMonthOut(BaseModel):
    month: str
    amount_nok: ApiDecimal


class AllocationSliceOut(BaseModel):
    label: str
    value_nok: ApiDecimal
    weight: ApiDecimal


class HealthCountsOut(BaseModel):
    healthy: int = 0
    watch: int = 0
    red_flag: int = 0
    insufficient_data: int = 0


class AlertOut(BaseModel):
    id: str
    severity: Literal["critical", "warning", "info"]
    category: str
    title: str
    message: str
    action_label: str | None = None
    action_href: str | None = None


class PortfolioSummaryOut(BaseModel):
    as_of: datetime
    currency: str
    demo_mode: bool
    total_value_nok: ApiDecimal
    holdings_value_nok: ApiDecimal
    cash_nok: ApiDecimal
    cost_basis_nok: ApiDecimal
    unrealized_pl_nok: ApiDecimal
    unrealized_pct: ApiDecimal
    realized_pl_nok: ApiDecimal
    income_ttm_nok: ApiDecimal
    projected_income_nok: ApiDecimal
    current_yield: ApiDecimal
    yield_on_cost: ApiDecimal
    day_change_nok: ApiDecimal
    day_change_pct: ApiDecimal
    month_change_nok: ApiDecimal | None
    month_return_pct: ApiDecimal | None
    total_return_nok: ApiDecimal
    total_return_pct: ApiDecimal
    since_inception_xirr: ApiDecimal | None
    time_weighted_return: ApiDecimal | None
    contributions_nok: ApiDecimal
    withdrawals_nok: ApiDecimal
    holdings_count: int
    largest_ticker: str | None
    largest_weight: ApiDecimal
    hhi: ApiDecimal
    foreign_currency_weight: ApiDecimal
    cash_weight: ApiDecimal
    health_counts: HealthCountsOut
    weighted_health_score: ApiDecimal | None
    holdings: list[HoldingOut]
    weights: dict[str, ApiDecimal]
    sector_weights: dict[str, ApiDecimal]
    country_weights: dict[str, ApiDecimal]
    currency_weights: dict[str, ApiDecimal]
    timeline: list[TimelinePointOut]
    income_by_month: list[IncomeMonthOut]
    data_quality: DataQualityOut
    benchmark: BenchmarkComparisonOut | None
    tax: TaxSummaryOut | None
    alerts: list[AlertOut]
    concentration_warnings: list[str]
    accounts: list[AccountOut]
    active_account: AccountOut | None


class MoneyFlowCreate(BaseModel):
    type: Literal["DEPOSIT", "WITHDRAWAL"]
    amount_nok: ApiDecimal
    trade_date: date
    notes: str | None = None


class ManualTransactionCreate(BaseModel):
    account_id: int
    instrument_ticker: str | None = None
    instrument_name: str | None = None
    instrument_currency: str | None = None
    instrument_sector: str | None = None
    instrument_country: str | None = None
    type: Literal["BUY", "SELL", "DIVIDEND", "DEPOSIT", "WITHDRAWAL", "FEE", "FX", "SPLIT"]
    trade_date: date
    quantity: ApiDecimal | None = None
    price: ApiDecimal | None = None
    currency: str = "NOK"
    fee: ApiDecimal = Decimal("0")
    fx_rate: ApiDecimal | None = None
    total: ApiDecimal | None = None
    tax_withheld: ApiDecimal = Decimal("0")
    notes: str | None = None


class ManualTransactionOut(BaseModel):
    id: int
    fingerprint: str
    type: str
    trade_date: date
    account_id: int
    instrument_id: int | None
    ticker: str | None
    quantity: ApiDecimal | None
    price: ApiDecimal | None
    currency: str
    total: ApiDecimal | None


class PositionRebuildOut(BaseModel):
    positions: int
    accounts: int
    warnings: list[str]
    snapshot_id: int | None


class ApiErrorOut(BaseModel):
    detail: str
    code: str = "error"
    request_id: str | None = None


class PlanAllocationOut(BaseModel):
    instrument_id: int
    ticker: str
    name: str
    kind: str
    shares: int
    price_nok: ApiDecimal
    gross_nok: ApiDecimal
    fee_nok: ApiDecimal
    total_nok: ApiDecimal
    current_weight: ApiDecimal
    target_weight: ApiDecimal
    sector: str | None
    country: str | None
    currency: str
    health_status: str


class PlanRuleOut(BaseModel):
    code: str
    kind: str
    message: str


class PlanActionOut(BaseModel):
    action: str
    title: str
    summary: str
    allocations: list[PlanAllocationOut]
    gross_nok: ApiDecimal
    fees_nok: ApiDecimal
    leftover_nok: ApiDecimal
    fee_drag: ApiDecimal
    score: ApiDecimal
    objective_before: ApiDecimal
    objective_after: ApiDecimal
    score_breakdown: dict[str, str]
    before: dict[str, Any]
    after: dict[str, Any]
    rules_fired: list[PlanRuleOut]
    what_would_change: list[str]
    primary_ticker: str | None


class PlanExcludedOut(BaseModel):
    ticker: str
    name: str
    reasons: list[str]


class MonthlyPlanOut(BaseModel):
    as_of: date
    budget_nok: ApiDecimal
    cash_nok: ApiDecimal
    deployable_nok: ApiDecimal
    recommended: PlanActionOut
    alternatives: list[PlanActionOut]
    target_weights: dict[str, ApiDecimal]
    target_cash_weight: ApiDecimal
    excluded: list[PlanExcludedOut]
    fee_schedule_configured: bool
    notes: list[str]
    candidate_count: int
    objective_weights: dict[str, str]


class PlanRequest(BaseModel):
    budget_nok: ApiDecimal | None = None
    cash_nok: ApiDecimal = Field(default=Decimal("0"), ge=0)
    account_id: int | None = Field(default=None, ge=1)


class SuggestionOut(MonthlyPlanOut):
    id: int
    created_at: datetime
    account_id: int | None
    followed: Literal["YES", "NO", "PARTIAL", "UNKNOWN"]
    followed_notes: str | None
    followed_at: datetime | None


class SuggestionListOut(BaseModel):
    items: list[SuggestionOut]
    total: int


class FollowedUpdate(BaseModel):
    status: Literal["YES", "NO", "PARTIAL"]
    notes: str | None = Field(default=None, max_length=2000)


class SuggestionHistoryItemOut(BaseModel):
    id: int
    created_at: datetime
    action: str
    title: str
    primary_ticker: str | None
    budget_nok: ApiDecimal
    followed: str
    followed_notes: str | None
    followed_at: datetime | None
    score: ApiDecimal


class InstrumentMatchOut(BaseModel):
    id: int
    ticker: str
    name: str
    currency: str
    isin: str | None


class ImportDetectionOut(BaseModel):
    format: str
    encoding: str
    delimiter: str | None
    header_row: int
    decimal_separator: str
    date_format: str
    date_format_label: str
    sheet: str | None
    confidence_notes: list[str]


class ImportColumnOut(BaseModel):
    key: str
    label: str
    index: int
    samples: list[str]
    suggested_field: str | None = None


class ImportRowOut(BaseModel):
    row_number: int
    status: Literal["new", "duplicate", "conflict", "needs_review"]
    trade_date: date | None
    type: str | None
    ticker: str | None
    isin: str | None
    name: str | None
    quantity: ApiDecimal | None
    price: ApiDecimal | None
    total: ApiDecimal | None
    currency: str
    fee: ApiDecimal
    fx_rate: ApiDecimal | None
    tax_withheld: ApiDecimal
    pay_date: date | None
    external_ref: str | None
    notes: str | None
    instrument: InstrumentMatchOut | None
    fingerprint: str | None
    issues: list[str]
    warnings: list[str]


class ImportPreviewSummaryOut(BaseModel):
    total: int
    new: int
    duplicates: int
    conflicts: int
    needs_review: int


class ImportPreviewOut(BaseModel):
    id: int
    filename: str
    sha256: str
    uploaded_at: datetime
    account_id: int | None
    detection: ImportDetectionOut
    columns: list[ImportColumnOut]
    mapping: dict[str, str]
    required_missing: list[str]
    rows: list[ImportRowOut]
    rows_truncated: bool
    total_rows: int
    summary: ImportPreviewSummaryOut
    can_commit: bool
    warnings: list[str]
    suggested_profile: str | None
    duplicate_of_batch_id: int | None


class ImportRemapRequest(BaseModel):
    mapping: dict[str, str | None]
    decimal_separator: Literal[".", ","] | None = None
    date_format: str | None = None
    save_profile_name: str | None = Field(default=None, max_length=120)


class ImportCommitRequest(BaseModel):
    account_id: int | None = None
    skip_invalid: bool = False


class ImportCommitOut(BaseModel):
    batch_id: int
    imported: int
    duplicates_skipped: int
    invalid_skipped: int
    warnings: list[str]
    snapshot_id: int | None
    message: str


class ImportBatchOut(BaseModel):
    id: int
    filename: str
    sha256: str
    format_detected: str
    row_count: int
    imported_count: int
    skipped_count: int
    failed_count: int
    status: str
    imported_at: datetime | None
    created_at: datetime
    account_id: int | None


class ImportUndoOut(BaseModel):
    batch_id: int
    removed_transactions: int
    removed_dividends: int
    snapshot_id: int | None
    message: str


class NewInstrumentInput(BaseModel):
    ticker: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=200)
    currency: str = Field(default="NOK", pattern=r"^[A-Z]{3}$")
    exchange: str = Field(default="", max_length=32)
    isin: str | None = Field(default=None, max_length=12)
    sector: str | None = Field(default=None, max_length=80)
    country: str | None = Field(default=None, max_length=80)
    dividend_policy_flag: Literal["REGULAR", "VARIABLE", "SPECIAL", "MIXED", "UNKNOWN"] = "UNKNOWN"
    is_etf: bool = False


class ResolveImportRowRequest(BaseModel):
    row_number: int = Field(ge=1)
    instrument_id: int | None = Field(default=None, ge=1)
    new_instrument: NewInstrumentInput | None = None


class ImportProfileCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    mapping: dict[str, str | None]
    decimal_separator: Literal[".", ","] | None = None
    date_format: str | None = None
    format: str = "CSV"


class ImportProfileOut(BaseModel):
    id: int
    name: str
    format: str
    config: dict[str, Any]
    updated_at: datetime


class TransactionOut(BaseModel):
    id: int
    account_id: int
    account_name: str
    instrument_id: int | None
    ticker: str | None
    instrument_name: str | None
    type: str
    trade_date: date
    quantity: ApiDecimal | None
    price: ApiDecimal | None
    currency: str
    fee: ApiDecimal
    fx_rate: ApiDecimal | None
    total: ApiDecimal | None
    tax_withheld: ApiDecimal
    source: str
    notes: str | None
    import_batch_id: int | None
    created_at: datetime


class TransactionListOut(BaseModel):
    items: list[TransactionOut]
    total: int


class TransactionUpdate(BaseModel):
    trade_date: date | None = None
    quantity: ApiDecimal | None = None
    price: ApiDecimal | None = None
    total: ApiDecimal | None = None
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    fee: ApiDecimal | None = Field(default=None, ge=0)
    fx_rate: ApiDecimal | None = Field(default=None, gt=0)
    tax_withheld: ApiDecimal | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=4000)


class PricePointOut(BaseModel):
    date: date
    close: ApiDecimal
    adj_close: ApiDecimal | None
    currency: str


class HealthComponentOut(BaseModel):
    key: str
    label: str
    value: str | None
    unit: str
    display_value: str
    threshold: str
    score: int | None
    weight: int
    contribution: str | None
    state: str
    explanation: str


class HealthDetailOut(BaseModel):
    as_of: datetime
    score: int | None
    status: str
    confidence: ApiDecimal
    components: list[HealthComponentOut]
    flags: list[str]
    policy_note: str


class HealthHistoryPointOut(BaseModel):
    as_of: datetime
    score: int | None
    status: str


class FundamentalsOut(BaseModel):
    as_of: datetime
    provider: str
    payload: dict[str, Any]


class DividendEntryOut(BaseModel):
    id: int
    instrument_id: int
    ticker: str
    name: str
    ex_date: date
    pay_date: date | None
    amount_per_share: ApiDecimal
    currency: str
    cash_nok: ApiDecimal
    status: str
    type: str
    provider: str
    estimated_cash: bool


class HoldingDetailOut(BaseModel):
    as_of: datetime
    holding: HoldingOut
    price_history: list[PricePointOut]
    dividends: list[DividendEntryOut]
    health: HealthDetailOut | None
    health_history: list[HealthHistoryPointOut]
    fundamentals: FundamentalsOut | None
    transactions: list[TransactionOut]
    range_label: str
    tax: TaxSummaryOut | None


class IncomeYearOut(BaseModel):
    year: int
    amount_nok: ApiDecimal
    complete: bool


class DividendsPageOut(BaseModel):
    as_of: datetime
    demo_mode: bool
    income_ttm_nok: ApiDecimal
    projected_income_nok: ApiDecimal
    current_yield: ApiDecimal
    yield_on_cost: ApiDecimal
    monthly_average_nok: ApiDecimal
    next_12m_estimate_nok: ApiDecimal
    income_by_month: list[IncomeMonthOut]
    income_by_year: list[IncomeYearOut]
    upcoming: list[DividendEntryOut]
    recent: list[DividendEntryOut]
    tax: TaxSummaryOut | None
    notes: list[str]


class DataRefreshOut(BaseModel):
    status: str
    provider: str
    started_at: str
    finished_at: str | None
    instruments: int
    prices: int
    dividends: int
    fundamentals: int
    health_scores: int
    fx_updated: int
    warnings: list[str]


class WatchlistCreate(BaseModel):
    ticker: str = Field(min_length=1, max_length=32)
    name: str | None = Field(default=None, max_length=200)
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")
    sector: str | None = Field(default=None, max_length=80)
    country: str | None = Field(default=None, max_length=80)
    exchange: str | None = Field(default=None, max_length=32)
    is_etf: bool = False
    dividend_policy_flag: Literal["REGULAR", "VARIABLE", "SPECIAL", "MIXED", "UNKNOWN"] = "UNKNOWN"
    note: str | None = Field(default=None, max_length=2000)
    target_sector: str | None = Field(default=None, max_length=80)


class CandidateOut(BaseModel):
    watchlist_id: int
    instrument_id: int
    ticker: str
    name: str
    sector: str | None
    country: str | None
    currency: str
    price: ApiDecimal
    price_date: date | None
    is_etf: bool
    held: bool
    current_weight: ApiDecimal
    current_yield: ApiDecimal
    one_year_return: ApiDecimal | None
    health_score: int | None
    health_status: str
    health_confidence: ApiDecimal | None
    health_flags: list[str]
    sector_weight: ApiDecimal
    sector_gap: str
    income_per_1000_nok: ApiDecimal
    note: str | None
    target_sector: str | None


class CandidateListOut(BaseModel):
    items: list[CandidateOut]
    total: int
    sectors_held: list[str]
    missing_sectors: list[str]
    notes: list[str]


class WhatIfAddition(BaseModel):
    ticker: str = Field(min_length=1, max_length=32)
    amount_nok: ApiDecimal = Field(gt=0)


class WhatIfRemoval(BaseModel):
    ticker: str = Field(min_length=1, max_length=32)
    amount_nok: ApiDecimal = Field(gt=0)


class WhatIfRequest(BaseModel):
    additions: list[WhatIfAddition] = Field(default_factory=list, max_length=10)
    removals: list[WhatIfRemoval] = Field(default_factory=list, max_length=10)
    note: str = ""


class WhatIfMetricsOut(BaseModel):
    total_value_nok: ApiDecimal
    invested_nok: ApiDecimal
    cash_nok: ApiDecimal
    income_nok: ApiDecimal
    current_yield: ApiDecimal
    largest_ticker: str | None
    largest_weight: ApiDecimal
    hhi: ApiDecimal
    sector_weights: dict[str, ApiDecimal]
    weights: dict[str, ApiDecimal]
    health_score: ApiDecimal | None


class WhatIfResultOut(BaseModel):
    before: WhatIfMetricsOut
    after: WhatIfMetricsOut
    deltas: dict[str, str]
    allocations: list[dict[str, Any]]
    notes: list[str]
    persisted: bool = False


class TaxParameterOut(BaseModel):
    year: int
    effective_rate: ApiDecimal
    general_rate: ApiDecimal
    adjustment_factor: ApiDecimal
    shielding_rate: ApiDecimal
    source_label: str
    source_url: str
    provisional: bool
    notes: str


class TaxEstimateOut(BaseModel):
    year: int
    requested_account_type: str
    estimate: TaxSummaryOut
    parameters: TaxParameterOut
    hypothetical_withdrawal_nok: ApiDecimal
    tax_on_withdrawal_nok: ApiDecimal
    pre_tax_income_nok: ApiDecimal
    after_tax_income_nok: ApiDecimal
    pre_tax_value_nok: ApiDecimal
    after_tax_value_nok: ApiDecimal
    notes: list[str]


class GoalOut(BaseModel):
    id: int
    name: str
    target_monthly_income: ApiDecimal
    target_year: int
    monthly_contribution: ApiDecimal | None
    active: bool
    created_at: datetime


class GoalCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    target_monthly_income: ApiDecimal = Field(gt=0)
    target_year: int = Field(ge=2026, le=2100)
    monthly_contribution: ApiDecimal | None = Field(default=None, ge=0)
    active: bool = True


class GoalUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    target_monthly_income: ApiDecimal | None = Field(default=None, gt=0)
    target_year: int | None = Field(default=None, ge=2026, le=2100)
    monthly_contribution: ApiDecimal | None = Field(default=None, ge=0)
    active: bool | None = None


class IncomeProjectionRequest(BaseModel):
    horizon_years: int = Field(default=20, ge=1, le=30)
    monthly_contribution: ApiDecimal | None = Field(default=None, ge=0)
    low_growth: ApiDecimal | None = Field(default=None, ge=-0.5, le=0.5)
    base_growth: ApiDecimal | None = Field(default=None, ge=-0.5, le=0.5)
    high_growth: ApiDecimal | None = Field(default=None, ge=-0.5, le=0.5)
    annual_capital_growth: ApiDecimal = Field(default=Decimal("0"), ge=-0.2, le=0.2)


class ProjectionAssumptionsOut(BaseModel):
    initial_value_nok: ApiDecimal
    initial_annual_income_nok: ApiDecimal
    starting_cost_basis_nok: ApiDecimal
    current_yield: ApiDecimal
    monthly_contribution_nok: ApiDecimal
    horizon_years: int
    start_year: int
    low_growth: ApiDecimal
    base_growth: ApiDecimal
    high_growth: ApiDecimal
    growth_cap: ApiDecimal
    growth_source: str
    annual_capital_growth: ApiDecimal


class IncomeProjectionRowOut(BaseModel):
    year: int
    calendar_year: int
    annual_income_nok: ApiDecimal
    monthly_income_nok: ApiDecimal
    cumulative_dividends_nok: ApiDecimal
    portfolio_value_nok: ApiDecimal
    cumulative_contributions_nok: ApiDecimal
    yield_on_cost: ApiDecimal


class IncomeProjectionOut(BaseModel):
    assumptions: ProjectionAssumptionsOut
    scenarios: dict[str, dict[str, list[IncomeProjectionRowOut]]]
    labels: dict[str, str]
    notes: list[str]


class FanRequest(BaseModel):
    horizon_years: int = Field(default=20, ge=1, le=30)
    simulations: int = Field(default=4000, ge=500, le=20000)
    seed: int = Field(default=20261126, ge=0)
    monthly_contribution: ApiDecimal | None = Field(default=None, ge=0)
    goal_value_nok: ApiDecimal | None = Field(default=None, ge=0)
    initial_addition_nok: ApiDecimal = Field(default=Decimal("0"), ge=-1_000_000, le=100_000_000)


class FanBandOut(BaseModel):
    year: int
    p10_nok: ApiDecimal
    p50_nok: ApiDecimal
    p90_nok: ApiDecimal
    contributions_nok: ApiDecimal


class FanChartOut(BaseModel):
    bands: list[FanBandOut]
    method: str
    seed: int
    simulations: int
    historical_months: int
    historical_mean_monthly_return: ApiDecimal
    historical_std_monthly_return: ApiDecimal
    probability_above_goal: ApiDecimal | None
    note: str
    return_source: str
    initial_value_nok: ApiDecimal
    monthly_contribution_nok: ApiDecimal
    cached: bool
    assumptions: list[str]


class GoalProjectionOut(BaseModel):
    goal: GoalOut
    years_to_target: int
    target_annual_income_nok: ApiDecimal
    target_portfolio_value_nok: ApiDecimal | None
    required_monthly_contribution_nok: ApiDecimal | None
    planned_monthly_contribution_nok: ApiDecimal
    probability_of_goal_nok: ApiDecimal | None
    bands: list[FanBandOut]
    scenarios: dict[str, dict[str, list[IncomeProjectionRowOut]]]
    assumptions: list[str]
    notes: list[str]
    seed: int


class JournalEntryOut(BaseModel):
    id: int
    date: ApiDate
    title: str
    body: str
    tags: list[str]
    linked_suggestion_id: int | None
    created_at: datetime
    updated_at: datetime


class JournalEntryCreate(BaseModel):
    date: ApiDate | None = None
    title: str = Field(min_length=1, max_length=240)
    body: str = Field(default="", max_length=20_000)
    tags: list[str] = Field(default_factory=list, max_length=20)
    linked_suggestion_id: int | None = Field(default=None, ge=1)


class JournalEntryUpdate(BaseModel):
    date: ApiDate | None = None
    title: str | None = Field(default=None, min_length=1, max_length=240)
    body: str | None = Field(default=None, max_length=20_000)
    tags: list[str] | None = Field(default=None, max_length=20)
    linked_suggestion_id: int | None = Field(default=None, ge=1)


class PinnedFactOut(BaseModel):
    id: int
    key: str
    value: str
    source: str
    updated_at: datetime


class PinnedFactCreate(BaseModel):
    key: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=2000)
    source: str = Field(default="USER", max_length=32)


class PinnedFactUpdate(BaseModel):
    key: str | None = Field(default=None, min_length=1, max_length=120)
    value: str | None = Field(default=None, min_length=1, max_length=2000)


class AssistantCitationOut(BaseModel):
    tool: str
    label: str
    as_of: str
    source: str


class AssistantToolCallOut(BaseModel):
    id: str
    name: str
    input: dict[str, Any]
    ok: bool
    summary: str
    as_of: str
    source: str
    result_preview: str = ""


class AssistantMessageOut(BaseModel):
    id: int
    conversation_id: int
    role: Literal["user", "assistant"]
    content: str
    tool_calls: list[AssistantToolCallOut | dict[str, Any]] = Field(default_factory=list)
    citations: list[AssistantCitationOut] = Field(default_factory=list)
    token_usage: dict[str, Any] | None = None
    context_snapshot: dict[str, Any] | None = None
    created_at: datetime


class AssistantConversationOut(BaseModel):
    id: int
    title: str
    page_context: str | None
    archived: bool
    created_at: datetime
    updated_at: datetime
    message_count: int
    last_message_preview: str | None = None
    last_message_at: datetime | None = None


class AssistantConversationDetailOut(AssistantConversationOut):
    messages: list[AssistantMessageOut]


class AssistantConversationUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    archived: bool | None = None


class AssistantChatRequest(BaseModel):
    conversation_id: int | None = Field(default=None, ge=1)
    message: str = Field(min_length=1, max_length=4000)
    page_context: str | None = Field(default=None, max_length=200)


class AssistantMonthlyReviewRequest(BaseModel):
    page_context: str | None = Field(default=None, max_length=200)


class AssistantStatusOut(BaseModel):
    configured: bool
    provider: str
    demo_coach: bool
    model: str
    prompt_version: str
    tools: list[str]
    message: str


class HistorySnapshotOut(BaseModel):
    id: int
    as_of: datetime
    kind: str
    total_value_nok: ApiDecimal
    cash_nok: ApiDecimal
    cost_basis_nok: ApiDecimal
    income_ttm_nok: ApiDecimal | None
    dividend_yield: ApiDecimal | None
    holdings_count: int
    largest_ticker: str | None
    largest_weight: ApiDecimal | None
    health_counts: HealthCountsOut
    change_nok: ApiDecimal | None
    change_pct: ApiDecimal | None
    new_tickers: list[str]
    removed_tickers: list[str]


class HistorySnapshotsOut(BaseModel):
    items: list[HistorySnapshotOut]
    total: int


class HistoryOutcomePeriodOut(BaseModel):
    months: int
    target_date: date
    status: Literal["AVAILABLE", "PENDING", "INSUFFICIENT_DATA"]
    invested_nok: ApiDecimal | None = None
    basket_value_nok: ApiDecimal | None = None
    dividends_nok: ApiDecimal | None = None
    basket_return_pct: ApiDecimal | None = None
    benchmark_ticker: str | None = None
    benchmark_return_pct: ApiDecimal | None = None
    excess_return_pct: ApiDecimal | None = None
    cash_return_pct: ApiDecimal = Decimal("0")
    prices_as_of: date | None = None
    data_gap_days: int | None = None
    note: str = ""


class HistoryScorecardOut(BaseModel):
    suggestion_id: int
    created_at: datetime
    title: str
    action: str
    primary_ticker: str | None
    followed: str
    followed_at: datetime | None
    budget_nok: ApiDecimal
    periods: list[HistoryOutcomePeriodOut]
    note: str


class HistorySummaryOut(BaseModel):
    requested_date: date
    summary: PortfolioSummaryOut
    nearest_snapshot: HistorySnapshotOut | None


class HistoryOverviewOut(BaseModel):
    generated_at: datetime
    snapshots: list[HistorySnapshotOut]
    scorecard: list[HistoryScorecardOut]
    imports: list[ImportBatchOut]
    journal: list[JournalEntryOut]
    pinned_facts: list[PinnedFactOut]
    notes: list[str]
