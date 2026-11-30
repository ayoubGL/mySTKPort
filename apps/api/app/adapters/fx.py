"""Exchange-rate ports and Norges Bank adapter.

Endpoint verified 2026-11-25:
https://data.norges-bank.no/api/data/EXR/B.USD.NOK.SP?format=sdmx-json&lastNObservations=2
No API key is required. The API returns SDMX-JSON; observation values are positional and
joined to the observation-dimension time periods.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import httpx

from app.domain.money import money

NORGES_BANK_BASE = "https://data.norges-bank.no/api/data/EXR"


class FxError(RuntimeError):
    pass


@dataclass(frozen=True)
class FxObservation:
    date: date
    base: str
    quote: str
    rate: Decimal


class FxProvider(ABC):
    name: str

    @abstractmethod
    def get_rates(self, currency: str, start: date, end: date) -> list[FxObservation]: ...


class NorgesBankFxProvider(FxProvider):
    name = "norges_bank"

    def __init__(self, timeout: float = 20.0) -> None:
        self.timeout = timeout

    def get_rates(self, currency: str, start: date, end: date) -> list[FxObservation]:
        currency = currency.upper()
        if currency == "NOK":
            return []
        if end < start:
            return []
        # The observation API supports business-day frequencies. Asking for the series with
        # a date window returns the observations published in that period; weekends are absent.
        url = f"{NORGES_BANK_BASE}/B.{currency}.NOK.SP"
        params = {
            "format": "sdmx-json",
            "startPeriod": (start - timedelta(days=7)).isoformat(),
            "endPeriod": end.isoformat(),
        }
        try:
            with httpx.Client(
                timeout=self.timeout, headers={"User-Agent": "DividendCompass/0.1"}
            ) as client:
                response = client.get(url, params=params)
                response.raise_for_status()
                payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise FxError(f"Norges Bank exchange-rate request failed: {exc}") from exc
        return self.parse_sdmx(payload, currency, start, end)

    @staticmethod
    def parse_sdmx(
        payload: dict[str, Any], currency: str, start: date, end: date
    ) -> list[FxObservation]:
        try:
            data = payload["data"]
            datasets = data["dataSets"]
            if not datasets:
                return []
            series = datasets[0].get("series", {})
            structure = data["structure"]
            observation_dimension = structure["dimensions"]["observation"][0]
            periods = observation_dimension["values"]
            observations: dict[str, Any] = {}
            for series_value in series.values():
                observations.update(series_value.get("observations", {}))
            output: list[FxObservation] = []
            for index, observation in observations.items():
                position = int(index)
                if position >= len(periods):
                    continue
                period_id = periods[position]["id"]
                try:
                    day = date.fromisoformat(period_id[:10])
                except ValueError:
                    continue
                if not (start <= day <= end):
                    continue
                value = observation[0] if isinstance(observation, list) else observation
                try:
                    rate = money(Decimal(str(value)))
                except Exception:
                    continue
                output.append(FxObservation(date=day, base=currency, quote="NOK", rate=rate))
            return sorted(output, key=lambda item: item.date)
        except (KeyError, TypeError, ValueError) as exc:
            raise FxError("Unexpected response from Norges Bank.") from exc


class FakeFxProvider(FxProvider):
    name = "fake"

    def __init__(self, rates: dict[str, list[FxObservation]] | None = None) -> None:
        self.rates = rates or {}

    def get_rates(self, currency: str, start: date, end: date) -> list[FxObservation]:
        return [
            observation
            for observation in self.rates.get(currency, [])
            if start <= observation.date <= end
        ]


def build_fx_provider(name: str) -> FxProvider:
    if name == "fake":
        return FakeFxProvider()
    return NorgesBankFxProvider()
