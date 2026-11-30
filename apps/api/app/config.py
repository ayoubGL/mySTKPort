"""Application configuration. Secrets are read from the environment only."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]
DATA_DIR = ROOT_DIR / "data"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_env: str = "development"
    app_name: str = "Dividend Compass"
    app_version: str = "0.1.0"
    demo_mode: bool = False
    app_password: str = ""
    log_level: str = "INFO"

    api_host: str = "127.0.0.1"
    api_port: int = 8000
    web_origin: str = "http://127.0.0.1:3000"

    database_url: str = ""
    auto_migrate: bool = True
    backup_keep: int = 7

    market_data_provider: str = "yahoo"
    fx_provider: str = "norges_bank"
    http_timeout_seconds: float = 20.0
    refresh_hour: int = 7
    refresh_minute: int = 10

    anthropic_api_key: str = ""
    llm_model: str = "claude-opus-5"
    demo_assistant: bool = True

    # ANTHROPIC_API_KEY may also hold an OpenRouter key (sk-or-...); the advisor note then
    # goes through OpenRouter with this model instead of calling Anthropic.
    openrouter_model: str = "deepseek/deepseek-v4.1-flash"

    @property
    def effective_database_url(self) -> str:
        if self.database_url:
            if self.database_url.startswith("sqlite:///"):
                raw = self.database_url.removeprefix("sqlite:///")
                path = Path(raw)
                if not path.is_absolute():
                    path = (ROOT_DIR / path).resolve()
                return f"sqlite:///{path}"
            return self.database_url
        return f"sqlite:///{DATA_DIR / 'dividend_compass.db'}"

    @property
    def is_test(self) -> bool:
        return self.app_env == "test"

    @property
    def openrouter_configured(self) -> bool:
        return self.anthropic_api_key.strip().startswith("sk-or-")

    @property
    def llm_configured(self) -> bool:
        """An Anthropic key is set (an OpenRouter key in the same slot does not count)."""
        key = self.anthropic_api_key.strip()
        return bool(key) and not key.startswith("sk-or-")

    @property
    def timezone(self) -> str:
        return "Europe/Oslo"


@lru_cache
def get_settings() -> Settings:
    return Settings()
