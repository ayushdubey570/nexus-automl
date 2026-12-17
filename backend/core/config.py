"""Central configuration for the Nexus AutoML backend.

All values are read from environment variables (optionally via ``backend/.env``)
so the service stays deployable without code changes.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Fixed interactive search window for the FLAML time budget (seconds).
# The frontend slider and the API clamp share this window, so a stale value
# in backend/.env (for example an old FLAML_MAX_TIME_BUDGET=30) cannot cap it.
MIN_TIME_BUDGET_SECONDS = 5.0
MAX_TIME_BUDGET_SECONDS = 120.0


class Settings(BaseSettings):
    """Runtime settings loaded from the environment / .env file."""

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- LLM credentials -------------------------------------------------
    google_api_key: str = ""
    # Fast model for the dashboard generator, stronger model for reasoning.
    gemini_model: str = "gemini-2.5-flash"
    gemini_reasoning_model: str = "gemini-2.5-pro"
    llm_temperature: float = 0.2
    llm_timeout_seconds: int = 90
    # Gemini 2.5 counts thinking tokens in this budget; a full Streamlit app
    # needs plenty of room so the source is not cut off mid-file.
    llm_max_output_tokens: int = 16384

    # --- HTTP ------------------------------------------------------------
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    max_upload_mb: int = 50

    # --- Pipeline --------------------------------------------------------
    flaml_time_budget: float = Field(default=30.0, ge=3.0, le=120.0)
    test_size: float = 0.25
    random_state: int = 42

    # --- Filesystem ------------------------------------------------------
    workspace_dir: Path = BACKEND_DIR / "workspace"

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [item.strip() for item in self.cors_origins.split(",")]
        return [origin for origin in origins if origin]

    @property
    def raw_data_dir(self) -> Path:
        return self.workspace_dir / "raw_data"

    @property
    def clean_data_dir(self) -> Path:
        return self.workspace_dir / "clean_data"

    @property
    def generated_apps_dir(self) -> Path:
        return self.workspace_dir / "generated_apps"

    @property
    def results_dir(self) -> Path:
        return self.workspace_dir / "results"

    @property
    def logs_dir(self) -> Path:
        return self.workspace_dir / "logs"

    def all_workspace_dirs(self) -> List[Path]:
        return [
            self.raw_data_dir,
            self.clean_data_dir,
            self.generated_apps_dir,
            self.results_dir,
            self.logs_dir,
        ]

    def clamp_time_budget(self, value: float | None) -> float:
        """Keep interactive FLAML searches inside a responsive window."""
        if value is None:
            return float(self.flaml_time_budget)
        try:
            budget = float(value)
        except (TypeError, ValueError):
            return float(self.flaml_time_budget)
        return max(MIN_TIME_BUDGET_SECONDS, min(MAX_TIME_BUDGET_SECONDS, budget))


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
