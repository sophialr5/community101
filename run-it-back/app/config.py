"""App settings, read from environment variables or a local .env file."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Run It Back"
    app_base_url: str = "http://localhost:8000"
    # Times people type and see are in the club's time zone (NYC for the pilot).
    app_timezone: str = "America/New_York"

    # Empty until a Supabase project exists, so the app and tests still start without one.
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_secret_key: str = ""

    # "mock" keeps everything in memory, "supabase" uses the real project, and
    # "auto" picks Supabase when its keys are set, the mock otherwise.
    data_backend: Literal["auto", "mock", "supabase"] = "auto"

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_publishable_key)

    @property
    def use_mock_backend(self) -> bool:
        if self.data_backend == "auto":
            return not self.supabase_configured
        return self.data_backend == "mock"

    @property
    def secure_cookies(self) -> bool:
        """Only send sign-in cookies over HTTPS once the app is on a real domain."""
        return self.app_base_url.startswith("https://")


@lru_cache
def get_settings() -> Settings:
    return Settings()
