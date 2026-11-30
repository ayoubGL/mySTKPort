# Known limitations

These are deliberate scope boundaries in the 0.1.0 local build.

## Data

- **News and filings are not available.** `get_news` reports this explicitly; no provider is
  bundled and the assistant must not invent headlines.
- Yahoo Finance is unofficial and may throttle/change. EODHD free is documented as a future
  option but is not integrated.
- There is no external live instrument search/autocomplete or certified Nordnet export
  format. Instrument resolution uses imported identifiers, local aliases and explicit
  creation. The synthetic fixture is not a guarantee for every export.
- No intraday market data; prices are end-of-day and may be stale. Missing values are not
  interpolated.
- Multi-currency cash balances are not modelled; security prices and dividends are converted
  to NOK with dated FX, while cash is account-currency (NOK) based.
- Complex corporate actions (rights, mergers, partial reorganisations) require manual
  transactions/journal notes. Splits are supported as explicit post-split share additions.

## Mathematics and tax

- Tax is a simplified informational estimate. It does not model wealth tax, detailed lot
  matching, all treaty credit nuances, personal deductions, or every shielding carry-forward.
  The 2026 shielding rate is provisional until Skatteetaten publishes it.
- Health scoring is a rules-based heuristic with sector tolerances. It is not a rating,
  credit opinion, or forecast. Missing provider fundamentals lower confidence.
- Projections and Monte Carlo bands are scenarios from stated assumptions; they are not
  forecasts or guarantees. Historical resampling cannot represent unprecedented outcomes.
- The outcome scorecard measures a hypothetical plan at recorded prices plus gross recorded
  dividends, without reinvestment/tax, and is only available when local prices cover the
  window. It is not the user's actual performance.
- Suggestion dedupe uses the plan hash; generating the same plan repeatedly reuses an
  existing suggestion rather than creating a new decision record.

## Assistant

- Live AI is optional. Without an env API key only the deterministic demo coach is available
  (and only in demo mode). The live model may still be unavailable, rate-limited, or
  expensive; failures are surfaced.
- The numeric guard is conservative: unsupported numbers are withheld (`[unverified]`) rather
  than guessed. It can occasionally withhold a benign number or fail to catch a paraphrase
  with no numeric token; it is a guardrail, not a proof.
- Conversation summaries are extractive/deterministic, not LLM summaries. Long contexts are
  bounded by message/character limits.
- The mock AI eval suite does not call the live model. Live behavior depends on the provider
  and configured model.
- The assistant cannot place orders, access a broker, or see news; it only uses typed local
  tools and the inspected context.

## Operations and UI

- The optional app password is a simple local gate, not a hardened auth system; use TLS and a
  reverse proxy if exposing beyond loopback. Tokens remain valid until the password changes
  or browser storage is cleared.
- Backups are unencrypted local SQLite copies. Restore replaces the database; it is guarded
  by confirmation and a safety copy but should still be used carefully.
- The scheduler is in-process, in-memory, and intended for a single always-on local process.
  Missed jobs are not queued persistently. Demo mode skips background refresh/snapshots.
- The web UI is English with Norwegian number/date formatting; the `language` setting is
  prepared for future copy but the interface is not yet translated.
- E2E tests assume demo mode and local servers; they should not be run against a real
  portfolio without adapting the reset/cleanup assumptions.
- No Docker Compose is bundled; the supported path is local `make setup` / `make dev`.
