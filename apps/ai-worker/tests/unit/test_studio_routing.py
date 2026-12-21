"""ADR 0074: a media_stylist worker may also claim STUDIO_DRESS, with routing.studio.yaml only."""

import pytest

from ai_worker.ai.readiness import assert_studio_ready
from ai_worker.queue import MEDIA_JOB_TYPES
from ai_worker.router import ConfigError, load_router_config

STUDIO = "routing.studio.yaml"


def test_studio_routes_are_the_measured_beta_path() -> None:
    cfg = load_router_config(routing_file=STUDIO)
    assert set(cfg.routing.capabilities) == {"garment_on_model"}
    routes = cfg.routing.capabilities["garment_on_model"]
    assert [r.model for r in routes] == ["nano-banana-3", "nano-banana-3", "gpt-image-2.6-flare"]
    assert all(r.provider == "apinex" and r.compose_refs and r.candidates == 1 for r in routes)
    assert cfg.routing.fallback_policy.max_total_attempts == 3
    # Not benchmarked by an EvalRun yet: it must say so (rule 12).
    assert cfg.routing.status == "PROVISIONAL"


def test_studio_readiness_needs_keys_in_production_only() -> None:
    cfg = load_router_config(routing_file=STUDIO)
    assert_studio_ready("development", cfg, {})
    assert_studio_ready("production", cfg, {"APINEX_API_KEY": "k"})
    with pytest.raises(ConfigError, match="PROVIDER_KEY_MISSING"):
        assert_studio_ready("production", cfg, {})
    # The general routing file (every capability) is never accepted as the studio file.
    with pytest.raises(ConfigError, match="CONFIG_INVALID"):
        assert_studio_ready("development", load_router_config(), {})


def test_only_the_switch_adds_studio_dress_to_a_media_stylist_worker() -> None:
    from ai_worker.__main__ import job_types

    assert "STUDIO_DRESS" not in job_types("media_stylist")
    assert job_types("media_stylist", True) == ["STYLIST_PARSE", "STUDIO_DRESS", *MEDIA_JOB_TYPES]
    assert job_types("media", True) == MEDIA_JOB_TYPES
