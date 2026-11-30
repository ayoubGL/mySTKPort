# Changelog

All notable changes are recorded here. Versions follow semantic versioning while the
project is pre-1.0.

## [0.1.0] — 2026-11-26

Initial complete local product build.

### Added

- Local-first FastAPI + Next.js workspace with a premium responsive design system and
  dark/light themes.
- SQLite WAL database with decimal-string money columns, Alembic migrations and FTS5.
- Nordnet-oriented CSV/XLSX import with encoding/delimiter/decimal/date/header detection,
  visual mapping, preview, instrument resolution, SHA-256 and row-fingerprint dedupe,
  two-phase commit, batch undo, and saved mapping profiles.
- Manual transaction entry, position/cash reconstruction, event and monthly snapshots.
- Portfolio summary with XIRR, TWR, income-by-month, exposures, HHI, concentration alerts,
  benchmark context, tax estimates and data-freshness reporting.
- Market-data abstraction with Yahoo Finance (unofficial) and Norges Bank FX providers,
  bounded retries, caching, freshness handling, and graceful degradation. Fake providers
  support offline demos.
- Explainable sector-aware dividend-health scoring with confidence, flags, variable-payer
  policy, red-flag exclusion, and component-level explanations.
- Deterministic whole-share monthly allocation engine with hard caps, fee schedule,
  objective scoring, ranked alternatives, rules fired, exclusions, fee drag, before/after
  metrics and “what would change it”.
- Dividend calendar, tax estimates with sourced/dated parameter tables, discover/watchlist
  scoring, what-if sandbox, income projections, fan charts, goals, and goal probability.
- History: time travel over reconstructed or stored snapshots, 3/6/12-month suggestion
  outcome scorecard, decision journal, pinned rules, and import history.
- Optional grounded assistant: Anthropic Claude streaming tool loop, inspectable context
  drawer, sentence-level numeric grounding guard, citations, conversation summaries,
  monthly review, stop/regenerate, and a page-aware side panel.
- 37 offline AI evals plus deterministic domain/API/import tests, Vitest unit tests and a
  Playwright e2e suite.
- Settings and first-run onboarding: account type, budget, guardrails, broker fees, tax
  parameters, benchmark, providers, assistant controls, appearance and local backups.
- Optional local app password, dated backups with guarded restore, daily scheduled refresh
  and monthly snapshot jobs.

### Fixed

- Overselling more shares than held no longer credits cash for the unsold portion.
- Agent/import handling for Norwegian `Ø/æ/å` headers and values.
- Numeric grounding keeps inferred percentages, rounded amounts and dates honest.
- Demo snapshots now include health summaries and concentration fields.
