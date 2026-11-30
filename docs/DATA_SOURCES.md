# Data sources

Verified against live endpoints/documentation at build time (2026-11-25/26). The app records
provider names and data timestamps where it stores data, and distinguishes demo rows.

## Market prices, dividends, fundamentals

- **Yahoo Finance via `yfinance`** — default demo/dev choice. It is **unofficial and
  undocumented**, may throttle or change, and has no SLA. The app wraps it with bounded
  retries, caches results, records provider status, and surfaces stale-data warnings. It is
  not used to make price predictions.
- **EODHD free tier** — documented at <https://eodhd.com/pricing> (free tier: 20 API calls/day,
  one year of history, personal use; as documented at build time) as a possible future
  provider. It is **not integrated** in this build. Any integration must respect the current
  terms and attribution requirements.
- **Fake provider** — deterministic demo/offline data; explicitly marked fictional. Never
  mixed into a production account automatically.

Market prices are end-of-day closes. Fundamentals come from provider fields and may be
missing; missing values reduce health confidence rather than being fabricated.

## FX

- **Norges Bank** official exchange rates, SDMX-JSON endpoint
  `https://data.norges-bank.no/api/data/EXR/B.{CCY}.NOK.SP?format=sdmx-json&startPeriod=...`
  (business-day observations; verified 2026-11-25, USD/NOK 9.8562 for 2026-11-25). The
  parser uses positional SDMX observations and caches by date. If a prior business-day rate
  is used, the rate date is retained. Fake FX exists for offline demos.

## Tax parameters

- **Skatteetaten** — general capital-income rate and the share adjustment factor. Shipped
  2026 defaults: 22%, factor 1.72 (effective 37.84%). Source URL is stored in each parameter
  row and shown in Settings.
- **Shielding rate** — 2025 is final at 3.6%; 2026 is a provisional 3.4% estimate because
  the official rate is published in January 2027. It is flagged `provisional` and editable.
- Users must verify against the current official source; the app does not fetch tax law
  automatically and its calculations are simplified estimates.

## News and filings

**Not configured.** The assistant's `get_news` tool explicitly returns “unavailable” and the
UI repeats that. No licensed news provider is bundled, and the assistant must never invent
headlines. A future provider would need caching, licensing and a source/as-of chip.

## Instruments, aliases, demo data

- Instrument metadata comes from imported statements, local entry, or the local alias table.
  There is no bundled external security master or live symbol autocomplete in this build.
- `app/demo_data.py` contains a curated, clearly fictional demo universe. Demo accounts,
  prices, dividends, snapshots, plans and journal entries are labelled in the data and UI.
  Demo prices are generated deterministically for interface review, not sourced from a
  market.
- The import fixture `fixtures/nordnet-messy-latin1.csv` is synthetic and approximate; no
  real Nordnet export or certification is claimed.

## Freshness

The portfolio view reports the latest price date, stale flags, provider errors and demo
status. A provider failure degrades to the last cache or an explicit missing-data state; it
does not substitute invented prices. Scheduler jobs run a weekday refresh and monthly
snapshot outside demo/test mode.
