SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help setup dev api web test test-api test-web test-ai lint format typecheck seed migrate migration build e2e clean backup

help: ## Show available commands
	@awk 'BEGIN {FS = ":.*##"; printf "\nDividend Compass\n\n"} /^[a-zA-Z_-]+:.*?##/ { printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@printf "\n"

setup: ## Install dependencies, create .env, migrate and seed demo data
	@bash scripts/setup.sh

dev: ## Run the API and web app together
	@bash scripts/dev.sh

api: ## Run only the API
	cd apps/api && uv run alembic upgrade head && uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

web: ## Run only the web app
	cd apps/web && npm run dev

test: test-api test-web ## Run all unit and integration tests

test-api: ## Run Python tests
	cd apps/api && uv run pytest

test-web: ## Run web unit tests
	cd apps/web && npm run test -- --run

test-ai: ## Run mock AI evals (live evals only when a key is present)
	cd apps/api && uv run pytest tests/ai -m ai -v

lint: ## Run all linters and generated-client checks
	cd apps/api && uv run ruff check .
	cd apps/api && uv run ruff format --check .
	cd apps/web && npm run lint
	cd apps/web && npm run typecheck

format: ## Format Python and TypeScript
	cd apps/api && uv run ruff format .
	cd apps/api && uv run ruff check --fix .
	cd apps/web && npm run format

typecheck: ## Strict type checks
	cd apps/api && uv run mypy app
	cd apps/web && npm run typecheck

seed: ## Reset the database to the clearly labelled demo portfolio
	cd apps/api && uv run python -m app.cli seed --reset --confirm

migrate: ## Apply database migrations
	cd apps/api && uv run alembic upgrade head

migration: ## Create a migration (make migration m="description")
	cd apps/api && uv run alembic revision --autogenerate -m "$(m)"

build: ## Build the web app and verify the API imports
	cd apps/api && uv run python -c "import app.main"
	cd apps/web && npm run build

e2e: ## Run Playwright end-to-end tests
	cd apps/web && npm run e2e

backup: ## Create a database backup now
	cd apps/api && uv run python -m app.cli backup

clean: ## Remove build artifacts (keeps the database)
	rm -rf apps/api/.pytest_cache apps/api/.mypy_cache apps/api/.ruff_cache apps/web/.next apps/web/coverage
