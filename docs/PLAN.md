# Dividend Compass — build plan

> A private, local-first dividend portfolio companion for one Norwegian investor.
> Read-only and advisory: it never connects to a broker account or places an order.

Last updated: 2026-11-26

## Product principles

1. **Numbers from code, words from the assistant.** Every financial number displayed by
   the assistant must come from a typed tool result. Portfolio mathematics lives in pure,
   tested domain functions and uses `Decimal` for money.
2. **Honesty about uncertainty.** Returns and income projections are scenarios, never
   forecasts. There are no price targets anywhere in the product.
3. **Transparency.** A recommendation includes its inputs, rules fired, ranked
   alternatives, fee drag, before/after metrics, and what would change it.
4. **Privacy.** The API binds to loopback; no telemetry; secrets live in `.env`; the
   assistant payload is inspectable.
5. **Not financial advice.** Visible but restrained disclaimer in the shell, Settings,
   projections, assistant, and the assistant system prompt.

## Decisions

| Area | Decision | Why |
|---|---|---|
| Runtime | Python 3.12 + FastAPI; Next.js App Router + React 19 + TypeScript strict | Required stack; both are mature and locally runnable. |
| Package management | `uv` for Python; npm workspaces | Single lockfile per ecosystem, fast and reproducible. |
| Database | SQLite (WAL) + SQLAlchemy 2 + Alembic | Local-first, simple backup, ample for one user. FTS5 for retrieval. |
| API contract | FastAPI OpenAPI → `openapi-typescript` → typed web client | Prevents client/server drift. |
| Money | `Decimal` end-to-end; SQLite values stored as canonical decimal strings | Avoids binary-float rounding in financial calculations. |
| UI | Tailwind CSS v4, locally bundled Inter/Newsreader, hand-built shadcn-style primitives, Radix behaviours, Recharts | Premium, consistent design without depending on a CDN. |
| State | TanStack Query for server state; local React state for UI | Clear cache/freshness semantics; no global store needed. |
| Market data | `MarketDataProvider` port; Yahoo Finance via `yfinance`; deterministic fake provider for tests/demo | No broker API. Provider is optional and failure-tolerant. |
| FX | Norges Bank SDMX API; cached and manually refreshable | Official free source, verified 2026-11-25. |
| AI | Anthropic Messages API, streaming, tool use; provider abstraction; no-key demo coach | Tool-only facts are enforced around the model, not just prompted. |
| Import | Two-phase preview/commit, content-hash + row fingerprint dedupe, saved mappings, batch undo | User has no broker API; overlapping exports are the norm. |
| Time zone | `Europe/Oslo` for user-facing "today" | Norwegian investor and exchange dates. |
| Deployment | `make dev` on localhost; optional Docker Compose | Frictionless personal installation. |

## Repository layout

```
apps/api                FastAPI, domain, adapters, migrations, tests
apps/web                Next.js application
packages/shared         generated OpenAPI TypeScript types
docs                    plan, assumptions, architecture, methodology, sources
fixtures                import fixtures and recorded provider responses
data                    local SQLite DB, backups, caches (gitignored)
```

## Data flow

```
CSV/XLSX ──> importer ──> normalized transactions ──> rebuild positions
                                                         │
market data / FX ──> provider adapters ──> local cache ──┤
                                                         ▼
                                   domain metrics / health / allocation
                                                         │
                                     FastAPI typed endpoints
                                           │             │
                                        Next.js     assistant tools
```

The domain layer has no network or database I/O. Services assemble typed inputs from the
database, call pure domain functions, persist outputs, and return Pydantic response models.

## Milestones

### M1 — Foundation
Repository, docs, lint/type/test tooling, SQLite schema and initial migration, seeded demo
portfolio, API meta/health/settings endpoints, design system, responsive app shell, theme,
privacy mode, command palette, dashboard first pass.
**Done when:** `make dev` serves both applications; demo mode is visibly labelled; checks pass.

### M2 — Import and portfolio core
File inspection (encoding/delimiter/decimal/date detection), mapping profiles, preview,
deduplication, instrument resolution, commit and undo; manual add; positions rebuild;
portfolio holdings and allocation views; holding detail.
**Done when:** duplicate import is a no-op, fixtures including messy numbers round-trip,
undo returns the exact previous state, and domain rebuild tests pass.

### M3 — Market data and metrics
Provider abstraction, Yahoo implementation, deterministic fake, Norges Bank FX adapter,
refresh job, staleness states, benchmark comparison, full return/income/exposure metrics,
dividends page.
**Done when:** golden metric tests pass; provider failures are visible and never crash pages.

### M4 — Health and allocation
Sector-aware dividend health score with confidence; deterministic monthly allocation
engine with caps, whole-share lots, configurable fee schedule and alternatives; This Month
flow; suggestion persistence and followed status.
**Done when:** golden/property tests prove budget and red-flag invariants; every recommendation
exposes its rules and alternatives.

### M5 — Tax and Discover
Editable tax parameters by year, regular vs ASK views, withholding estimates; watchlist,
candidate screener, comparison, what-if sandbox.
**Done when:** ASK/regular outputs differ correctly, tax assumptions are sourced/datable,
and what-if is ephemeral unless explicitly recorded.

### M6 — Projections
Dividend income scenarios, seeded Monte Carlo fan chart, goal tracker, projection
assumptions and the non-forecast guardrail.
**Done when:** identical seed/input produces identical simulation output and every panel
shows its assumptions.

### M7 — Assistant
Anthropic provider with streaming and tool calls; typed tools; number-grounding guard;
citations and as-of dates; context builder and drawer; stored conversations, summaries,
monthly review; eval harness.
**Done when:** mock eval cases demonstrate no ungrounded numbers, price-target refusal,
stale-data disclosure, and pinned-rule awareness.

### M8 — History and scorecard
Monthly/event snapshots, date time-travel, suggestion outcomes at 3/6/12 months, history
charts, import history, decision journal FTS search.
**Done when:** historical views reproduce stored snapshots and scorecard math is tested.

### M9 — Polish and hardening
Onboarding, every empty/error/loading state, motion and accessibility passes, mobile
layout, backup/restore, optional password gate, security docs, Playwright flows, docs,
fresh-clone verification.
**Done when:** documented checks and e2e suite are green, and both demo and real modes have
been exercised.

## Key risks and mitigations

| Risk | Mitigation |
|---|---|
| Yahoo Finance is unofficial and can throttle or break | Provider interface, cache-first reads, bounded retries, visible staleness, fake provider, documented alternative. |
| Nordnet export columns vary and no real fixture was supplied | Do not certify a fixed Nordnet profile. Detect and map columns visually; persist/reuse mappings. Include an experimental preset from public column names only. |
| Fundamental fields inconsistent across tickers | Preserve raw payloads, show confidence/`INSUFFICIENT_DATA`, never fabricate missing inputs. |
| Norwegian tax parameters change yearly | Editable per-year table, source/date metadata, safe estimates and caveats. 2026 shielding is provisional because it is only published in January 2027. |
| LLM invents a number | Typed tool-output ledger; post-generation numeric grounding check; eval suite; system prompt. |
| SQLite FTS5 unavailable in an exotic build | Detect on startup and degrade journal search to `LIKE` while showing a capability warning. |
| Scope pressure reduces polish | Milestone gates; domain tests first; all pages consume a coherent design system rather than bespoke styling. |

## Acceptance commands

```text
make dev        # API + web on localhost
make test       # Python unit/integration tests + web unit tests
make lint       # ruff, mypy, tsc, eslint, generated-client check
make seed       # deterministic, labelled demo data
make build      # production web build + API import check
make e2e        # Playwright flows
make test-ai    # mocked AI evals; live evals when a key is present
```

See `docs/ASSUMPTIONS.md` for decisions made without user input and
`docs/METHODOLOGY.md` for every formula and rule.


## Implementation status — 2026-11-26

All milestones in this plan were implemented and verified locally on 2026-11-26:
foundation, import/portfolio, market data/FX/metrics, health/allocation, tax/discover,
projections, grounded assistant plus evals, history/scorecard, and polish/security.
The final verification used Python 3.12, an optimized Next production build, Python unit
and API tests, Vitest, and Playwright end-to-end. Provider constraints and scope boundaries
are recorded in `KNOWN_LIMITATIONS.md`.
