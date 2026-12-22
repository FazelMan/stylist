"""ADR 0074, ADR 0082, ADR 0084: a media_stylist worker may also claim the dress, restyle, rack and
photoshoot jobs, each behind its own switch, with routing.studio.yaml only."""

import pytest

from ai_worker.ai.readiness import assert_studio_ready
from ai_worker.queue import MEDIA_JOB_TYPES
from ai_worker.router import ConfigError, load_router_config

STUDIO = "routing.studio.yaml"


def test_studio_routes_are_the_adr_0084_candidate() -> None:
    cfg = load_router_config(routing_file=STUDIO)
    nano, flare = "nano-banana-3", "gpt-image-2.6-flare"
    assert {cap: [r.model for r in rs] for cap, rs in cfg.routing.capabilities.items()} == {
        "garment_on_model": [flare, flare, nano],
        "restyle": [flare, flare, nano],
        "photoshoot_shot": [flare, flare, nano],
        # Nothing in QC compares these with their references: only a known nano answer.
        "rack_layout": [nano, nano, nano],
        "identity_pack_create": [nano, nano, nano],
        "photoshoot_detail_fix": [flare],
    }
    for routes in cfg.routing.capabilities.values():
        for r in routes:
            assert r.provider == "apinex" and r.compose_refs and r.candidates == 1
            # ADR 0084: an OpenAI answer under the nano name is another model; flare is OpenAI's.
            assert r.reject_signers == (("openai",) if r.model == nano else ())
            assert r.json_image == (r.model == flare)
    assert cfg.routing.fallback_policy.max_total_attempts == 3
    assert "MODEL_SUBSTITUTED" in cfg.routing.fallback_policy.on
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
        assert_studio_ready("development", cfg, {}, ["STUDIO_PRODUCT_SHOT"])
    with pytest.raises(ConfigError, match="CONFIG_INVALID"):
        assert_studio_ready("development", cfg, {}, ["CONSUMER_TRYON"])
    assert_studio_ready(
        "development", cfg, {}, ["STUDIO_RACK", "PHOTOSHOOT_SHOT", "IDENTITY_PACK_CREATE"]
    )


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
    # A shot needs its detail pass too: the handler calls both capabilities.
    del caps["photoshoot_detail_fix"]
    no_detail = cfg.model_copy(
        update={"routing": cfg.routing.model_copy(update={"capabilities": caps})}
    )
    with pytest.raises(ConfigError, match="photoshoot_detail_fix"):
        assert_studio_ready("development", no_detail, {}, ["PHOTOSHOOT_SHOT"])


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
    assert studio_job_types(False, False, rack=True) == ["STUDIO_RACK"]
    # The photoshoot switch covers the brand model it needs.
    assert studio_job_types(False, False, photoshoot=True) == [
        "IDENTITY_PACK_CREATE",
        "PHOTOSHOOT_SHOT",
    ]
    # Never another image tool, whatever is passed.
    for other in ("STUDIO_PRODUCT_SHOT", "STUDIO_MODEL_CREATE", "CONSUMER_TRYON"):
        assert other not in job_types("media_stylist", [other])
    assert job_types("media", both) == MEDIA_JOB_TYPES
