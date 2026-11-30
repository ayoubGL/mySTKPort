"""Typed, validated user settings stored as one JSON document in SQLite."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.domain.enums import HealthStatus

# Sources verified at build time. See docs/DATA_SOURCES.md.
SKATTEETATEN_URL = (
    "https://www.skatteetaten.no/satser/"
    "faktor-for-oppjustering-av-gevinsttap-eller-utbytte-pa-aksjer/?year=2026"
)


class _SettingsModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class TaxParameter(_SettingsModel):
    year: int = Field(ge=2000, le=2100)
    general_rate: Decimal = Field(default=Decimal("0.22"), ge=0, le=1)
    adjustment_factor: Decimal = Field(default=Decimal("1.72"), ge=1, le=3)
    shielding_rate: Decimal = Field(default=Decimal("0.036"), ge=0, le=0.2)
    withholding_rate_default: Decimal = Field(default=Decimal("0.15"), ge=0, le=0.6)
    source_label: str = "Skatteetaten"
    source_url: str = SKATTEETATEN_URL
    retrieved_on: date = date(2026, 11, 26)
    provisional: bool = False
    notes: str = ""

    @property
    def effective_rate(self) -> Decimal:
        return self.general_rate * self.adjustment_factor


class TaxSettings(_SettingsModel):
    active_year: int = 2026
    parameters: list[TaxParameter] = Field(
        default_factory=lambda: [
            TaxParameter(
                year=2025,
                shielding_rate=Decimal("0.036"),
                provisional=False,
                notes="Shielding rate for 2025 is final (3.6%).",
            ),
            TaxParameter(
                year=2026,
                shielding_rate=Decimal("0.034"),
                provisional=True,
                notes=(
                    "Provisional shielding estimate. Skattedirektoratet publishes the "
                    "final rate in January 2027; edit it when official."
                ),
            ),
        ]
    )
    show_after_tax_default: bool = False

    @model_validator(mode="after")
    def ensure_active_year(self) -> TaxSettings:
        years = {p.year for p in self.parameters}
        if self.active_year not in years:
            raise ValueError("active_year must be present in parameters")
        return self

    def for_year(self, year: int | None = None) -> TaxParameter:
        target = year or self.active_year
        for item in self.parameters:
            if item.year == target:
                return item
        raise KeyError(f"No tax parameters for {target}")


class FeeSchedule(_SettingsModel):
    """Deliberately empty by default. The user enters their own broker schedule."""

    currency: str = "NOK"
    entered_by_user: bool = False
    fixed_fee: Decimal = Field(default=Decimal("0"), ge=0)
    rate_bps: Decimal = Field(default=Decimal("0"), ge=0, le=500)
    minimum_fee: Decimal = Field(default=Decimal("0"), ge=0)
    maximum_fee: Decimal | None = Field(default=None, ge=0)
    notes: str = "Enter the fee schedule from your broker. The app does not assume one."

    @model_validator(mode="after")
    def validate_maximum(self) -> FeeSchedule:
        if self.maximum_fee is not None and self.maximum_fee < self.minimum_fee:
            raise ValueError("maximum_fee cannot be below minimum_fee")
        return self


class CoreHolding(_SettingsModel):
    enabled: bool = False
    ticker: str | None = None
    name: str | None = None
    target_weight: Decimal = Field(default=Decimal("0.25"), ge=0, le=1)


class Constraints(_SettingsModel):
    max_stock_weight: Decimal = Field(default=Decimal("0.35"), gt=0, le=1)
    max_sector_weight: Decimal = Field(default=Decimal("0.50"), gt=0, le=1)
    max_foreign_currency_weight: Decimal = Field(default=Decimal("0.55"), gt=0, le=1)
    min_holdings: int = Field(default=8, ge=1, le=100)
    min_health_to_add: HealthStatus = HealthStatus.WATCH
    allow_red_flag_holdings: bool = True
    core: CoreHolding = Field(default_factory=CoreHolding)

    @field_validator("min_health_to_add")
    @classmethod
    def cannot_fund_red_flags(cls, value: HealthStatus) -> HealthStatus:
        if value in (HealthStatus.RED_FLAG, HealthStatus.INSUFFICIENT_DATA):
            raise ValueError("RED_FLAG and INSUFFICIENT_DATA may never be funded")
        return value

    @model_validator(mode="after")
    def caps_fit_together(self) -> Constraints:
        if self.max_sector_weight < self.max_stock_weight:
            raise ValueError("max_sector_weight must be at least max_stock_weight")
        return self


class BenchmarkSettings(_SettingsModel):
    enabled: bool = False
    ticker: str | None = None
    name: str | None = None
    notes: str = "Choose a broad dividend fund or ETF during onboarding."


class ProjectionSettings(_SettingsModel):
    horizon_years: int = Field(default=20, ge=1, le=30)
    simulations: int = Field(default=4000, ge=500, le=20000)
    seed: int = 20261126
    low_dividend_growth: Decimal = Field(default=Decimal("0.00"), ge=-0.5, le=0.5)
    base_dividend_growth: Decimal = Field(default=Decimal("0.02"), ge=-0.5, le=0.5)
    high_dividend_growth: Decimal = Field(default=Decimal("0.04"), ge=-0.5, le=0.5)
    max_dividend_growth: Decimal = Field(default=Decimal("0.08"), ge=0, le=0.3)
    growth_source_cap_note: str = (
        "Default growth uses capped long-run dividend history; edit per scenario."
    )

    @model_validator(mode="after")
    def order_scenarios(self) -> ProjectionSettings:
        if not (self.low_dividend_growth <= self.base_dividend_growth <= self.high_dividend_growth):
            raise ValueError("dividend growth scenarios must be ordered low ≤ base ≤ high")
        return self


class AssistantSettings(_SettingsModel):
    enabled: bool = True
    auto_summarize_after_messages: int = Field(default=24, ge=8, le=200)
    include_journal_context: bool = True
    monthly_review_reminder: bool = True


class ProviderSettings(_SettingsModel):
    market_data: Literal["yahoo", "fake"] = "yahoo"
    fx: Literal["norges_bank", "fake"] = "norges_bank"
    auto_refresh: bool = True

    @model_validator(mode="after")
    def live_provider_has_key(self) -> ProviderSettings:
        # Yahoo requires no key; retained as a hook for future keyed providers.
        return self


class UserSettings(_SettingsModel):
    schema_version: int = 1
    language: Literal["en", "nb"] = "en"
    locale: Literal["nb-NO"] = "nb-NO"
    base_currency: str = Field(default="NOK", pattern=r"^[A-Z]{3}$")
    theme: Literal["system", "light", "dark"] = "system"
    hide_amounts: bool = False
    onboarding_completed: bool = False
    active_account_id: int | None = None
    monthly_budget: Decimal = Field(default=Decimal("1000"), gt=0, le=1_000_000)
    constraints: Constraints = Field(default_factory=Constraints)
    fee_schedule: FeeSchedule = Field(default_factory=FeeSchedule)
    benchmark: BenchmarkSettings = Field(default_factory=BenchmarkSettings)
    tax: TaxSettings = Field(default_factory=TaxSettings)
    projections: ProjectionSettings = Field(default_factory=ProjectionSettings)
    assistant: AssistantSettings = Field(default_factory=AssistantSettings)
    providers: ProviderSettings = Field(default_factory=ProviderSettings)


class SettingsUpdate(_SettingsModel):
    """PATCH body. Only supplied keys change; nested objects are merged.

    We accept a dict here because the service performs a recursive merge followed by
    full :class:`UserSettings` validation.
    """

    model_config = ConfigDict(extra="allow")


DEFAULT_SETTINGS = UserSettings()
