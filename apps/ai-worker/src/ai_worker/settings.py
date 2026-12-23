"""Worker settings from the environment (Pydantic, CLAUDE.md coding rules)."""

from typing import Literal

from pydantic import Field, PostgresDsn, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # env_ignore_empty: `KEY=` in .env.example means "not set" (e.g. WORKER_METRICS_PORT=).
    model_config = SettingsConfigDict(
        env_file=None, extra="ignore", frozen=True, env_ignore_empty=True
    )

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
    # Shopper photos and try-on results only (CLAUDE.md rule 7, M1.9).
    s3_bucket_shopper: str = Field(default="shopper-private", alias="S3_BUCKET_SHOPPER")
    # Seconds between polls of an empty queue.
    # ADR 0045: "media" claims only MEDIA_PROCESS (no AI call at all), so it starts in production
    # while routing or QC is PROVISIONAL; "all" (the default) keeps the ADR 0014 start check.
    # ADR 0045 media; ADR 0061 media_stylist: media jobs plus the stylist expert (STYLIST_PARSE).
    scope: Literal["all", "media", "media_stylist"] = Field(default="all", alias="WORKER_SCOPE")
    # ADR 0074: a media_stylist worker also claims STUDIO_DRESS, with routing.studio.yaml only.
    studio_dress: bool = Field(default=False, alias="WORKER_STUDIO_DRESS")
    # ADR 0082: and STUDIO_RESTYLE («تغییر ژست و پس‌زمینه»), from the same file.
    studio_restyle: bool = Field(default=False, alias="WORKER_STUDIO_RESTYLE")
    # ADR 0084: STUDIO_RACK («چیدمان روی رگال»), and the virtual photoshoot (PHOTOSHOOT_SHOT with
    # IDENTITY_PACK_CREATE, the brand model it needs), from the same file.
    studio_rack: bool = Field(default=False, alias="WORKER_STUDIO_RACK")
    photoshoot: bool = Field(default=False, alias="WORKER_PHOTOSHOOT")
    # ADR 0080: the dollar-rate job reads bonbast.com every WORKER_FX_INTERVAL_HOURS (6 by owner
    # request) for the SUPER_ADMIN cost report. None = on with a real provider, off with the fake
    # one (tests never go online).
    fx_refresh: bool | None = Field(default=None, alias="WORKER_FX_REFRESH")
    fx_interval_hours: float = Field(default=6, ge=1, le=24, alias="WORKER_FX_INTERVAL_HOURS")

    @property
    def fx_refresh_on(self) -> bool:
        if self.fx_refresh is not None:
            return self.fx_refresh
        return not self.fake_provider and self.node_env != "test"

    poll_interval: float = Field(default=1.0, gt=0, alias="WORKER_POLL_INTERVAL")
    # Job lock (docs/01 §4: 10 minutes), heartbeat and shutdown grace (M1.5; Decision Q97).
    lock_seconds: int = Field(default=600, ge=1, alias="WORKER_LOCK_SECONDS")
    heartbeat_seconds: float = Field(default=60, gt=0, alias="WORKER_HEARTBEAT_SECONDS")
    shutdown_grace_seconds: float = Field(default=30, ge=0, alias="WORKER_SHUTDOWN_GRACE_SECONDS")
    # Prometheus metrics port; unset = no metrics endpoint.
    metrics_port: int | None = Field(default=None, ge=1, le=65535, alias="WORKER_METRICS_PORT")
    # Model Router (docs/03 §1). Keys only from the environment.
    openrouter_api_key: str = Field(default="", alias="OPENROUTER_API_KEY")
    paid_fallback: bool = Field(default=False, alias="APINEX_PAID_FALLBACK")
    demo_mode: bool = Field(default=False, alias="DEMO_MODE")
    apinex_api_key: str = Field(default="", alias="APINEX_API_KEY")
    # M4.1: the domestic GPU inference server (providers.yaml local_gpu; URL in LOCAL_GPU_URL).
    local_gpu_api_key: str = Field(default="", alias="LOCAL_GPU_API_KEY")
    ai_config_dir: str | None = Field(default=None, alias="AI_CONFIG_DIR")
    # workerVersion of GenerationTrace (git sha of the deployed code).
    git_sha: str = Field(default="dev", alias="GIT_SHA")
    # Local model files (config/local_models.yaml, scripts/fetch_models.py; ADR 0021).
    local_models_dir: str | None = Field(default=None, alias="LOCAL_MODELS_DIR")
    # Image embeddings for visual search (M2.2): siglip = the model files (required), fake =
    # FakeEmbedder (tests), off = visual search off, auto = siglip when its file is present, else
    # fake when FAKE_PROVIDER is on, else off.
    embedding_backend: Literal["auto", "siglip", "fake", "off"] = Field(
        default="auto", alias="EMBEDDING_BACKEND"
    )
    # Speech to text for voice search (ADR 0086), with the same values: tinyasr = its library and
    # model files (required), fake, off, auto.
    speech_backend: Literal["auto", "tinyasr", "fake", "off"] = Field(
        default="auto", alias="SPEECH_BACKEND"
    )
    # Product images embedded per idle loop turn.
    embedding_batch: int = Field(default=8, ge=1, le=64, alias="EMBEDDING_BATCH")

    @property
    def api_keys(self) -> dict[str, str]:
        return {
            "OPENROUTER_API_KEY": self.openrouter_api_key,
            "APINEX_API_KEY": self.apinex_api_key,
            "LOCAL_GPU_API_KEY": self.local_gpu_api_key,
        }

    @model_validator(mode="after")
    def _no_fake_provider_in_production(self) -> "Settings":
        if self.node_env == "production" and self.fake_provider:
            raise ValueError("FAKE_PROVIDER must be off when NODE_ENV=production")
        if self.node_env == "production" and self.embedding_backend == "fake":
            raise ValueError("EMBEDDING_BACKEND=fake is not allowed when NODE_ENV=production")
        if self.node_env == "production" and self.speech_backend == "fake":
            raise ValueError("SPEECH_BACKEND=fake is not allowed when NODE_ENV=production")
        if self.heartbeat_seconds >= self.lock_seconds:
            raise ValueError("WORKER_HEARTBEAT_SECONDS must be shorter than WORKER_LOCK_SECONDS")
        return self


def load_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # values come from the environment
