"""Worker settings from the environment (Pydantic, CLAUDE.md coding rules)."""

from typing import Literal

from pydantic import Field, PostgresDsn, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=None, extra="ignore", frozen=True)

    node_env: Literal["development", "test", "production"] = Field(
        default="development", alias="NODE_ENV"
    )
    database_url: PostgresDsn = Field(alias="DATABASE_URL")
    # Tests and local development never reach a real AI provider (CLAUDE.md, tests).
    fake_provider: bool = Field(default=True, alias="FAKE_PROVIDER")

    @model_validator(mode="after")
    def _no_fake_provider_in_production(self) -> "Settings":
        if self.node_env == "production" and self.fake_provider:
            raise ValueError("FAKE_PROVIDER must be off when NODE_ENV=production")
        return self


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
