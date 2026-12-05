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
    # S3-compatible storage (MinIO in development); uploads live in shop-private (docs/04 §3).
    s3_endpoint: str = Field(default="http://localhost:9000", alias="S3_ENDPOINT")
    s3_region: str = Field(default="us-east-1", alias="S3_REGION")
    s3_access_key: str = Field(default="", alias="S3_ACCESS_KEY")
    s3_secret_key: str = Field(default="", alias="S3_SECRET_KEY")
    s3_bucket_private: str = Field(default="shop-private", alias="S3_BUCKET_PRIVATE")
    # Published images of ACTIVE products (Decision Q73).
    s3_bucket_public: str = Field(default="public-media", alias="S3_BUCKET_PUBLIC")
    # Seconds between polls of an empty queue.
    poll_interval: float = Field(default=1.0, gt=0, alias="WORKER_POLL_INTERVAL")

    @model_validator(mode="after")
    def _no_fake_provider_in_production(self) -> "Settings":
        if self.node_env == "production" and self.fake_provider:
            raise ValueError("FAKE_PROVIDER must be off when NODE_ENV=production")
        return self


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
