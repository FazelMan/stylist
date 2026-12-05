"""Production start check (ADR 0014, owner condition 2): with NODE_ENV=production the worker
refuses to start on PROVISIONAL routing or QC thresholds, on a hard QC check without a licensed
model (Decision Q89), or without the API key of a provider that routes use."""

from ai_worker.qc import QualityControl
from ai_worker.router import ConfigError, RouterConfig


def production_problems(
    router: RouterConfig, qc: QualityControl, api_keys: dict[str, str]
) -> tuple[list[str], list[str]]:
    """(provisional problems, missing keys)."""
    provisional = []
    if router.routing.status == "PROVISIONAL":
        provisional.append(f"routing {router.routing.version} is PROVISIONAL")
    if qc.config.status == "PROVISIONAL":
        provisional.append(f"qc {qc.config.version} is PROVISIONAL")
    for name in qc.missing_hard_backends():
        provisional.append(f"hard QC check {name} has no licensed model")
    used = {r.provider for routes in router.routing.capabilities.values() for r in routes}
    keys = [
        router.providers[p].api_key_env
        for p in sorted(used - {"local"})
        if not api_keys.get(router.providers[p].api_key_env)
    ]
    return provisional, keys


def assert_production_ready(
    node_env: str, router: RouterConfig, qc: QualityControl, api_keys: dict[str, str]
) -> None:
    if node_env != "production":
        return
    provisional, keys = production_problems(router, qc, api_keys)
    if provisional:
        raise ConfigError("CONFIG_PROVISIONAL_IN_PRODUCTION", "; ".join(provisional))
    if keys:
        raise ConfigError("PROVIDER_KEY_MISSING", ", ".join(keys))
