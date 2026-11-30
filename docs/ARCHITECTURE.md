# Architecture

Dividend Compass is a two-process local application. The API owns data, math and optional
model calls. The Next.js app owns presentation and never reads secrets.

```text
Browser (127.0.0.1:3000)
        │ typed fetch / SSE
        ▼
FastAPI (127.0.0.1:8000) ──► SQLite WAL + FTS5 (data/)
        │
        ├── deterministic domain services (Decimal)
        ├── public market data + Norges Bank FX
        ├── optional Anthropic Messages API (tool loop, streaming)
        └── scheduler: weekday refresh + monthly snapshot

Next.js ──build time──► OpenAPI schema ──► openapi-typescript → packages/shared/api.ts
```

## Layers

- **`app/domain`** — pure functions and dataclasses: money, positions, returns, metrics,
  fees, dividend health, tax, allocation and projections. No I/O; this is where all
  financial mathematics lives and is tested.
- **`app/importers`** — in-memory decoding/detection/mapping/normalization. Spreadsheet
  formulas are never evaluated.
- **`app/services`** — ORM-backed orchestration for portfolio reconstruction, imports,
  plans, health, reports, tax, projections, history, snapshots, journal and demo seeding.
- **`app/adapters`** — market data and FX providers behind interfaces; fake providers make
  offline review possible.
- **`app/api/routes`** — typed HTTP contracts dependency-injected with a SQLAlchemy session.
- **`app/ai`** — provider abstraction, context assembly, typed tools, numeric guard,
  orchestrator and a deterministic demo coach. The Anthropic SDK is imported only by the
  provider module.
- **`apps/web`** — App Router pages and client components. TanStack Query owns server state;
  generated types keep the wire contract honest.

## Data model (main tables)

- `accounts`, `instruments`, `instrument_aliases`
- `transactions` (exact decimal strings; foreign-currency rates captured per row)
- `prices`, `fx_rates`, `dividends`, `fundamentals_snapshots`
- `positions` (derived cache) and `portfolio_snapshots` (event/monthly, with payload/metrics)
- `health_scores` (snapshot per instrument, explainable components and inputs)
- `suggestions` (plan payload, inputs, ranked alternatives, followed status, cached outcome)
- `decisions_journal`, `pinned_facts`
- `conversations`, `messages` (tool traces, citations, token usage, inspected context),
  `conversation_summaries`
- `settings`, `import_batches`, `import_profiles`, `watchlist_items`, `goals`,
  `simulation_runs`, `provider_status`

Money and rates are stored as canonical decimal strings and converted to `Decimal` on read.
The API serializes money/rates as JSON strings to avoid float and ambiguous TS types.

## Import path

1. Decode with BOM/UTF-8/UTF-16/CP1252 fallback.
2. Detect delimiter, header row, decimal separator and date format from samples.
3. Auto-map columns by bilingual aliases; the user can remap visually.
4. Normalize dates, signed amounts, types, ISIN/ticker/name, fees, FX and warnings.
5. Preview every row; duplicate fingerprints and broker-reference conflicts are surfaced.
6. Resolve unknown instruments against local aliases or create one explicitly.
7. Commit all-or-nothing into one account, then rebuild positions and an event snapshot.
8. Undo removes only that batch's transactions/dividends and rebuilds again.

## Monthly allocation

The engine receives cash/budget, current holdings, candidates, constraints and a fee
schedule. It builds single-name, split and cash actions, rejects actions that breach hard
caps or use unfundable health, scores the survivors with a documented objective, returns the
best action plus ranked alternatives and exclusions. Holds cash (score 0) win when every
trade is worse after costs. See [METHODOLOGY.md](METHODOLOGY.md).

## Assistant path

1. The browser sends a message plus a page hint.
2. The API builds a bounded local context: static system prompt, current settings/pinned
   facts, latest snapshot, relevant FTS journal notes, recent messages, and conversation
   summaries.
3. A manual Anthropic streaming tool loop runs typed local tools. Each tool returns
   `data`, `source` and `as_of`; no tool can order, scrape or access credentials.
4. Every model text delta is buffered at sentence boundaries and every numeric token is
   checked against tool results, user input and trusted local context. Unsupported tokens
   are replaced by `[unverified]` before they leave the process.
5. The final message, citations, tool traces, token usage and the exact context snapshot are
   persisted locally. The UI can inspect the snapshot before or after sending.
6. With no API key, demo mode can use a deterministic coach that templates from the same
   tools and is explicitly labelled “not AI”. Live model output is never presented as a
   tool result; traces are separate.

## History and scorecard

Stored snapshots are authoritative records. Time travel reconstructs positions/cash from
transactions with prices and FX available on or before the requested date. Missing data is
shown, not interpolated. Plan outcomes are hypothetical: recorded purchase prices, held
until the 3/6/12-month target, price plus gross recorded dividends, before tax and without
reinvestment, compared with cash (0%) and the configured benchmark.

## Operations

- Startup applies Alembic migrations, ensures FTS triggers and, only in demo mode, seeds an
  empty database.
- A background scheduler runs a weekday public-data refresh and a monthly snapshot when not
  in demo/test mode; failures are logged and never block the API.
- Local backups use SQLite's backup API. Restore validates integrity and expected tables,
  creates a pre-restore safety copy, disposes pooled connections, replaces the file and asks
  the UI to reload. Backups are not encrypted.
- `APP_PASSWORD` enables a loopback-friendly optional token gate; the token is derived with
  HMAC from the env password. This is not a replacement for TLS or a reverse proxy.
