# Dividend Compass

A private, local-first dividend portfolio companion for a Norwegian investor who uses
Nordnet. It is **read-only and advisory**: it never connects to a broker account, never
asks for BankID or passwords, and never places an order.

Numbers come from deterministic code. The optional assistant explains only tool-returned
facts, shows its exact outbound context, and refuses price targets. Projections are
scenarios, never forecasts.

## What is here

- **Portfolio** — holdings, exact cost basis, XIRR/TWR, concentration, currency and sector
  exposure, dividends and tax context.
- **This month** — a deterministic whole-share allocation engine with hard caps, fee drag,
  ranked alternatives, rules fired, exclusions and “what would change it”.
- **Imports** — CSV/XLSX detection (encoding, delimiter, decimal mark, date format,
  headers), visual mapping, row preview, instrument resolution, fingerprint dedupe,
  batch commit and undo. Manual transactions use the same rebuild path.
- **Dividend health** — explainable, sector-aware scoring with confidence, flags and a
  variable-payer policy; red flags are never funded.
- **Discover** — watchlist scoring against sector gaps, concentration and health.
- **Projections** — income scenarios, seeded Monte Carlo fan charts, goal probability and
  required contribution; all labelled scenario/not a forecast.
- **History** — snapshots, time travel reconstructed from transactions, an outcome
  scorecard (3/6/12 months vs cash and benchmark), decision journal and pinned rules.
- **Assistant** — optional Anthropic Claude or an explicit deterministic demo coach;
  typed local tools, streaming, citations, per-answer context drawer, numeric grounding
  guard, conversation summaries and a mock eval suite.
- **Settings / onboarding / operations** — account type and budget, guardrails, fee
  schedule, sourced tax parameters, benchmark, providers, backups/restore, optional local
  app password, and scheduled data refresh/monthly snapshots.

## Stack

Python 3.12 · FastAPI · Pydantic v2 · SQLAlchemy 2 · Alembic · SQLite WAL + FTS5 ·
pandas/numpy · APScheduler · Anthropic Python SDK.

Next.js 16 App Router · React 19 · TypeScript strict · Tailwind CSS v4 · TanStack Query ·
Recharts · Radix · Motion.

All ledger math uses `Decimal`; SQLite money/rates are stored as canonical decimal strings.
The web client is generated from the FastAPI OpenAPI schema.

## Quick start

Prerequisites: Node 22+, Python 3.12 via [`uv`](https://docs.astral.sh/uv/), and a Chromium
browser only if you run end-to-end tests.

```bash
make setup       # installs deps, creates .env, migrates, seeds the clearly labelled demo
make dev         # API 127.0.0.1:8000 + web 127.0.0.1:3000
```

Open <http://127.0.0.1:3000>. The default `.env` has `DEMO_MODE=true`, so every figure is
fictional sample data and the interface says so.

For a real empty workspace, set `DEMO_MODE=false` and remove the seeded database (or start
with a fresh `DATABASE_URL`), then complete onboarding. Do not import demo data into real
records.

### Optional assistant

Leave `ANTHROPIC_API_KEY` blank to keep the app fully offline. In demo mode the
deterministic “Demo coach” is available without a key; it is **not** a language model and
the UI labels it as such. To use the live assistant, set in `.env`:

```dotenv
ANTHROPIC_API_KEY=sk-ant-...
LLM_MODEL=claude-opus-5
```

The model is configurable. The API is the only process that reads secrets; the key is never
written to SQLite or returned to the browser. With the live model, every number in prose is
checked against tool output/local context before it reaches the browser.

### Optional local password

When exposing the app beyond loopback, set `APP_PASSWORD` in `.env`. The browser unlock
screen exchanges it once for a derived session token; the password itself is never stored
or returned. This is a small local gate, not a substitute for TLS, an authenticated proxy,
or full user management. Loopback is the safe default.

## Commands

```bash
make dev        # run API and web together
make test       # Python + Vitest
make test-ai    # mocked AI evals (offline; no live model calls)
make e2e        # Playwright; starts/reuses local servers
make lint       # ruff + mypy + ESLint + TypeScript
make typecheck  # mypy + tsc
make build      # Next production build + API import check
make seed       # reset the database to the labelled demo
make backup     # local SQLite backup now
make clean
```

End-to-end tests assume demo mode. They create and undo an import, exercise onboarding,
the plan, what-if and the assistant. The import batch is undone and onboarding is completed
again; assistant conversations and the import batch remain in demo history. Run `make seed`
afterward for a clean demo. The Playwright config starts/reuses the API on
`127.0.0.1:8000` and web on `127.0.0.1:3000`.

## Configuration

Copy `.env.example` to `.env`. All secrets live there only.

| Variable | Meaning |
|---|---|
| `DEMO_MODE` | Seed/label a fictional demo portfolio. Keep **false** for real use. |
| `DATABASE_URL` | Optional SQLite URL; relative paths resolve from the repo's `data/` directory. |
| `APP_PASSWORD` | Optional local app-password gate for non-loopback use. |
| `MARKET_DATA_PROVIDER` | `yahoo` (default) or `fake` (offline). |
| `FX_PROVIDER` | `norges_bank` (default) or `fake`. |
| `ANTHROPIC_API_KEY` | Optional; blank keeps the assistant offline/demo-only. |
| `LLM_MODEL` | Defaults to `claude-opus-5`. |
| `NEXT_PUBLIC_API_URL` | Web client's API base; default `http://127.0.0.1:8000/api`. |
| `BACKUP_KEEP` | Local backup retention count. |

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Methodology & formulas](docs/METHODOLOGY.md)
- [Data sources and freshness](docs/DATA_SOURCES.md)
- [Security and privacy](docs/SECURITY.md)
- [Assumptions](docs/ASSUMPTIONS.md)
- [Build plan](docs/PLAN.md)
- [Known limitations](docs/KNOWN_LIMITATIONS.md)
- [Changelog](CHANGELOG.md)

## Safety and scope

- No broker integration, order placement, credential collection, or authenticated scraping.
- No price predictions, price targets, or “will go up” claims; projections are scenarios.
- Tax outputs are simplified informational estimates with sourced, dated parameters.
- Market data may be stale or missing. Freshness and provider warnings are shown instead of
  filling gaps.
- The assistant cannot act on the portfolio; it can only call read-only, deterministic local
  tools. The one write it can cause is the existing idempotent monthly suggestion record when
  asked for the plan, which is disclosed in the tool description.

This project is not financial, legal, or tax advice.
