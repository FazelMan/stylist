"""ADR 0074, ADR 0082: a media_stylist worker may also claim STUDIO_DRESS and STUDIO_RESTYLE,
each behind its own switch, with routing.studio.yaml only."""

import pytest

from ai_worker.ai.readiness import assert_studio_ready
from ai_worker.queue import MEDIA_JOB_TYPES
from ai_worker.router import ConfigError, load_router_config

STUDIO = "routing.studio.yaml"


def test_studio_routes_are_the_measured_beta_path() -> None:
    cfg = load_router_config(routing_file=STUDIO)
    assert set(cfg.routing.capabilities) == {"garment_on_model", "restyle"}
    for cap in ("garment_on_model", "restyle"):
        routes = cfg.routing.capabilities[cap]
        models = [r.model for r in routes]
        assert models == ["nano-banana-3", "nano-banana-3", "gpt-image-2.6-flare"]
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
    assert_studio_ready("development", cfg, {}, ["STUDIO_DRESS", "STUDIO_RESTYLE"])
    with pytest.raises(ConfigError, match="CONFIG_INVALID"):
        assert_studio_ready("development", cfg, {}, ["STUDIO_RACK"])


def test_studio_readiness_needs_a_route_for_every_switched_type() -> None:
    cfg = load_router_config(routing_file=STUDIO)
    caps = dict(cfg.routing.capabilities)
    del caps["restyle"]
    dress_only = cfg.model_copy(
        update={"routing": cfg.routing.model_copy(update={"capabilities": caps})}
    )
    assert_studio_ready("development", dress_only, {}, ["STUDIO_DRESS"])
    with pytest.raises(ConfigError, match="lacks"):
        assert_studio_ready("development", dress_only, {}, ["STUDIO_RESTYLE"])


def test_only_the_switches_add_studio_types_to_a_media_stylist_worker() -> None:
    from ai_worker.__main__ import job_types, studio_job_types

    assert studio_job_types(False, False) == []
    assert studio_job_types(True, False) == ["STUDIO_DRESS"]
    assert studio_job_types(False, True) == ["STUDIO_RESTYLE"]
    assert studio_job_types(True, True) == ["STUDIO_DRESS", "STUDIO_RESTYLE"]
    assert "STUDIO_DRESS" not in job_types("media_stylist")
    assert "STUDIO_RESTYLE" not in job_types("media_stylist")
    dress = ["STUDIO_DRESS"]
    assert job_types("media_stylist", dress) == ["STYLIST_PARSE", "STUDIO_DRESS", *MEDIA_JOB_TYPES]
    both = ["STUDIO_RESTYLE", "STUDIO_DRESS"]
    assert job_types("media_stylist", both) == [
        "STYLIST_PARSE",
        "STUDIO_DRESS",
        "STUDIO_RESTYLE",
        *MEDIA_JOB_TYPES,
    ]
    # Never another image tool, whatever is passed.
    assert "STUDIO_RACK" not in job_types("media_stylist", ["STUDIO_RACK"])
    assert job_types("media", both) == MEDIA_JOB_TYPES
