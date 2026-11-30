#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Created .env from .env.example (demo mode is on)."
fi

echo "→ Installing Python dependencies"
(cd apps/api && uv sync)

echo "→ Installing web dependencies"
(cd apps/web && npm install)

echo "→ Running migrations"
(cd apps/api && uv run alembic upgrade head)

echo "→ Seeding demo portfolio"
(cd apps/api && uv run python -m app.cli seed --if-empty)

echo ""
echo "Ready. Run: make dev"
echo "Open http://127.0.0.1:3000"
