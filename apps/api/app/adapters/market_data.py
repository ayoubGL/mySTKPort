"""Market-data ports and adapters.

Yahoo Finance is accessed through the unofficial ``yfinance`` package. It can throttle or
change without notice, so every call is cached, retried a bounded number of times, and
surfaced as a degraded state rather than crashing a page.
"""

from __future__ import annotations

import logging
import math
import time
from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, TypeVar

import pandas as pd
import yfinance as yf

from app.domain.money import money

logger = logging.getLogger(__name__)

T = TypeVar("T")


class ProviderError(RuntimeError):
    def __init__(self, provider: str, message: str) -> None:
        super().__init__(message)
        self.provider = provider
        self.message = message


@dataclass(frozen=True)
class Quote:
    ticker: str
    price: Decimal
    currency: str
    as_of: date
    provider: str


@dataclass(frozen=True)
class PriceBar:
    date: date
    close: Decimal
    adj_close: Decimal | None
    currency: str


@dataclass(frozen=True)
class DividendEvent:
    ex_date: date
    pay_date: date | None
    amount: Decimal
    currency: str
    type: str = "REGULAR"


@dataclass(frozen=True)
class FundamentalsData:
    as_of: datetime
    currency: str
    name: str | None
    sector: str | None
    industry: str | None
    country: str | None
    exchange: str | None
    is_etf: bool
    payload: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class SearchResult:
    ticker: str
    name: str
    exchange: str | None
    quote_type: str | None = None
    currency: str | None = None


class MarketDataProvider(ABC):
    name: str

    @abstractmethod
    def get_quote(self, ticker: str) -> Quote | None: ...

    @abstractmethod
    def get_history(self, ticker: str, start: date, end: date) -> list[PriceBar]: ...

    @abstractmethod
    def get_dividends(self, ticker: str, start: date, end: date) -> list[DividendEvent]: ...

    @abstractmethod
    def get_fundamentals(self, ticker: str) -> FundamentalsData | None: ...

    @abstractmethod
    def search(self, query: str, limit: int = 10) -> list[SearchResult]: ...


def _to_decimal(value: object | None) -> Decimal | None:
    if value is None:
        return None
    try:
        if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
            return None
        return Decimal(str(value))
    except Exception:
        return None


def _safe_float(value: Any) -> float | None:
    try:
        if value is None:
            return None
        result = float(value)
        if math.isnan(result) or math.isinf(result):
            return None
        return result
    except (TypeError, ValueError):
        return None


def _normalise_yield(value: object | None) -> Decimal | None:
    parsed = _to_decimal(value)
    if parsed is None:
        return None
    # yfinance has returned both 0.042 and 4.2 for yields over time.
    if parsed > Decimal("1"):
        parsed = parsed / Decimal("100")
    return parsed


class YFinanceProvider(MarketDataProvider):
    name = "yahoo"

    def __init__(self, retries: int = 2, backoff_seconds: float = 1.4) -> None:
        self.retries = retries
        self.backoff_seconds = backoff_seconds

    def _retry(self, label: str, operation: Callable[[], T]) -> T:
        last_error: Exception | None = None
        for attempt in range(self.retries + 1):
            try:
                return operation()
            except Exception as exc:  # yfinance raises several undocumented exception types
                last_error = exc
                if attempt < self.retries:
                    time.sleep(self.backoff_seconds * (attempt + 1))
                    logger.warning("Yahoo Finance retry", extra={"provider": self.name})
        raise ProviderError(
            self.name,
            f"Yahoo Finance failed for {label}: {last_error}",
        ) from last_error

    def _ticker(self, ticker: str) -> Any:
        return yf.Ticker(ticker)

    def get_quote(self, ticker: str) -> Quote | None:
        def operation() -> Quote | None:
            instrument = self._ticker(ticker)
            info = instrument.info or {}
            price = _to_decimal(info.get("currentPrice") or info.get("regularMarketPrice"))
            currency = str(info.get("currency") or "USD").upper()
            if price is None:
                history = instrument.history(period="5d", auto_adjust=False)
                if history.empty:
                    return None
                row = history.iloc[-1]
                price = _to_decimal(row.get("Close"))
                quote_date = history.index[-1].date()
            else:
                quote_date = date.today()
            if price is None:
                return None
            return Quote(
                ticker=ticker,
                price=money(price),
                currency=currency,
                as_of=quote_date,
                provider=self.name,
            )

        try:
            return self._retry(ticker, operation)
        except ProviderError:
            raise

    def get_history(self, ticker: str, start: date, end: date) -> list[PriceBar]:
        def operation() -> list[PriceBar]:
            instrument = self._ticker(ticker)
            frame = instrument.history(
                start=start.isoformat(),
                end=(end + timedelta(days=1)).isoformat(),
                interval="1d",
                auto_adjust=False,
                actions=False,
            )
            if frame is None or frame.empty:
                return []
            currency = str((instrument.info or {}).get("currency") or "USD").upper()
            bars: list[PriceBar] = []
            for index, row in frame.iterrows():
                close = _to_decimal(row.get("Close"))
                if close is None or close <= 0:
                    continue
                adj = _to_decimal(row.get("Adj Close"))
                index_date = index.date() if hasattr(index, "date") else index
                bars.append(
                    PriceBar(
                        date=index_date,
                        close=money(close),
                        adj_close=money(adj) if adj is not None else None,
                        currency=currency,
                    )
                )
            return bars

        return self._retry(ticker, operation)

    def get_dividends(self, ticker: str, start: date, end: date) -> list[DividendEvent]:
        def operation() -> list[DividendEvent]:
            instrument = self._ticker(ticker)
            series = instrument.dividends
            currency = str((instrument.info or {}).get("currency") or "USD").upper()
            if series is None or len(series) == 0:
                return []
            events: list[DividendEvent] = []
            amounts = [
                float(value) for _, value in series.items() if _safe_float(value) is not None
            ]
            median = float(pd.Series(amounts).median()) if amounts else 0.0
            for index, value in series.items():
                ex_date = index.date() if hasattr(index, "date") else index
                if ex_date < start or ex_date > end:
                    continue
                amount = _to_decimal(value)
                if amount is None or amount <= 0:
                    continue
                is_special = bool(median > 0 and float(amount) > median * 2.1)
                events.append(
                    DividendEvent(
                        ex_date=ex_date,
                        pay_date=None,
                        amount=money(amount),
                        currency=currency,
                        type="SPECIAL" if is_special else "REGULAR",
                    )
                )
            return events

        return self._retry(ticker, operation)

    def _statement_volatility(self, instrument: Any) -> tuple[float | None, float | None]:
        earnings_volatility: float | None = None
        cash_volatility: float | None = None
        try:
            financials = instrument.financials
            if financials is not None and not financials.empty and "Net Income" in financials.index:
                values = [
                    abs(float(value))
                    for value in financials.loc["Net Income"].dropna().tolist()[:5]
                ]
                if len(values) >= 3:
                    mean = sum(values) / len(values)
                    if mean > 0:
                        variance = sum((v - mean) ** 2 for v in values) / len(values)
                        earnings_volatility = math.sqrt(variance) / mean
        except Exception:
            pass
        try:
            cashflow = instrument.cashflow
            if (
                cashflow is not None
                and not cashflow.empty
                and "Operating Cash Flow" in cashflow.index
            ):
                values = [
                    abs(float(value))
                    for value in cashflow.loc["Operating Cash Flow"].dropna().tolist()[:5]
                ]
                if len(values) >= 3:
                    mean = sum(values) / len(values)
                    if mean > 0:
                        variance = sum((v - mean) ** 2 for v in values) / len(values)
                        cash_volatility = math.sqrt(variance) / mean
        except Exception:
            pass
        return earnings_volatility, cash_volatility

    def get_fundamentals(self, ticker: str) -> FundamentalsData | None:
        def operation() -> FundamentalsData | None:
            instrument = self._ticker(ticker)
            info = instrument.info or {}
            if not info:
                return None
            currency = str(info.get("currency") or "USD").upper()
            price = _to_decimal(info.get("currentPrice") or info.get("regularMarketPrice"))
            dividend_rate = _to_decimal(info.get("dividendRate"))
            dividend_yield = _normalise_yield(info.get("dividendYield"))
            if dividend_yield is None and dividend_rate is not None and price and price > 0:
                dividend_yield = dividend_rate / price
            five_year_yield = _normalise_yield(info.get("fiveYearAvgDividendYield"))
            total_debt = _to_decimal(info.get("totalDebt"))
            total_cash = _to_decimal(info.get("totalCash"))
            ebitda = _to_decimal(info.get("ebitda"))
            fcf = _to_decimal(info.get("freeCashflow"))
            financial_currency = str(info.get("financialCurrency") or currency).upper()
            if fcf is not None and financial_currency != currency:
                # Oslo shippers/E&Ps trade in NOK but report in USD: convert the cash flow
                # into the dividend's currency, or drop the metric rather than mix units.
                rate = self._fx_rate(financial_currency, currency)
                fcf = fcf * rate if rate is not None else None
            shares = _to_decimal(info.get("sharesOutstanding"))
            net_debt_ebitda = (
                (total_debt - total_cash) / ebitda
                if total_debt is not None
                and total_cash is not None
                and ebitda is not None
                and ebitda > 0
                else None
            )
            fcf_payout = (
                dividend_rate * shares / fcf
                if dividend_rate and shares and fcf is not None and fcf > 0
                else None
            )
            earnings_vol, cash_vol = self._statement_volatility(instrument)
            payload: dict[str, Any] = {
                "payout_ratio_earnings": _safe_float(info.get("payoutRatio")),
                "payout_ratio_fcf": _safe_float(fcf_payout),
                "net_debt_ebitda": _safe_float(net_debt_ebitda),
                "interest_coverage": None,
                "earnings_volatility": earnings_vol,
                "cash_flow_volatility": cash_vol,
                "pe_ratio": _safe_float(info.get("trailingPE")),
                "sector_pe_median": None,
                "dividend_yield": _safe_float(dividend_yield),
                "dividend_yield_5y_average": _safe_float(five_year_yield),
                "dividend_rate": _safe_float(dividend_rate),
                "market_cap": _safe_float(info.get("marketCap")),
                "beta": _safe_float(info.get("beta")),
                "raw_source": "Yahoo Finance via yfinance (unofficial)",
                "retrieved_at": datetime.now(UTC).isoformat(),
            }
            return FundamentalsData(
                as_of=datetime.now(UTC),
                currency=currency,
                name=info.get("longName") or info.get("shortName"),
                sector=info.get("sector"),
                industry=info.get("industry"),
                country=info.get("country"),
                exchange=info.get("exchange"),
                is_etf=str(info.get("quoteType", "")).upper() in ("ETF", "MUTUALFUND"),
                payload=payload,
            )

        return self._retry(ticker, operation)

    def _fx_rate(self, base: str, quote: str) -> Decimal | None:
        key = f"{base}{quote}"
        cache: dict[str, Decimal | None] = self.__dict__.setdefault("_fx_cache", {})
        if key in cache:
            return cache[key]
        rate: Decimal | None = None
        try:
            fast = yf.Ticker(f"{key}=X").fast_info
            rate = _to_decimal(fast.get("lastPrice") if hasattr(fast, "get") else None)
            if rate is not None and rate <= 0:
                rate = None
        except Exception:
            rate = None
        cache[key] = rate
        return rate

    def search(self, query: str, limit: int = 10) -> list[SearchResult]:
        def operation() -> list[SearchResult]:
            results = yf.Search(query, max_results=limit).quotes
            output: list[SearchResult] = []
            for quote in results or []:
                symbol = quote.get("symbol")
                if not symbol:
                    continue
                output.append(
                    SearchResult(
                        ticker=str(symbol),
                        name=str(
                            quote.get("longname")
                            or quote.get("shortname")
                            or quote.get("name")
                            or symbol
                        ),
                        exchange=quote.get("exchange") or quote.get("exchDisp"),
                        quote_type=quote.get("quoteType"),
                        currency=quote.get("currency"),
                    )
                )
            return output

        try:
            return self._retry(query, operation)
        except ProviderError:
            return []


class FakeMarketDataProvider(MarketDataProvider):
    """Deterministic provider used by integration tests and unavailable-network runs."""

    name = "fake"

    def __init__(
        self,
        quotes: dict[str, Quote] | None = None,
        histories: dict[str, list[PriceBar]] | None = None,
        dividends: dict[str, list[DividendEvent]] | None = None,
        fundamentals: dict[str, FundamentalsData] | None = None,
    ) -> None:
        self.quotes = quotes or {}
        self.histories = histories or {}
        self.dividends = dividends or {}
        self.fundamentals = fundamentals or {}

    def get_quote(self, ticker: str) -> Quote | None:
        return self.quotes.get(ticker)

    def get_history(self, ticker: str, start: date, end: date) -> list[PriceBar]:
        return [bar for bar in self.histories.get(ticker, []) if start <= bar.date <= end]

    def get_dividends(self, ticker: str, start: date, end: date) -> list[DividendEvent]:
        return [event for event in self.dividends.get(ticker, []) if start <= event.ex_date <= end]

    def get_fundamentals(self, ticker: str) -> FundamentalsData | None:
        return self.fundamentals.get(ticker)

    def search(self, query: str, limit: int = 10) -> list[SearchResult]:
        return [
            result
            for result in (
                SearchResult(
                    ticker=ticker,
                    name=self.fundamentals[ticker].name or ticker,
                    exchange="TEST",
                )
                for ticker in self.quotes
                if query.lower() in ticker.lower()
            )
        ][:limit]


def build_market_provider(name: str) -> MarketDataProvider:
    if name == "fake":
        return FakeMarketDataProvider()
    return YFinanceProvider()
