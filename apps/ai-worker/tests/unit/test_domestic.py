"""M4.1 (ADR 0036): the domestic GPU provider and «shopper photos never leave the country»."""

from pathlib import Path

import pytest
import yaml

from ai_worker.router import (
    DEFAULT_CONFIG_DIR,
    ConfigError,
    FakeAdapter,
    GenerationRequest,
    RefImage,
    build_router,
    load_router_config,
)

PROVIDERS = {
    "providers": {
        "apinex": {
            "base_url": "https://apinex.test/v1",
            "api_key_env": "APINEX_API_KEY",
            "protocols": ["openai_images"],
        },
        "local_gpu": {
            "base_url": "${LOCAL_GPU_URL}",
            "api_key_env": "LOCAL_GPU_API_KEY",
            "protocols": ["openai_images"],
            "domestic": True,
        },
    }
}
AX = {"provider": "apinex", "protocol": "openai_images", "model": "grok-imagine-2"}
GPU = {"provider": "local_gpu", "protocol": "openai_images", "model": "open-edit-v1"}
ROUTING = {
    "version": "test-domestic",
    "status": "PROVISIONAL",
    "capabilities": {
        "consumer_tryon": [{**AX, "compose_refs": True}, GPU],
        "external_only": [AX],
        "garment_on_model": [AX, GPU],
    },
    "fallback_policy": {"on": ["TIMEOUT", "PROVIDER_5XX"], "max_total_attempts": 3},
}
PERSON = GenerationRequest(
    prompt="p", images=(RefImage(b"", "image/png", "PERSON"),), output="text"
)


@pytest.fixture(autouse=True)
def _gpu_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LOCAL_GPU_URL", "http://gpu.test:8000/v1")


def make(tmp: Path, **override: object):  # type: ignore[no-untyped-def]
    (tmp / "providers.yaml").write_text(yaml.safe_dump(PROVIDERS))
    (tmp / "routing.yaml").write_text(yaml.safe_dump(ROUTING))
    config = load_router_config(tmp, **override)  # type: ignore[arg-type]
    fake = FakeAdapter({})
    return config, build_router(config, fake=True, fake_adapter=fake), fake


def test_without_the_switch_the_route_order_is_unchanged(tmp_path: Path) -> None:
    _, router, fake = make(tmp_path)
    out = router.run("consumer_tryon", PERSON, personal_images=True, job_key="j")
    assert out.succeeded and fake.calls == ["apinex:grok-imagine-2"]


def test_domestic_only_sends_a_shopper_photo_only_to_the_domestic_provider(
    tmp_path: Path,
) -> None:
    config, router, fake = make(tmp_path, personal_images_domestic_only=True)
    assert not config.providers["apinex"].allows_personal_images
    assert config.providers["local_gpu"].allows_personal_images
    out = router.run("consumer_tryon", PERSON, personal_images=True, job_key="j")
    assert out.succeeded and fake.calls == ["local_gpu:open-edit-v1"]
    assert [(r.provider, why) for r, why in out.skipped] == [("apinex", "PERSONAL_IMAGES_BLOCKED")]


def test_domestic_only_without_a_domestic_route_makes_no_call(tmp_path: Path) -> None:
    _, router, fake = make(tmp_path, personal_images_domestic_only=True)
    out = router.run("external_only", PERSON, personal_images=True, job_key="j")
    assert not out.succeeded and out.attempts == [] and fake.calls == []


def test_domestic_only_does_not_touch_studio_images(tmp_path: Path) -> None:
    _, router, fake = make(tmp_path, personal_images_domestic_only=True)
    out = router.run("garment_on_model", PERSON, personal_images=False, job_key="j")
    assert out.succeeded and fake.calls == ["apinex:grok-imagine-2"]


def test_an_admin_override_cannot_reopen_a_foreign_provider(tmp_path: Path) -> None:
    config, _, _ = make(
        tmp_path,
        providers_override={"apinex": {"allows_personal_images": True}},
        personal_images_domestic_only=True,
    )
    assert not config.providers["apinex"].allows_personal_images


def test_the_base_url_comes_from_the_environment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LOCAL_GPU_URL", "http://gpu.internal:8000/v1")
    config, _, _ = make(tmp_path)
    assert config.providers["local_gpu"].base_url == "http://gpu.internal:8000/v1"
    assert config.providers["local_gpu"].domestic
    assert not config.providers["apinex"].domestic


def test_the_repository_config_keeps_local_gpu_off_and_unrouted() -> None:
    config = load_router_config(DEFAULT_CONFIG_DIR)
    gpu = config.providers["local_gpu"]
    assert gpu.domestic and not gpu.enabled
    # It leads no route list until `benchmark domestic-gate` passes (rule 12).
    for routes in config.routing.capabilities.values():
        assert all(r.provider != "local_gpu" for r in routes)


def test_switching_on_a_provider_without_its_url_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("LOCAL_GPU_URL", raising=False)
    with pytest.raises(ConfigError) as err:
        make(tmp_path)
    assert err.value.code == "CONFIG_INVALID"
    monkeypatch.setenv("LOCAL_GPU_URL", "http://gpu.internal:8000/v1")
    config, _, _ = make(tmp_path)
    assert config.providers["local_gpu"].enabled
