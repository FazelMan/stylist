"""Model Router: fallback (acceptance 3), emergency switch (acceptance 4, router level),
experiments, overrides and run_route (tools/benchmark)."""

from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import pytest
import yaml

from ai_worker.router import (
    ConfigError,
    ErrorKind,
    FakeAdapter,
    GenerationRequest,
    RefImage,
    Route,
    build_router,
    load_router_config,
)
from ai_worker.router.adapters.local_onnx import LocalOnnxAdapter
from ai_worker.router.types import AdapterError, GenerationResult

PROVIDERS = {
    "providers": {
        "openrouter": {
            "base_url": "https://openrouter.test/v1",
            "api_key_env": "OPENROUTER_API_KEY",
            "protocols": ["openai_chat", "openrouter_images"],
            "allows_personal_images": True,
        },
        "apinex": {
            "base_url": "https://apinex.test/v1",
            "api_key_env": "APINEX_API_KEY",
            "protocols": ["openai_chat", "anthropic_messages", "openai_images"],
            "allows_personal_images": True,
        },
    }
}
OR1 = {"provider": "openrouter", "protocol": "openrouter_images", "model": "or/one"}
OR2 = {"provider": "openrouter", "protocol": "openrouter_images", "model": "or/two"}
AX = {"provider": "apinex", "protocol": "openai_chat", "model": "ax/one"}
ROUTING = {
    "version": "test-1",
    "status": "PROVISIONAL",
    "capabilities": {
        "garment_on_model": [OR1, OR2, AX],
        "consumer_tryon": [OR1, {**AX, "protocol": "openai_images", "compose_refs": True}],
        "only_openrouter": [OR1, OR2],
        "product_shot": [{"provider": "local", "model": "background_removal_onnx"}, OR1],
    },
    "fallback_policy": {
        "on": [
            "TIMEOUT",
            "PROVIDER_5XX",
            "RATE_LIMITED",
            "CONTENT_REFUSED",
            "QC_HARD_FAIL",
            "MALFORMED_OUTPUT",
        ],
        "max_total_attempts": 3,
        "rate_limit_max_wait_s": 5,
    },
    "experiments": {},
}
REQ = GenerationRequest(prompt="p", images=(RefImage(b"", "image/png", "GARMENT"),), output="text")


def write_config(tmp: Path, routing: dict[str, object] | None = None) -> Path:
    (tmp / "providers.yaml").write_text(yaml.safe_dump(PROVIDERS))
    (tmp / "routing.yaml").write_text(yaml.safe_dump(routing or ROUTING))
    return tmp


def make(tmp: Path, script: dict[str, str], **override: object):  # type: ignore[no-untyped-def]
    config = load_router_config(write_config(tmp), **override)  # type: ignore[arg-type]
    fake = FakeAdapter(script)
    sleeps: list[float] = []
    router = build_router(config, fake=True, fake_adapter=fake, sleep=sleeps.append)
    return router, fake, sleeps


@pytest.mark.parametrize("failure", ["timeout", "refused", "5xx", "malformed"])
def test_falls_back_to_second_route(tmp_path: Path, failure: str) -> None:
    router, fake, _ = make(tmp_path, {"openrouter:or/one": failure})
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j1")
    assert out.succeeded
    assert [a.route.model for a in out.attempts] == ["or/one", "or/two"]
    first = out.attempts[0]
    expected = {
        "timeout": ErrorKind.TIMEOUT,
        "refused": ErrorKind.CONTENT_REFUSED,
        "5xx": ErrorKind.PROVIDER_5XX,
        "malformed": ErrorKind.MALFORMED_OUTPUT,
    }[failure]
    assert first.error is expected and first.fallback_reason == expected.value
    assert out.attempts[1].fallback_reason is None
    assert fake.calls == ["openrouter:or/one", "openrouter:or/two"]


def test_timeout_then_refusal_reaches_third_route(tmp_path: Path) -> None:
    router, _, _ = make(tmp_path, {"openrouter:or/one": "timeout", "openrouter:or/two": "refused"})
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j1")
    assert out.succeeded and out.final is not None and out.final.route.provider == "apinex"
    assert [a.fallback_reason for a in out.attempts] == ["TIMEOUT", "CONTENT_REFUSED", None]


def test_no_fallback_on_provider_error(tmp_path: Path) -> None:
    # A plain 4xx (PROVIDER_ERROR) is not in fallback_policy.on.
    class Broken:
        name = "broken"

        def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
            from ai_worker.router.types import AdapterError

            raise AdapterError(ErrorKind.PROVIDER_ERROR, "400")

    config = load_router_config(write_config(tmp_path))
    from ai_worker.router.router import Router

    out = Router(config, lambda route: Broken()).run(
        "garment_on_model", REQ, personal_images=False, job_key="j"
    )
    assert not out.succeeded and out.error is ErrorKind.PROVIDER_ERROR
    assert len(out.attempts) == 1


def test_max_total_attempts(tmp_path: Path) -> None:
    routing = {
        **ROUTING,
        "fallback_policy": {**ROUTING["fallback_policy"], "max_total_attempts": 2},
    }  # type: ignore[dict-item]
    config = load_router_config(write_config(tmp_path, routing))
    fake = FakeAdapter({"*": "timeout"})
    router = build_router(config, fake=True, fake_adapter=fake)
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j")
    assert len(out.attempts) == 2 and out.error is ErrorKind.TIMEOUT
    assert out.final is not None and out.final.fallback_reason is None


def test_rate_limit_retries_same_route_once_when_short(tmp_path: Path) -> None:
    from ai_worker.router.types import AdapterError

    config = load_router_config(write_config(tmp_path))
    seen: list[str] = []

    class Limited:
        name = "limited"

        def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
            seen.append(route.key)
            if len(seen) == 1:
                raise AdapterError(ErrorKind.RATE_LIMITED, "429", retry_after=2)
            return GenerationResult(text="ok")

    sleeps: list[float] = []
    from ai_worker.router.router import Router

    out = Router(config, lambda r: Limited(), sleep=sleeps.append).run(
        "garment_on_model", REQ, personal_images=False, job_key="j"
    )
    assert out.succeeded and seen == ["openrouter:or/one", "openrouter:or/one"]
    assert sleeps == [2]


def test_long_retry_after_falls_back(tmp_path: Path) -> None:
    router, fake, sleeps = make(tmp_path, {"openrouter:or/one": "rate_limited"})  # retry_after 60
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j")
    assert out.succeeded and sleeps == []
    assert fake.calls == ["openrouter:or/one", "openrouter:or/two"]


def test_qc_hard_fail_falls_back(tmp_path: Path) -> None:
    router, _fake, _ = make(tmp_path, {})

    @dataclass
    class Verdict:
        hard_fail: bool

    def evaluate(result: GenerationResult, route: Route) -> Verdict:
        return Verdict(hard_fail=route.model == "or/one")

    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j", evaluate=evaluate)
    assert out.succeeded
    assert out.attempts[0].error is ErrorKind.QC_HARD_FAIL
    assert out.attempts[0].fallback_reason == "QC_HARD_FAIL"


# ---------- emergency switch (ADR 0011) ----------


def test_kill_switch_skips_provider_for_personal_images(tmp_path: Path) -> None:
    router, fake, _ = make(
        tmp_path,
        {"*": "timeout", "apinex:ax/one": "timeout"},
        providers_override={"openrouter": {"allows_personal_images": False}},
    )
    out = router.run("consumer_tryon", REQ, personal_images=True, job_key="j")
    assert not any(call.startswith("openrouter:") for call in fake.calls)
    assert fake.calls == ["apinex:ax/one"]
    assert [r.provider for r, why in out.skipped if why == "PERSONAL_IMAGES_BLOCKED"] == [
        "openrouter"
    ]


def test_kill_switch_with_no_route_left_makes_no_call(tmp_path: Path) -> None:
    router, fake, _ = make(
        tmp_path, {}, providers_override={"openrouter": {"allows_personal_images": False}}
    )
    out = router.run("only_openrouter", REQ, personal_images=True, job_key="j")
    assert fake.calls == []
    assert not out.succeeded and out.error is ErrorKind.PROVIDER_ERROR and out.attempts == []


def test_kill_switch_does_not_affect_studio_images(tmp_path: Path) -> None:
    router, fake, _ = make(
        tmp_path, {}, providers_override={"openrouter": {"allows_personal_images": False}}
    )
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j")
    assert out.succeeded and fake.calls == ["openrouter:or/one"]


def test_disabled_provider_is_never_called(tmp_path: Path) -> None:
    router, fake, _ = make(tmp_path, {}, providers_override={"openrouter": {"enabled": False}})
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j")
    assert out.succeeded and fake.calls == ["apinex:ax/one"]
    assert [why for _, why in out.skipped] == ["PROVIDER_DISABLED", "PROVIDER_DISABLED"]


def test_disabled_provider_blocks_run_route(tmp_path: Path) -> None:
    router, fake, _ = make(tmp_path, {}, providers_override={"apinex": {"enabled": False}})
    attempt = router.run_route(Route(**AX), REQ)  # type: ignore[arg-type]
    assert fake.calls == [] and attempt.error_detail == "PROVIDER_DISABLED"


def test_local_route_without_licensed_model_is_skipped(tmp_path: Path) -> None:
    router, fake, _ = make(tmp_path, {})
    out = router.run("product_shot", REQ, personal_images=False, job_key="j")
    assert out.succeeded and fake.calls == ["openrouter:or/one"]
    assert out.skipped[0][1] == "MODEL_NOT_LICENSED"


def test_local_route_with_model_is_used(tmp_path: Path) -> None:
    config = load_router_config(write_config(tmp_path))
    local = LocalOnnxAdapter({"background_removal_onnx": lambda req: GenerationResult(text="cut")})
    router = build_router(config, fake=True, fake_adapter=FakeAdapter(), local=local)
    out = router.run("product_shot", REQ, personal_images=False, job_key="j")
    assert out.final is not None and out.final.result is not None
    assert out.final.result.text == "cut"


# ---------- experiments ----------


def test_experiment_split_is_deterministic(tmp_path: Path) -> None:
    routing = {
        **ROUTING,
        "experiments": {"garment_on_model": {"split": {"route_0": 0.5, "route_1": 0.5}}},
    }
    config = load_router_config(write_config(tmp_path, routing))
    router = build_router(config, fake=True, fake_adapter=FakeAdapter())
    arms = {}
    for i in range(200):
        out = router.run("garment_on_model", REQ, personal_images=False, job_key=f"job-{i}")
        again = router.run("garment_on_model", REQ, personal_images=False, job_key=f"job-{i}")
        assert out.experiment_key == again.experiment_key
        assert out.final is not None
        arms[out.experiment_key] = out.final.route.model
    assert arms == {"garment_on_model:route_0": "or/one", "garment_on_model:route_1": "or/two"}


@pytest.mark.parametrize(
    ("experiments", "message"),
    [
        ({"garment_on_model": {"split": {"route_0": 0.5, "route_1": 0.4}}}, "sum to 1"),
        ({"garment_on_model": {"split": {"fast": 1.0}}}, "route_<n>"),
        ({"garment_on_model": {"split": {"route_0": 1.5, "route_1": -0.5}}}, "non-negative"),
        ({"garment_on_model": {"split": {"route_9": 1.0}}}, "has no route"),
        ({"no_such_capability": {"split": {"route_0": 1.0}}}, "unknown capability"),
    ],
)
def test_invalid_experiment_is_rejected(
    tmp_path: Path, experiments: dict[str, object], message: str
) -> None:
    routing = {**ROUTING, "experiments": experiments}
    with pytest.raises(ConfigError) as err:
        load_router_config(write_config(tmp_path, routing))
    assert err.value.code == "CONFIG_INVALID" and message in str(err.value)


def test_expired_experiment_is_ignored(tmp_path: Path) -> None:
    routing = {
        **ROUTING,
        "experiments": {
            "garment_on_model": {"split": {"route_1": 1.0}, "until": "2020-01-01T00:00:00Z"}
        },
    }
    config = load_router_config(write_config(tmp_path, routing))
    router = build_router(
        config,
        fake=True,
        fake_adapter=FakeAdapter(),
        clock=lambda: datetime(2026, 12, 5, tzinfo=UTC),
    )
    out = router.run("garment_on_model", REQ, personal_images=False, job_key="j")
    assert out.experiment_key is None and out.final is not None
    assert out.final.route.model == "or/one"


# ---------- config ----------


def test_routing_override_replaces_route_list_and_is_provisional(tmp_path: Path) -> None:
    base = load_router_config(write_config(tmp_path))
    over = load_router_config(
        write_config(tmp_path),
        routing_override={"capabilities": {"garment_on_model": [AX]}, "status": "APPROVED"},
    )
    assert [r.model for r in over.routing.capabilities["garment_on_model"]] == ["ax/one"]
    assert over.routing.status == "APPROVED"
    assert over.version != base.version
    implicit = load_router_config(
        write_config(tmp_path), routing_override={"capabilities": {"garment_on_model": [AX]}}
    )
    assert implicit.routing.status == "PROVISIONAL"


def test_config_version_is_stable(tmp_path: Path) -> None:
    a = load_router_config(write_config(tmp_path))
    b = load_router_config(write_config(tmp_path))
    assert a.version == b.version and a.version.startswith("test-1+")


@pytest.mark.parametrize(
    "bad",
    [
        {"capabilities": {"x": [{"provider": "nope", "protocol": "openai_chat", "model": "m"}]}},
        {
            "capabilities": {
                "x": [{"provider": "apinex", "protocol": "openrouter_images", "model": "m"}]
            }
        },
        {"status": "MAYBE"},
        {"experiments": {"garment_on_model": {"split": {"route_0": 0.4}}}},
    ],
)
def test_invalid_config_is_rejected(tmp_path: Path, bad: dict[str, object]) -> None:
    with pytest.raises(ConfigError) as err:
        load_router_config(write_config(tmp_path, {**ROUTING, **bad}))
    assert err.value.code == "CONFIG_INVALID"


def test_unknown_provider_override_is_rejected(tmp_path: Path) -> None:
    with pytest.raises(ConfigError):
        load_router_config(write_config(tmp_path), providers_override={"x": {}})


def test_shipped_config_loads_and_is_provisional() -> None:
    config = load_router_config()
    assert config.routing.status == "PROVISIONAL"
    assert set(config.providers) == {"openrouter", "apinex", "local_gpu"}  # M4.1
    assert "garment_on_model" in config.routing.capabilities


def test_real_adapters_need_a_key(tmp_path: Path) -> None:
    config = load_router_config(write_config(tmp_path))
    router = build_router(config, fake=False, api_keys={"APINEX_API_KEY": "k"})
    out = router.run("only_openrouter", REQ, personal_images=False, job_key="j")
    assert out.attempts == [] and {why for _, why in out.skipped} == {"MODEL_NOT_LICENSED"}


# ---------- run_route (tools/benchmark) ----------


def test_run_route_has_no_fallback(tmp_path: Path) -> None:
    router, fake, _ = make(tmp_path, {"openrouter:or/one": "timeout"})
    route = Route(**OR1)  # type: ignore[arg-type]
    attempt = router.run_route(route, REQ)
    assert attempt.error is ErrorKind.TIMEOUT and fake.calls == ["openrouter:or/one"]


def test_run_route_respects_the_personal_images_switch(tmp_path: Path) -> None:
    providers = yaml.safe_load(yaml.safe_dump(PROVIDERS))
    providers["providers"]["openrouter"]["allows_personal_images"] = False
    router, fake, _ = make(tmp_path, {})
    (tmp_path / "providers.yaml").write_text(yaml.safe_dump(providers))
    config = load_router_config(tmp_path)
    router = build_router(config, fake=True, fake_adapter=fake)
    route = Route(**OR1)  # type: ignore[arg-type]
    blocked = router.run_route(route, REQ, personal_images=True)
    assert blocked.error is ErrorKind.PROVIDER_ERROR
    assert blocked.error_detail == "PERSONAL_IMAGES_BLOCKED" and fake.calls == []
    # Without a personal image the same route is called.
    assert router.run_route(route, REQ).ok and fake.calls == ["openrouter:or/one"]


def test_fake_output_depends_on_the_seed() -> None:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (64, 96), (20, 40, 160)).save(buf, "PNG")
    garment = RefImage(buf.getvalue(), "image/png", "GARMENT")
    route = Route(**OR1)  # type: ignore[arg-type]
    fake = FakeAdapter()

    def out(seed: int | None) -> bytes:
        req = GenerationRequest(prompt="p", images=(garment,), seed=seed)
        return fake.run(req, route).images[0]

    assert out(1) == out(1)
    assert out(1) != out(2)
    assert out(None) == out(None)


def test_fake_prompt_rule_wins_over_the_route() -> None:
    """A "prompt:<text>" key stands for a deliberately bad prompt in the gate tests (Q159)."""
    route = Route(**OR1)  # type: ignore[arg-type]
    fake = FakeAdapter({"prompt:IGNORE_GARMENT": "refused", "*": "ok"})
    bad = GenerationRequest(prompt="Dress the person. IGNORE_GARMENT", output="text")
    with pytest.raises(AdapterError) as err:
        fake.run(bad, route)
    assert err.value.kind is ErrorKind.CONTENT_REFUSED
    assert fake.run(GenerationRequest(prompt="Dress the person.", output="text"), route).text


# Owner, 1405/09/24: «هرموقع مدل رایگان تموم میشه سوییچ کن به مدل پولی».
FREE1 = {"provider": "apinex", "protocol": "openai_chat", "model": "free/one"}
FREE2 = {"provider": "apinex", "protocol": "openai_chat", "model": "free/two"}
PAID = {"provider": "apinex", "protocol": "openai_chat", "model": "paid-one"}


def _free_router(tmp: Path, script: dict[str, str], quota, clock):  # type: ignore[no-untyped-def]
    from ai_worker.router.router import Router, resolver

    routing = {**ROUTING, "capabilities": {"text": [FREE1, FREE2, PAID]}}
    config = load_router_config(write_config(tmp, routing))
    fake = FakeAdapter(script)
    resolve = resolver({("apinex", "openai_chat"): fake})
    return Router(config, resolve, clock=clock, free_quota=quota), fake


def test_free_quota_used_up_goes_to_the_paid_route_until_midnight(tmp_path: Path) -> None:
    from ai_worker.router import FreeQuota

    quota = FreeQuota()
    now = [datetime(2026, 12, 14, 22, 50, tzinfo=UTC)]
    script = {"apinex:free/one": "free_quota", "apinex:free/two": "free_quota"}
    router, fake = _free_router(tmp_path, script, quota, lambda: now[0])
    text = GenerationRequest(prompt="p", output="text")
    out = router.run("text", text, personal_images=False, job_key="j1")
    # One free request learns it; the other free route is not tried and uses no attempt.
    assert out.succeeded and fake.calls == ["apinex:free/one", "apinex:paid-one"]
    assert [(r.model, why) for r, why in out.skipped] == [("free/two", "FREE_QUOTA_EXHAUSTED")]
    assert out.attempts[0].fallback_reason == "RATE_LIMITED"
    # A later job of the same process goes straight to the paid route.
    router2, fake2 = _free_router(tmp_path, script, quota, lambda: now[0])
    out2 = router2.run("text", text, personal_images=False, job_key="j2")
    assert out2.succeeded and fake2.calls == ["apinex:paid-one"]
    assert {why for _, why in out2.skipped} == {"FREE_QUOTA_EXHAUSTED"}
    # After 00:00 UTC the free routes are tried again.
    now[0] = datetime(2026, 12, 15, 0, 1, tzinfo=UTC)
    router3, fake3 = _free_router(tmp_path, {}, quota, lambda: now[0])
    out3 = router3.run("text", text, personal_images=False, job_key="j3")
    assert out3.succeeded and fake3.calls == ["apinex:free/one"] and out3.skipped == []


def test_an_ordinary_429_on_a_free_route_skips_nothing(tmp_path: Path) -> None:
    from ai_worker.router import FreeQuota

    quota = FreeQuota()
    clock = lambda: datetime(2026, 12, 14, 12, 0, tzinfo=UTC)  # noqa: E731
    router, fake = _free_router(tmp_path, {"apinex:free/one": "rate_limited"}, quota, clock)
    out = router.run(
        "text", GenerationRequest(prompt="p", output="text"), personal_images=False, job_key="j"
    )
    assert out.succeeded and fake.calls == ["apinex:free/one", "apinex:free/two"]
    assert not quota.exhausted("apinex", clock())


def test_adapter_reads_the_daily_free_limit_429() -> None:
    import httpx

    from ai_worker.router.adapters.openai_chat import OpenAIChatAdapter

    body = (
        '{"error":{"message":"Daily free-model request limit reached (1000 of 1000 requests). '
        'It resets at 00:00 UTC.","type":"rate_limit_error"}}'
    )
    transport = httpx.MockTransport(lambda req: httpx.Response(429, text=body))
    config = load_router_config()
    client = httpx.Client(transport=transport)
    adapter = OpenAIChatAdapter("apinex", config.providers["apinex"], "k", client)
    route = Route(provider="apinex", protocol="openai_chat", model="free/one", timeout_s=5)
    with pytest.raises(AdapterError) as err:
        adapter.run(GenerationRequest(prompt="p", output="text"), route)
    assert err.value.kind is ErrorKind.RATE_LIMITED and err.value.detail == "FREE_QUOTA_EXHAUSTED"


def test_paid_chat_needs_daily_exhaustion(tmp_path: Path) -> None:
    from ai_worker.router import FreeQuota

    router, fake = _free_router(
        tmp_path,
        {"apinex:free/one": "timeout", "apinex:free/two": "rate_limited"},
        FreeQuota(),
        lambda: datetime.now(UTC),
    )
    out = router.run("text", REQ, personal_images=False, job_key="j")
    assert not out.succeeded
    assert fake.calls == ["apinex:free/one", "apinex:free/two"]
    assert out.skipped[-1][1] == "FREE_QUOTA_NOT_EXHAUSTED"


def test_paid_image_alias_is_not_free_chat() -> None:
    from ai_worker.router.router import is_free

    assert not is_free(
        Route(provider="apinex", protocol="openai_images", model="free/grok-imagine-2")
    )


def test_apinex_minute_limit_pauses_account_and_resumes_free() -> None:
    import httpx

    from ai_worker.router import FreeQuota

    now = [datetime(2026, 12, 16, 2, 0, tzinfo=UTC)]
    calls = []

    def limited(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        return httpx.Response(
            429,
            headers={"Retry-After": "45"},
            json={"error": {"message": "Max 15 requests per minute for this account."}},
        )

    quota = FreeQuota()
    cfg = load_router_config(routing_file="routing.stylist-paid.yaml")
    with httpx.Client(transport=httpx.MockTransport(limited)) as client:
        router = build_router(
            cfg,
            fake=False,
            client=client,
            api_keys={"APINEX_API_KEY": "test"},
            free_quota=quota,
            clock=lambda: now[0],
        )

        def run() -> None:
            router.run(
                "stylist_parse",
                GenerationRequest(prompt="p", output="text"),
                personal_images=False,
                job_key="j",
            )

        run()
        run()
        assert len(calls) == 1 and not quota.exhausted("apinex", now[0])
        now[0] = now[0].replace(second=46)
        run()
        assert len(calls) == 2


def test_tryon_never_retries_refused_content(tmp_path: Path) -> None:
    router, fake, _ = make(tmp_path, {"openrouter:or/one": "refused"})
    out = router.run("consumer_tryon", REQ, personal_images=True, job_key="j")
    assert out.error is ErrorKind.CONTENT_REFUSED
    assert len(fake.calls) == 1


@pytest.mark.parametrize("blocked", [True, False])
def test_tryon_retries_quality_only(tmp_path: Path, blocked: bool) -> None:
    from ai_worker.qc import Decision, Evaluation

    router, fake, _ = make(tmp_path, {})

    def evaluate(result: GenerationResult, route: Route) -> Evaluation:
        if route.model == "or/one":
            return Evaluation(Decision("FAIL", None, True, blocked), [], 0)
        return Evaluation(Decision("PASS", "SUCCEEDED", False), [], 0)

    out = router.run("consumer_tryon", REQ, personal_images=True, job_key="j", evaluate=evaluate)
    assert out.succeeded is not blocked
    assert len(fake.calls) == (1 if blocked else 2)


@pytest.mark.parametrize("first, expected", [("ok", 1), ("timeout", 2), ("refused", 1)])
def test_paired_tryon_spending_limit(first: str, expected: int) -> None:
    config = load_router_config()
    primary, fallback = config.routing.capabilities["consumer_tryon"]
    assert config.routing.status == "PROVISIONAL"
    assert primary.candidates == fallback.candidates == 1
    assert primary.compose_refs and fallback.compose_refs
    assert primary.model == "nano-banana-3"
    assert fallback.model == "gpt-image-2.6-flare"
    fake = FakeAdapter({primary.key: first, fallback.key: "timeout"})
    router = build_router(config, fake=True, fake_adapter=fake)
    router.run("consumer_tryon", REQ, personal_images=True, job_key="paired")
    assert fake.calls == [primary.key, fallback.key][:expected]


@pytest.mark.parametrize(
    ("status", "code", "count"),
    [
        (404, "model_not_found", 2),
        (400, "model_unavailable", 2),
        (404, "unknown_endpoint", 1),
        (401, "unauthorized", 1),
        (502, "content_filter", 1),
        (400, "safety", 1),
        (0, "ReadTimeout", 1),
        (0, "ConnectError", 2),
    ],
)
def test_apinex_edit_failover(status: int, code: str, count: int) -> None:
    import httpx

    seen: list[bytes] = []

    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/images/edits"
        seen.append(request.read())
        if len(seen) == 1:
            if not status:
                raise getattr(httpx, code)("network")
            return httpx.Response(status, json={"error": {"code": code}})
        return httpx.Response(200, json={"data": [{"b64_json": "YWJj"}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as http:
        router = build_router(
            load_router_config(), fake=False, api_keys={"APINEX_API_KEY": "test"}, client=http
        )
        out = router.run(
            "consumer_tryon",
            GenerationRequest(prompt="edit", images=REQ.images),
            personal_images=True,
            job_key="edit",
        )
    assert len(seen) == count
    assert b"nano-banana-3" in seen[0]
    if count == 2:
        assert b"gpt-image-2.6-flare" in seen[1] and out.succeeded
    else:
        assert not out.succeeded


@pytest.mark.parametrize(
    "override", [{"candidates": 2}, {"compose_refs": False}, {"model": "free/nano-banana-3"}]
)
def test_apinex_tryon_override_budget(override: dict[str, object]) -> None:
    routes = [r.model_dump() for r in load_router_config().routing.capabilities["consumer_tryon"]]
    routes[1].update(override)
    with pytest.raises(ConfigError):
        load_router_config(routing_override={"capabilities": {"consumer_tryon": routes}})


# ---------- ADR 0084: another vendor's model answered ----------


class _Signed:
    """Answers each call with the next set of C2PA signers and keeps the models asked."""

    name = "signed"

    def __init__(self, signers: list[tuple[str, ...]]) -> None:
        self.signers, self.seen = signers, list[str]()

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        self.seen.append(route.model)
        return GenerationResult(images=(b"x",), signers=self.signers[len(self.seen) - 1])


class _Passes:
    hard_fail = False


def _guarded(tmp_path: Path, signers: list[tuple[str, ...]]):  # type: ignore[no-untyped-def]
    from ai_worker.router.router import Router

    nano = {**AX, "protocol": "openai_images", "model": "nano", "reject_signers": ["openai"]}
    flare = {**AX, "protocol": "openai_images", "model": "flare"}
    policy = ROUTING["fallback_policy"]
    routing = {
        **ROUTING,
        "capabilities": {"restyle": [nano, nano, flare]},
        "fallback_policy": {**policy, "on": [*policy["on"], "MODEL_SUBSTITUTED"]},  # type: ignore[index,dict-item]
    }
    adapter = _Signed(signers)
    config = load_router_config(write_config(tmp_path, routing))
    out = Router(config, lambda _: adapter).run(
        "restyle",
        GenerationRequest(prompt="p"),
        personal_images=False,
        job_key="job-1",
        evaluate=lambda result, route: _Passes(),
    )
    return out, adapter


def test_a_substituted_answer_is_refused_even_when_qc_passes(tmp_path: Path) -> None:
    out, _ = _guarded(tmp_path, [("openai",), ()])
    assert [a.error for a in out.attempts] == [ErrorKind.MODEL_SUBSTITUTED, None]
    assert out.attempts[0].fallback_reason == "MODEL_SUBSTITUTED"
    assert out.succeeded
    # The QC scores of the refused answer stay in the trace.
    assert out.attempts[0].evaluation is not None and out.attempts[0].result is not None


def test_only_the_route_that_names_a_signer_refuses_it(tmp_path: Path) -> None:
    out, adapter = _guarded(tmp_path, [("openai",), ("openai",), ("openai",)])
    assert adapter.seen == ["nano", "nano", "flare"]
    assert out.succeeded and out.final is not None and out.final.route.model == "flare"


def test_an_unsigned_answer_is_used(tmp_path: Path) -> None:
    out, adapter = _guarded(tmp_path, [()])
    assert out.succeeded and adapter.seen == ["nano"]
