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


def assert_stylist_ready(node_env: str, router: RouterConfig, api_keys: dict[str, str]) -> None:
    """ADR 0061: a media_stylist worker calls only the stylist expert. In production its own
    routing file must be APPROVED (its EvalRun passed, rule 12) and its provider keys set. The
    image QC thresholds do not apply: the answer is text, checked against its schema."""
    caps = set(router.routing.capabilities)
    if caps != {"stylist_parse"}:
        raise ConfigError("CONFIG_INVALID", f"stylist routing holds {sorted(caps)}")
    if node_env != "production":
        return
    if router.routing.status == "PROVISIONAL":
        raise ConfigError(
            "CONFIG_PROVISIONAL_IN_PRODUCTION", f"routing {router.routing.version} is PROVISIONAL"
        )
    used = {r.provider for routes in router.routing.capabilities.values() for r in routes}
    keys = [
        router.providers[p].api_key_env
        for p in sorted(used - {"local"})
        if not api_keys.get(router.providers[p].api_key_env)
    ]
    if keys:
        raise ConfigError("PROVIDER_KEY_MISSING", ", ".join(keys))


def assert_studio_ready(node_env: str, router: RouterConfig, api_keys: dict[str, str]) -> None:
    """ADR 0074: the studio routing file holds garment_on_model only. It may be PROVISIONAL in
    production: the owner's exemption is WORKER_STUDIO_DRESS plus the per-shop switch in the API.
    Its provider keys must be set."""
    caps = set(router.routing.capabilities)
    if caps != {"garment_on_model"}:
        raise ConfigError("CONFIG_INVALID", f"studio routing holds {sorted(caps)}")
    if node_env != "production":
        return
    used = {r.provider for routes in router.routing.capabilities.values() for r in routes}
    keys = [
        router.providers[p].api_key_env
        for p in sorted(used - {"local"})
        if not api_keys.get(router.providers[p].api_key_env)
    ]
    if keys:
        raise ConfigError("PROVIDER_KEY_MISSING", ", ".join(keys))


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
