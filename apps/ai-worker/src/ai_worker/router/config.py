"""providers.yaml + routing.yaml (docs/03 §1.1-1.2), merged with the admin overrides stored in
the `settings` table (Decision Q92). Pure: dicts and files in, validated config out."""

import hashlib
import json
import os
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ai_worker.router.types import ErrorKind, Route

DEFAULT_CONFIG_DIR = Path(__file__).resolve().parents[3] / "config"
ConfigStatus = Literal["PROVISIONAL", "APPROVED"]


class ConfigError(Exception):
    """Invalid or unusable configuration; `code` is stable (logs, tests)."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


class ProviderConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    base_url: str
    api_key_env: str
    protocols: tuple[str, ...]
    # Emergency switch (ADR 0011): false = no shopper photo ever goes to this provider.
    allows_personal_images: bool = True
    # Console kill switch (M1.11 settings): false = no route of this provider is ever called.
    enabled: bool = True
    # M4.1 (ADR 0036): the provider runs inside Iran (local GPU); with the setting
    # ai.personal_images.domestic_only only these receive a shopper photo.
    domestic: bool = False
    extra_headers: dict[str, str] = Field(default_factory=dict)
    image_endpoint: str | None = None


class FallbackPolicy(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    on: tuple[ErrorKind, ...]
    max_total_attempts: int = Field(ge=1, le=10)
    # A 429 whose Retry-After is at most this many seconds is retried once on the same route.
    rate_limit_max_wait_s: float = Field(default=5, ge=0, le=60)


class Experiment(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    split: dict[str, float]
    until: datetime | None = None

    @field_validator("split")
    @classmethod
    def _split(cls, v: dict[str, float]) -> dict[str, float]:
        if not v or any(not re.fullmatch(r"route_\d+", k) or w < 0 for k, w in v.items()):
            raise ValueError("split keys are route_<n> with non-negative weights")
        if abs(sum(v.values()) - 1) > 1e-6:
            raise ValueError("split weights must sum to 1")
        return v


class RoutingConfig(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    version: str
    status: ConfigStatus
    capabilities: dict[str, tuple[Route, ...]]
    fallback_policy: FallbackPolicy
    experiments: dict[str, Experiment] = Field(default_factory=dict)


class RouterConfig(BaseModel):
    """Effective configuration of one job: providers + routing after overrides."""

    model_config = ConfigDict(extra="forbid", frozen=True)
    providers: dict[str, ProviderConfig]
    routing: RoutingConfig

    @property
    def version(self) -> str:
        """routerConfigVersion of GenerationTrace: yaml version + hash of the effective config."""
        canonical = json.dumps(self.model_dump(mode="json"), sort_keys=True)
        return f"{self.routing.version}+{hashlib.sha256(canonical.encode()).hexdigest()[:12]}"

    def active_experiment(self, capability: str, now: datetime) -> Experiment | None:
        exp = self.routing.experiments.get(capability)
        if exp is None or (exp.until is not None and exp.until <= now):
            return None
        return exp


def _interpolate(value: str) -> str:
    """${VAR} in header values (e.g. HTTP-Referer: ${APP_PUBLIC_URL})."""
    return re.sub(r"\$\{(\w+)\}", lambda m: os.environ.get(m.group(1), ""), value)


def _read_yaml(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ConfigError("CONFIG_INVALID", f"{path.name} is not a mapping")
    return data


def load_router_config(
    config_dir: Path = DEFAULT_CONFIG_DIR,
    providers_override: dict[str, Any] | None = None,
    routing_override: dict[str, Any] | None = None,
    personal_images_domestic_only: bool = False,
    routing_file: str = "routing.yaml",
) -> RouterConfig:
    """Reads the yaml files and applies the `settings` overrides (Decision Q92):
    - `ai.providers.overrides`: per-provider field updates, e.g. {"openrouter":
      {"allows_personal_images": false}} or {"apinex": {"enabled": false}}.
    - `ai.routing.overrides`: {"capabilities": {cap: [routes]}, "status": ...}; a capability's
      route list is replaced as a whole. An override without "status" is PROVISIONAL.
    - `ai.personal_images.domestic_only` (M4.1): true turns the emergency switch off for every
      provider that is not `domestic`, so no shopper photo leaves the country.
    """
    raw_providers = _read_yaml(config_dir / "providers.yaml").get("providers", {})
    for name, update in (providers_override or {}).items():
        if name not in raw_providers or not isinstance(update, dict):
            raise ConfigError("CONFIG_INVALID", f"override for unknown provider {name}")
        raw_providers[name] = {**raw_providers[name], **update}
    for p in raw_providers.values():
        p["extra_headers"] = {
            k: _interpolate(str(v)) for k, v in p.get("extra_headers", {}).items()
        }
        p["base_url"] = _interpolate(str(p.get("base_url", "")))
        if personal_images_domestic_only and not p.get("domestic", False):
            p["allows_personal_images"] = False

    # ADR 0061: a scoped worker reads its own routing file (routing.stylist.yaml), apart from the
    # image routes; console overrides still apply to it.
    raw_routing = _read_yaml(config_dir / routing_file)
    if routing_override:
        caps = routing_override.get("capabilities") or {}
        raw_routing["capabilities"] = {**raw_routing.get("capabilities", {}), **caps}
        if "fallback_policy" in routing_override:
            raw_routing["fallback_policy"] = routing_override["fallback_policy"]
        if "experiments" in routing_override:
            raw_routing["experiments"] = routing_override["experiments"]
        raw_routing["status"] = routing_override.get("status", "PROVISIONAL")
        raw_routing["version"] = f"{raw_routing.get('version')}+override"
    try:
        config = RouterConfig(
            providers={k: ProviderConfig(**v) for k, v in raw_providers.items()},
            routing=RoutingConfig(**raw_routing),
        )
    except (TypeError, ValueError) as err:
        raise ConfigError("CONFIG_INVALID", str(err)) from err
    for name, provider in config.providers.items():
        # M4.1: a provider whose URL comes from the environment cannot be switched on without it.
        if provider.enabled and not provider.base_url.strip():
            raise ConfigError("CONFIG_INVALID", f"{name} is enabled but has no base_url")
    for cap, routes in config.routing.capabilities.items():
        if cap == "consumer_tryon":
            seen = set()
            for item in routes:
                if item.provider != "apinex":
                    continue
                model = item.model.removeprefix("free/").strip().lower()
                if (
                    not model
                    or model in seen
                    or item.candidates != 1
                    or item.protocol != "openai_images"
                    or not item.compose_refs
                ):
                    raise ConfigError("CONFIG_INVALID", "invalid or duplicate APINEX try-on route")
                seen.add(model)
        for route in routes:
            if route.provider == "local":
                continue
            provider = config.providers.get(route.provider)
            if provider is None:
                raise ConfigError("CONFIG_INVALID", f"{cap}: unknown provider {route.provider}")
            if route.protocol not in provider.protocols:
                raise ConfigError(
                    "CONFIG_INVALID", f"{cap}: {route.provider} has no protocol {route.protocol}"
                )
    # An experiment arm names a route of its capability by position (M1.13 task 9). Checked for
    # the reviewed yaml only: an admin override may shorten a route list during an experiment, and
    # the Router then skips an arm without a route instead of failing every job.
    for cap, exp in config.routing.experiments.items() if not routing_override else ():
        routes = config.routing.capabilities.get(cap)
        if routes is None:
            raise ConfigError("CONFIG_INVALID", f"experiment for unknown capability {cap}")
        for arm in exp.split:
            if int(arm.removeprefix("route_")) >= len(routes):
                raise ConfigError("CONFIG_INVALID", f"{cap}: experiment arm {arm} has no route")
    return config


def now_utc() -> datetime:
    return datetime.now(UTC)
