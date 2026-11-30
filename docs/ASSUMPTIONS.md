# Assumptions

These are choices made where the build brief did not provide a definitive answer. Anything
materially uncertain is also surfaced inside the product.

Last updated: 2026-11-26.

## User and accounts

1. **Initial holdings were not supplied** (`[FILL IN]` in the brief). The application starts
   in a zero-holdings state and the demo database contains a clearly labelled sample
   portfolio. Real holdings arrive through import or manual entry; nothing sample-related is
   mixed into a real portfolio by default.
2. **Multiple accounts are supported behind the scenes**, even though the brief describes one
   investor. A transaction belongs to exactly one account, because ASK and regular accounts
   have different tax treatment. The UI provides an account selector where it matters.
3. **Cash is derived** from deposits, withdrawals, trades, dividends and fees. There is no
   separately edited cash ledger. The monthly planner accepts an explicit investable-cash
   override without writing it back as a deposit.
4. **Account currency is NOK**; instrument prices can be in any supported currency and are
   converted with dated FX rates. Positions are valued in NOK.
5. **Dividends imported from a broker statement are authoritative.** Provider dividend rows
   are estimates/calendar data and are visually distinguished from recorded payments.
6. **Splits are supported as explicit `SPLIT` transactions using the post-split quantity.**
   Complex reorganisations and rights issues are outside the first version and should be
   entered as a sell/buy with a journal note.

## Import

7. **No real Nordnet export file was available in `/fixtures`.** A fixed format is therefore
   not certified. The importer detects formats and ships a best-effort public-column preset,
   while the visual mapper is the source of truth and can be saved as a reusable profile.
8. **Import is all-or-nothing.** A commit either creates every eligible row in one batch or
   changes nothing. Rows requiring resolution block commit.
9. **Fingerprints include account, date, type, ISIN/ticker, quantity, gross amount, currency
   and an external reference when present.** Exact repeat rows are skipped. Similar-but-not-
   identical rows are surfaced as conflicts instead of being guessed.

## Market data and FX

10. **Yahoo Finance via `yfinance` is acceptable for personal, local use only.** It is
    unofficial, undocumented and may throttle. The app caches aggressively and degrades to
    stale data. `docs/DATA_SOURCES.md` records the trade-offs and alternatives.
11. **Norges Bank's SDMX exchange-rate API is the primary FX source.** The endpoint was
    verified on 2026-11-25 (USD/NOK business-day observations in SDMX-JSON). Weekend rates
    use the most recent prior business day.
12. **Network access is optional at runtime.** Demo mode and all tests use a deterministic
    provider; a failed refresh never blocks navigation.
13. **Fundamentals are snapshots, not a live stream.** The app shows their timestamp and
    lowers health-score confidence when fields are missing or old.
14. **Benchmark comparisons use adjusted close data.** The default is intentionally chosen
    during onboarding, not hardcoded, because the appropriate broad dividend fund is a user
    preference. Demo data uses a clearly sample benchmark.

## Tax (Norway)

15. **General income tax rate is 22% and the share-income adjustment factor is 1.72 for
    2025 and 2026**, giving an effective 37.84% on dividends/gains before shielding. Source:
    Skatteetaten's official adjustment-factor table, checked 2026-11-26.
16. **The 2025 shielding rate is 3.6%.** The 2026 rate is only formally determined in January
    2027; the seeded 3.4% is a clearly labelled provisional estimate and is editable. Users
    must verify before relying on it.
17. **Tax outputs are educational estimates, not advice.** The calculator models ordinary
    cases (regular account annual dividend tax and deferred ASK taxation at withdrawal). It
    does not model every deduction, lot-identification rule, treaty nuance or wealth tax.
18. **Withholding tax comes from imported records where possible.** A simple treaty-rate
    assumption is shown only as a configurable estimate and is never silently applied to
    imported net amounts.

## Assistant

19. **An Anthropic API key is optional.** Without it, AI chat is disabled except for a
    clearly labelled deterministic demo coach; all portfolio pages remain fully functional.
20. **The assistant is not a licensed adviser** and is instructed not to produce price
    targets or market predictions. It may discuss historical facts and user-supplied
    scenarios.
21. **Conversation content is sent only when the user sends a message.** The exact context
    can be inspected before/alongside each response. Tool results are the only permitted
    source of numeric claims; a deterministic post-check flags violations.
22. **No embeddings in v1.** Relevant memory uses SQLite FTS5 and bounded recency windows.

## Technical

23. **Ports:** API `127.0.0.1:8000`, web `127.0.0.1:3000`. The API must not bind publicly by
    default.
24. **Single user.** There is no tenant isolation. An optional shared password is a thin
    network-exposure guard, not multi-user authentication.
25. **Browser support:** current evergreen desktop and mobile browsers. Accessibility target
    is WCAG 2.2 AA.
26. **Demo mode** is controlled by environment and the demo portfolio is explicitly labelled
    in the shell. Refreshing live data while in demo mode does not silently blend provider
    data into sample positions.
27. **Time-travel views are snapshot-based** rather than a point-in-time replay of every
    database revision. Event and monthly snapshots are captured automatically.
28. **Notifications/email are out of scope.** The app is pull-based.

## Open questions to confirm later

- Should the first real benchmark be a Nordic dividend ETF (for example an Oslo-listed
  option), a global dividend ETF, or a user-defined basket? Onboarding currently asks.
- Are fractional shares offered through the user's Nordnet account type? The planner assumes
  whole shares for individual equities, and labels any core ETF assumption.
- Should salary deposits and cash reserve buckets be modelled explicitly? The first version
  records deposits and an investable-cash override only.


## Final-build addenda

- The optional assistant default is `claude-opus-5`, configurable through `LLM_MODEL`. The
  deterministic demo coach exists only with `DEMO_MODE=true` and no API key, and is labelled
  as non-AI.
- Time travel reconstructs from stored transactions/prices rather than replaying intraday
  ticks. Stored snapshots remain the audit records.
- The suggestion scorecard is hypothetical and compares price plus gross recorded dividends
  with cash and the configured benchmark; it does not claim to measure the user's actual
  trades.
- An optional local app-password gate was added for anyone exposing the API beyond loopback.
  The shipped default remains loopback-only with no password.
