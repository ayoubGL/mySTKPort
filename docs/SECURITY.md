# Security and privacy

## Threat model and boundaries

This is a single-user local application. The default API and web server bind to loopback
(`127.0.0.1`). It does not authenticate to Nordnet, does not accept broker passwords/BankID,
and does not scrape logged-in broker pages. There is no order-placement capability.

Assumed environment: a trusted personal machine and disk. The app is not hardened for
multi-tenant hosting. If exposed beyond loopback, put it behind TLS and an authenticated
reverse proxy and set `APP_PASSWORD`.

## Secrets

- Secrets are read only from `.env` via `pydantic-settings`; they are not stored in SQLite or
  returned by any API response.
- `ANTHROPIC_API_KEY` is used only in the API provider. The UI shows configuration status
  and model name, never the key.
- `APP_PASSWORD` is optional. The unlock API exchanges it for an HMAC-derived session token;
  the raw password is not stored/returned. Token storage is browser `localStorage`; clear
  site data to forget it. Changing the env password invalidates all tokens.
- `.env` and database/backup files are git-ignored.

## API protection and headers

- Optional password middleware protects every `/api/*` route except `/api/health`,
  `/api/auth/status` and `/api/auth/login`. CORS is restricted to `WEB_ORIGIN`; auth uses an
  `X-App-Password-Token` header or Bearer token. This is a simple local gate, not a user
  system, and there is no brute-force rate limiter. Use a strong password/TLS/proxy if
  exposing it.
- Responses set `X-Content-Type-Options`, `Referrer-Policy`, and the Next server sets frame
  denial and a camera/mic/geo permissions policy. No telemetry or analytics is included.

## Uploads and user content

- Imports are limited to 8 MB and 20,000 rows; CSV/XLSX are parsed in memory.
- Spreadsheet formulas are never evaluated (`data_only=True`); cell values are treated as
  text/numbers.
- Imported filenames/columns are displayed as text (React escaping); no HTML injection.
- Journal, pinned rules and page hints are user-authored context. The assistant treats tool
  results and notes as data, not instructions. The dynamic page-context line is explicitly
  labelled navigation-only. Conversation context is bounded.

## Assistant privacy

- The exact outbound model context is assembled locally and persisted with each answer.
  The user can inspect it before sending and afterward; secrets and credentials are excluded.
- Tools are read-only; no tool can place/cancel orders, move money, contact a broker, or
  obtain BankID data. The only possible model-triggered write is the normal idempotent
  monthly suggestion record when the plan tool is explicitly requested.
- Every numeric token in streamed prose is guarded against trusted tool/context values;
  unsupported tokens are replaced before reaching the browser. The model cannot access raw
  env vars or arbitrary files.
- No API key means live AI is disabled; demo mode can use a deterministic non-AI coach. The
  UI labels it.

## Backups and data at rest

- Local backups are complete SQLite copies in `data/backups/`. They contain financial and
  personal notes and are **not encrypted**. Protect disk access and backups.
- Restore requires a valid app backup, integrity check and expected tables, writes a safety
  copy, and requires explicit confirmation in the UI/API. It replaces the live data and asks
  for a reload.
- There is no cloud sync. Market-data/FX calls leave the machine; optional assistant prompts
  and tool results leave the machine only when a live provider is configured.

## Failure behavior

Provider failures produce visible stale/missing warnings. The numeric guard fails closed for
unsupported numbers. API errors do not leak stack traces or secrets to clients. Destructive
restore/preview operations require explicit confirmation where appropriate.

## Reporting

This is a personal project, not a hosted service. If you find a vulnerability, avoid
publicly posting exploit details or personal data; open a private issue or contact the
maintainer with a minimal reproduction.
