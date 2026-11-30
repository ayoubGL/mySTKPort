#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Created .env from .env.example."
fi
[[ -d apps/web/node_modules ]] || (cd apps/web && npm install)
(cd apps/api && uv sync --quiet)
(cd apps/api && uv run alembic upgrade head)
(cd apps/api && uv run python -m app.cli seed --if-empty)

cleanup() {
  trap - INT TERM EXIT
  kill 0 2>/dev/null || true
}
trap cleanup INT TERM EXIT

(cd apps/api && uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000) &
(cd apps/web && npm run dev) &
wait
