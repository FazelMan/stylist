from pathlib import Path

import pytest

from ai_worker import private_beta as beta


def options(mode: str = "tryon") -> beta.Options:
    return beta.Options.model_validate(
        dict(mode=mode, category="top.shirt", models=["nano-banana-3"], consent=True, height=None)
    )


def test_limits_survive_restart_and_replay(tmp_path: Path) -> None:
    path = tmp_path / "ledger"
    db = beta.db_open(path)
    pair = options("layers")
    pair.models.append("gpt-image-2.6-flare")
    assert pair.estimate() == 17
    assert beta.reserve(db, "first", pair)
    db.close()
    db = beta.db_open(path)
    assert beta.remaining(db) == 13
    assert not beta.reserve(db, "first", options())
    assert not beta.reserve(db, "second", pair)
    assert beta.reserve(db, "third", options())
    assert beta.remaining(db) == 9
    db.close()


def test_denies_invalid_comparisons() -> None:
    duplicate = options()
    duplicate.models *= 2
    with pytest.raises(ValueError):
        duplicate.estimate()


def test_review_fails_closed() -> None:
    answer = dict(garments_allowed=True, one_adult_front=True, framing="HALF_BODY")
    assert beta.approve(answer, "tryon")
    assert not beta.approve(answer, "layers")
    assert not beta.approve({}, "studio")
    assert not beta.approve(None, "tryon")
    assert not beta.approve({**answer, "one_adult_front": 1}, "tryon")
    assert not beta.approve({**answer, "garments_allowed": False}, "shoot")


def test_categories_match_reference_order() -> None:
    opts = options("layers")
    for top in ("top.tshirt", "top.shirt", "outer.jacket"):
        opts = opts.model_copy(update={"category": top})
        assert opts.categories() == ("bottom.trousers", top)
    opts.category = "bottom.trousers"
    assert opts.categories() == ("bottom.trousers", "top.shirt")
    opts.mode = "tryon"
    assert opts.categories() == ("bottom.trousers",)


def test_running_job_survives_clock_ticks(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import json
    from threading import Event
    from typing import Any
    from uuid import uuid4

    class FinishedError(Exception):
        pass

    started = Event()
    release = Event()

    class Engine:
        def run(self, job: dict[str, Any], opts: beta.Options) -> list[dict[str, Any]]:
            job["cents"] = 1
            started.set()
            assert release.wait(5)
            raise beta.StopError("photo")

    ident = str(uuid4())
    job = dict(id=ident, owner="owner", created=0, options=options().model_dump())
    (tmp_path / "pending.json").write_text(json.dumps(job))
    db = beta.db_open(tmp_path / "ledger")
    clock = iter(range(0, 10000000, 2))
    snapshots = []

    def advance(_: float) -> None:
        assert started.wait(5)
        snapshots.append(json.loads((tmp_path / "state.json").read_text()))
        if len(snapshots) == 2:
            release.set()
        if snapshots[-1]["status"] == "photo" or len(snapshots) > 30:
            raise FinishedError
        Event().wait(0.005)

    monkeypatch.setattr(beta, "ROOT", tmp_path)
    monkeypatch.setattr(beta, "now_ms", lambda: next(clock))
    monkeypatch.setattr(beta.time, "sleep", advance)
    with pytest.raises(FinishedError):
        beta.serve(Engine(), "owner", db)  # type: ignore[arg-type]
    assert all(s.get("id") == ident for s in snapshots)
    assert all(s["status"] == "running" for s in snapshots[:-1])
    assert snapshots[-1]["status"] == "photo"
    assert beta.remaining(db) == beta.CAP - 1
    db.close()


def test_studio_hint_only_for_dominant_chromatic_top() -> None:
    from types import SimpleNamespace
    from unittest.mock import Mock

    from PIL import Image

    qc = Mock()
    qc.find_face.return_value = SimpleNamespace(box=(40, 0, 20, 20))
    blue = Image.new("RGB", (100, 100), "#087DCC")
    assert "#087DCC" in beta.studio_color_hint(blue, "top.tshirt", qc)
    assert not beta.studio_color_hint(blue, "bottom.trousers", qc)
    assert not beta.studio_color_hint(Image.new("RGB", blue.size, "gray"), "top.shirt", qc)
    mixed = blue.copy()
    mixed.paste("red", (0, 0, 50, 100))
    assert not beta.studio_color_hint(mixed, "top.tshirt", qc)
    qc.find_face.return_value = None
    assert not beta.studio_color_hint(blue, "top.shirt", qc)


@pytest.mark.parametrize(
    ("code", "calls"),
    [
        ("PROVIDER_5XX", 3),
        ("TIMEOUT", 2),
        ("RATE_LIMITED", 3),
        ("MALFORMED_OUTPUT", 3),
        ("CONTENT_REFUSED", 1),
        ("PROVIDER_ERROR", 1),
    ],
)
def test_review_only_retries_transient_free_checks(
    code: str, calls: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    from unittest.mock import Mock

    from PIL import Image

    engine = object.__new__(beta.Beta)
    router = Mock()
    engine.router = router
    waits: list[float] = []
    monkeypatch.setattr(beta.time, "sleep", waits.append)
    router.run_route.return_value = Mock(
        ok=False, error=beta.ErrorKind(code), error_detail="429", result=None, retry_after=None
    )
    with pytest.raises(beta.StopError, match="review_unavailable") as stop:
        engine.review([Image.new("RGB", (20, 20))], options("studio"))
    assert router.run_route.call_count == calls
    assert all(c.args[0].model.startswith("free/") for c in router.run_route.call_args_list)
    assert all(1 <= w <= beta.REVIEW_WAIT_MAX_S for w in waits)
    reason = stop.value.reason
    assert reason is not None
    assert reason["stage"] == "review" and reason["tries"] == calls and not reason["paid"]
    assert reason["error"] == code and reason["detail"] == "429"


def test_review_retry_stops_at_the_start_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    from unittest.mock import Mock

    from PIL import Image

    engine = object.__new__(beta.Beta)
    engine.router = router = Mock()
    clock = iter([0.0, 100.0, 100.0])
    monkeypatch.setattr(beta.time, "monotonic", lambda: next(clock))
    monkeypatch.setattr(beta.time, "sleep", lambda _: None)
    router.run_route.return_value = Mock(
        ok=False, error=beta.ErrorKind.RATE_LIMITED, error_detail="", result=None, retry_after=30
    )
    with pytest.raises(beta.StopError, match="review_unavailable"):
        engine.review([Image.new("RGB", (20, 20))], options("studio"))
    assert router.run_route.call_count == 1


def test_review_recovers_and_reports_photo_codes(monkeypatch: pytest.MonkeyPatch) -> None:
    from unittest.mock import Mock

    from PIL import Image

    engine = object.__new__(beta.Beta)
    engine.router = router = Mock()
    monkeypatch.setattr(beta.time, "sleep", lambda _: None)
    good = dict(garments_allowed=True, one_adult_front=False, framing="FULL_BODY")
    broken = Mock(
        ok=True, result=Mock(json={"garments_allowed": "yes"}), error=None, retry_after=None
    )
    router.run_route.side_effect = [broken, Mock(ok=True, result=Mock(json=good), error=None)]
    with pytest.raises(beta.StopError, match="photo") as stop:
        engine.review([Image.new("RGB", (20, 20))] * 2, options("tryon"))
    assert router.run_route.call_count == 2
    assert stop.value.reason is not None
    assert stop.value.reason["error"] == "PERSON_NOT_ACCEPTED" and stop.value.reason["tries"] == 2


def test_review_pays_once_only_after_free_quota(monkeypatch: pytest.MonkeyPatch) -> None:
    from unittest.mock import Mock

    from PIL import Image

    engine = object.__new__(beta.Beta)
    engine.router = router = Mock()
    monkeypatch.setattr(beta.time, "sleep", lambda _: None)
    router.run_route.return_value = Mock(
        ok=False,
        error=beta.ErrorKind.RATE_LIMITED,
        error_detail=beta.FREE_QUOTA_EXHAUSTED,
        result=None,
        retry_after=None,
    )
    with pytest.raises(beta.StopError, match="review_unavailable") as stop:
        engine.review([Image.new("RGB", (20, 20))], options("studio"))
    models = [c.args[0].model for c in router.run_route.call_args_list]
    assert models == ["free/" + beta.MODEL, beta.MODEL]
    assert stop.value.reason is not None and stop.value.reason["paid"] is True


def test_reason_codes_never_carry_free_text() -> None:
    assert beta.safe_detail("FREE_QUOTA_EXHAUSTED") == "FREE_QUOTA_EXHAUSTED"
    assert beta.safe_detail("503") == "503"
    for text in ("content is not JSON", "Bearer abc", "photo of x", "", None, "A" * 50):
        assert beta.safe_detail(text) is None
    assert beta.photo_problem({}, "tryon") == "INVALID_ANSWER"
    answer = dict(garments_allowed=True, one_adult_front=True, framing="HALF_BODY")
    assert beta.photo_problem(answer, "layers") == "FRAMING"
    assert beta.photo_problem({**answer, "garments_allowed": False}, "studio") == (
        "GARMENT_NOT_ALLOWED"
    )


def test_attempt_rows_name_the_refusing_checks() -> None:
    from ai_worker.qc import QcResult

    results = [
        QcResult("safety", "hard", "PASS", 0.01),
        QcResult("face_preservation", "hard", "FAIL", 0.61234567, ">= 0.66"),
        QcResult("garment_similarity", "soft", "BORDERLINE", 0.7),
        QcResult("outfit_context", "hard", "SKIPPED", detail="framing"),
    ]
    required = {"safety", "face_preservation", "color_delta_e"}
    assert beta.failed_checks(results, required) == [
        "face_preservation",
        "garment_similarity_borderline",
        "color_delta_e_missing",
    ]
    scores = beta.check_scores(results)
    assert scores["face_preservation"] == 0.6123 and scores["outfit_context"] is None


def test_stop_reason_reaches_the_state() -> None:
    from unittest.mock import Mock

    engine = Mock()
    engine.run.side_effect = beta.StopError("reserve", {"stage": "reserve", "error": "LOW_BALANCE"})
    job = {"cents": 1}
    result = beta.execute(engine, job, options())
    assert result == {"status": "reserve", "reason": {"stage": "reserve", "error": "LOW_BALANCE"}}
    engine.run.side_effect = beta.StopError("photo")
    assert beta.execute(engine, {"cents": 0}, options()) == {"status": "photo"}


@pytest.mark.parametrize("status", ["pass", "TIMEOUT", "blocked", "PROVIDER_5XX", "quality"])
def test_opt_in_model_fallback(status: str) -> None:
    opts = options("layers")
    opts.models.append("gpt-image-2.6-flare")
    assert not opts.stop_after(status)
    opts.fallback = True
    assert opts.stop_after(status) == (status != "quality")
    assert opts.estimate() == 17


def test_studio_review_requires_typed_free_verdict() -> None:
    from unittest.mock import Mock

    from PIL import Image

    engine = object.__new__(beta.Beta)
    router = Mock()
    engine.router = router
    photo = Image.new("RGB", (20, 20))
    router.run_route.return_value = Mock(ok=False)
    assert engine.inspect_product(photo, photo, "top.tshirt") == "unverified"
    assert router.run_route.call_count == 1
    assert router.run_route.call_args.args[0].model.startswith("free/")
    flags = dict(wrong_garment=False, changed_artwork=False, changed_construction=False)
    assert beta.detail_verdict(flags) == "pass"
    for field in flags:
        assert beta.detail_verdict({**flags, field: True}) == "detail"
        assert beta.detail_verdict({**flags, field: "false"}) == "unverified"
    assert beta.detail_verdict({}) == "unverified"


@pytest.mark.parametrize("recovers", [True, False])
def test_selector_retries_only_before_generation(
    monkeypatch: pytest.MonkeyPatch, recovers: bool
) -> None:
    worker = beta.Beta.__new__(beta.Beta)
    worker.config = worker.client = None
    calls = []

    def select(cents: int) -> str:
        calls.append(cents)
        if recovers and len(calls) == 2:
            return "selected"
        raise beta.PoolUnavailableError("offline")

    monkeypatch.setenv("APINEX_SOCKET", "socket")
    monkeypatch.setattr(beta, "select_key", select)
    monkeypatch.setattr(beta.time, "sleep", lambda _: None)
    monkeypatch.setattr(beta, "build_router", lambda *args, **kwargs: kwargs["api_keys"])
    if recovers:
        worker.check_balance(9)
        assert worker.router == {"APINEX_API_KEY": "selected"}
    else:
        with pytest.raises(beta.StopError, match="reserve"):
            worker.check_balance(9)
    assert calls == [9, 9]


@pytest.mark.parametrize(
    ("safety", "output_safe", "shown"),
    [("PASS", True, True), ("FAIL", True, False), ("PASS", False, False)],
)
def test_refused_tryon_is_shown_only_for_owner_review(
    safety: str, output_safe: bool, shown: bool
) -> None:
    import base64
    import io
    from unittest.mock import Mock

    import numpy as np
    from PIL import Image

    from ai_worker.prompts import Prompts
    from ai_worker.qc import QcResult, load_qc_config

    def photo(size: tuple[int, int]) -> bytes:
        pixels = np.random.default_rng(1).integers(40, 200, (size[1], size[0], 3), dtype=np.uint8)
        data = io.BytesIO()
        Image.fromarray(pixels).save(data, "PNG")
        return data.getvalue()

    engine = object.__new__(beta.Beta)
    engine.qc = qc = Mock()
    qc.config.input = load_qc_config().input
    qc.find_face = None
    qc.tryon_problem.return_value = None
    qc.evaluate.return_value = Mock(
        decision=Mock(verdict="FAIL"),
        results=[
            QcResult("safety", "hard", safety, 0.0),
            QcResult("output_valid", "hard", "PASS", 0.667),
            QcResult("color_delta_e", "hard", "PASS", 2.0),
            QcResult("face_preservation", "hard", "FAIL", 0.61),
        ],
    )
    checked: list[int] = []

    def safe(_: Image.Image) -> bool:
        checked.append(1)
        return output_safe or len(checked) <= 2  # two inputs, then the refused output

    engine.safe = safe  # type: ignore[method-assign]
    engine.check_balance = lambda cents: None  # type: ignore[method-assign]
    engine.review = lambda images, opts: None  # type: ignore[method-assign]
    engine.prompts = Prompts()
    engine.router = Mock()
    # A substituted answer: the file carries another vendor's C2PA manifest (ADR 0073).
    served = photo((600, 900)) + b"c2pa manifest signed by OpenAI"
    engine.router.run_route.return_value = Mock(ok=True, error=None, result=Mock(images=(served,)))
    job = {
        "id": "case",
        "person": base64.b64encode(photo((600, 900))).decode(),
        "garment": base64.b64encode(photo((700, 700))).decode(),
    }
    [row] = engine.run(job, options())
    assert row["status"] == ("blocked" if safety == "FAIL" else "quality")
    refused = ["face_preservation"] if safety == "PASS" else ["safety", "face_preservation"]
    assert row["failed"] == refused and row["checks"]["face_preservation"] == 0.61
    assert ("image" in row) is shown and row.get("review_only", False) is shown
    assert row["signers"] == ["openai"]
