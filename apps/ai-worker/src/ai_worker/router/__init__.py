"""Model Router package (docs/03 §1). Public surface for the worker and tools/benchmark.

Imports nothing from the job queue, the database driver or object storage (ADR 0014)."""

from collections.abc import Mapping
from pathlib import Path
from typing import Any

import httpx

from ai_worker.router.adapters.anthropic_messages import AnthropicMessagesAdapter
from ai_worker.router.adapters.base import HttpAdapter
from ai_worker.router.adapters.local_onnx import LocalOnnxAdapter
from ai_worker.router.adapters.openai_chat import OpenAIChatAdapter
from ai_worker.router.adapters.openai_images import OpenAIImagesAdapter
from ai_worker.router.adapters.openrouter_images import OpenRouterImagesAdapter
from ai_worker.router.config import (
    DEFAULT_CONFIG_DIR,
    ConfigError,
    ProviderConfig,
    RouterConfig,
    load_router_config,
)
from ai_worker.router.fake import FakeAdapter
from ai_worker.router.router import (
    Adapter,
    Attempt,
    FreeQuota,
    Router,
    RouterOutcome,
    job_key_hash,
    resolver,
)
from ai_worker.router.types import (
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    RefImage,
    Route,
)

__all__ = [
    "DEFAULT_CONFIG_DIR",
    "AdapterError",
    "Attempt",
    "ConfigError",
    "ErrorKind",
    "FakeAdapter",
    "FreeQuota",
    "GenerationRequest",
    "GenerationResult",
    "LocalOnnxAdapter",
    "ProviderConfig",
    "RefImage",
    "Route",
    "Router",
    "RouterConfig",
    "RouterOutcome",
    "build_router",
    "job_key_hash",
    "load_router_config",
]

_PROTOCOLS: dict[str, type[HttpAdapter]] = {
    "openrouter_images": OpenRouterImagesAdapter,
    "openai_images": OpenAIImagesAdapter,
    "openai_chat": OpenAIChatAdapter,
    "anthropic_messages": AnthropicMessagesAdapter,
}


def build_router(
    config: RouterConfig,
    *,
    fake: bool,
    api_keys: Mapping[str, str] | None = None,
    client: httpx.Client | None = None,
    fake_adapter: FakeAdapter | None = None,
    local: LocalOnnxAdapter | None = None,
    **router_kwargs: Any,
) -> Router:
    """Router with one adapter per (provider, protocol).

    fake=True: every provider route goes to `fake_adapter` (FakeAdapter.from_env by default);
    the provider identity is kept, so allows_personal_images still applies. Local routes stay
    unavailable unless `local` has the model (Decision Q36).
    """
    adapters: dict[tuple[str, str | None], Adapter] = {}
    shared_fake = fake_adapter or (FakeAdapter.from_env("fake") if fake else None)
    http = client or httpx.Client()
    for name, provider in config.providers.items():
        for protocol in provider.protocols:
            if shared_fake is not None:
                adapters[(name, protocol)] = shared_fake
                continue
            cls = _PROTOCOLS.get(protocol)
            key = (api_keys or {}).get(provider.api_key_env, "")
            if cls is None or not key:
                continue  # no adapter for this protocol, or no key: route unavailable
            adapters[(name, protocol)] = cls(name, provider, key, http)
    adapters[("local", None)] = local or LocalOnnxAdapter()
    return Router(config, resolver(adapters), **router_kwargs)


def config_dir(path: str | Path | None) -> Path:
    return Path(path) if path else DEFAULT_CONFIG_DIR
