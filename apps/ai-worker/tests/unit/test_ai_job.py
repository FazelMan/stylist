"""handle_ai_job with in-memory repo and storage, FakeAdapter and the shipped QC/prompts:
statuses, error codes, GenerationTrace rows, fencing and the job-level emergency switch."""

import io
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from PIL import Image, ImageFilter

from ai_worker.ai.job import AiDeps, Finish, RefRow, _error_code, handle_ai_job
from ai_worker.prompts import Prompts
from ai_worker.qc import QcOutput, QualityControl, load_qc_config
from ai_worker.queue import Job
from ai_worker.router import FakeAdapter, Router, build_router, job_key_hash, load_router_config
from ai_worker.router.router import Attempt, RouterOutcome
from ai_worker.router.types import ErrorKind, Route

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "qc"
GARMENT = (FIXTURES / "garment_red.png").read_bytes()


def person_png() -> bytes:
    im = Image.new("RGB", (600, 900), (230, 230, 230))
    im.paste((224, 172, 140), (250, 80, 350, 200))
    im.paste((60, 60, 60), (200, 220, 400, 800))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def blurry_png() -> bytes:
    im = Image.new("RGB", (800, 800), (120, 120, 120)).filter(ImageFilter.GaussianBlur(8))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


class MemStorage:
    def __init__(self, objects: dict[str, bytes]) -> None:
        self.objects = dict(objects)
        self.content_types: dict[str, str] = {}

    def get(self, key: str) -> bytes | None:
        return self.objects.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data
        self.content_types[key] = content_type

    def delete(self, keys: list[str]) -> None:
        for k in keys:
            self.objects.pop(k, None)

    def put_public(self, key: str, data: bytes, content_type: str) -> None:
        raise AssertionError("AI outputs never go to public-media")

    def delete_public(self, keys: list[str]) -> None:
        raise AssertionError


@dataclass
class MemRepo:
    refs: dict[str, RefRow]
    owns: bool = True
    finished: list[Finish] = field(default_factory=list)
    existing_traces: int = 0

    def load_refs(self, shop_id: str, media_ids: list[str]) -> dict[str, RefRow]:
        assert shop_id == "shop1"
        return {k: v for k, v in self.refs.items() if k in media_ids}

    def load_shopper_photo(self, shop_id: str, photo_id: str) -> RefRow | None:
        # M1.9: the shopper's photo (here the same rows; the test storage stands in for
        # shopper-private).
        assert shop_id == "shop1"
        return self.refs.get(photo_id)

    def trace_count(self, job: Job) -> int:
        return self.existing_traces

    def finish(self, job: Job, finish: Finish) -> bool:
        if finish.status != "FAILED":
            assert finish.traces, "no SUCCEEDED without trace (CLAUDE.md rule 11)"
        if not self.owns:
            return False
        self.finished.append(finish)
        return True


class Licensed:
    available = True

    def __init__(self, score: float) -> None:
        self._score = score

    def score(self, qc_in: object, out: QcOutput) -> float:
        return self._score


def job(job_type: str = "STUDIO_DRESS", refs: list[dict[str, str]] | None = None) -> Job:
    return Job(
        id="job1",
        shop_id="shop1",
        type=job_type,
        input={
            "refs": refs
            or [{"mediaId": "p1", "role": "PERSONA"}, {"mediaId": "g1", "role": "GARMENT"}],
            "structured": {"category": "women.tops.shirt", "lengthClass": "REGULAR"},
            "details": "دکمه‌های صدفی",
        },
        attempts=1,
        max_attempts=3,
        queue_ms=1234,
        traceparent=None,
    )


def deps(
    script: dict[str, str] | None = None,
    *,
    repo: MemRepo | None = None,
    storage: MemStorage | None = None,
    backends: dict[str, Licensed] | None = None,
    providers_override: dict[str, object] | None = None,
) -> tuple[AiDeps, FakeAdapter, MemRepo, MemStorage]:
    fake = FakeAdapter(script)
    repo = repo or MemRepo(
        {"p1": RefRow("p1", "shops/shop1/p1.png"), "g1": RefRow("g1", "shops/shop1/g1.png")}
    )
    storage = storage or MemStorage(
        {"shops/shop1/p1.png": person_png(), "shops/shop1/g1.png": GARMENT}
    )

    def router_for() -> Router:
        config = load_router_config(providers_override=providers_override)
        return build_router(config, fake=True, fake_adapter=fake)

    d = AiDeps(
        repo=repo,
        storage=storage,
        router_for=router_for,
        qc=QualityControl(load_qc_config(), backends),
        prompts=Prompts(),
        worker_version="sha-test",
        fake=True,
        shopper_storage=storage,
    )
    return d, fake, repo, storage


def test_success_writes_output_trace_and_qc() -> None:
    d, fake, repo, storage = deps()
    assert handle_ai_job(job(), d) == "SUCCEEDED"
    (fin,) = repo.finished
    assert fin.status == "SUCCEEDED" and fin.error_code is None
    (key,) = fin.output_keys
    assert key == "shops/shop1/jobs/job1/a1-0.webp" and key in storage.objects
    with Image.open(io.BytesIO(storage.objects[key])) as out:
        assert out.size[0] * 3 == out.size[1] * 2 and out.size[0] >= 1024
    assert fin.qc["outputs"][0]["key"] == key and fin.qc["outputs"][0]["width"] == 1024
    assert fin.qc["promptVersion"] == "garment_on_model/default@10+collage@1"
    assert fin.qc["qcConfigVersion"] == "qc-2026-12-16.6"
    (trace,) = fin.traces
    assert trace.attempt == 1 and trace.output_key == key and trace.final_verdict == "PASS"
    assert trace.adapter.startswith("fake:apinex/openai_images")
    assert any(r["check"] == "color_delta_e" for r in trace.qc_results)
    common = fin.trace_common
    assert common["workerVersion"] == "sha-test" and common["queueMs"] == 1234
    assert len(common["inputHashes"]) == 2
    assert common["structuredInput"]["details"] == "دکمه‌های صدفی"
    assert common["experimentKey"] is None  # no experiment (ADR 0018)
    assert len(fake.calls) == 1


def test_fallback_records_one_trace_per_attempt() -> None:
    d, fake, repo, _ = deps(
        {
            "apinex:grok-imagine-2": "timeout",
            "apinex:free/grok-imagine-2": "refused",
        }
    )
    # garment_on_model has three rounds (ADR 0063): the paid id, its free/ twin, the paid id again.
    outcome = handle_ai_job(job(), d)
    assert len(fake.calls) == 3
    (fin,) = repo.finished
    assert outcome == fin.error_code and outcome in ("PROVIDER_TIMEOUT", "CONTENT_REFUSED")
    assert fin.status == "FAILED" and fin.output_keys == []
    assert [t.fallback_reason for t in fin.traces] == ["TIMEOUT", "CONTENT_REFUSED", None]
    assert {t.final_verdict for t in fin.traces} == {"FAIL"}


def test_fallback_to_second_route_succeeds() -> None:
    d, _fake, repo, _ = deps({"*": "ok", "apinex:nano-banana-3": "timeout"})
    j = job(
        "CONSUMER_TRYON",
        [{"mediaId": "p1", "role": "PERSON"}, {"mediaId": "g1", "role": "GARMENT"}],
    )
    assert handle_ai_job(j, d) == "SUCCEEDED"
    (fin,) = repo.finished
    assert [t.fallback_reason for t in fin.traces] == ["TIMEOUT", None]
    assert fin.traces[1].output_key is not None and fin.traces[0].output_key is None
    assert fin.provider_model == "gpt-image-2.6-flare"


@pytest.mark.parametrize(
    ("behaviour", "code"),
    [("timeout", "PROVIDER_TIMEOUT"), ("refused", "CONTENT_REFUSED"), ("5xx", "PROVIDER_ERROR")],
)
def test_final_error_codes(behaviour: str, code: str) -> None:
    d, _, repo, _ = deps({"*": behaviour})
    assert handle_ai_job(job(), d) == code
    assert repo.finished[0].error_code == code


def test_an_answer_of_another_model_is_not_reported_as_an_outage() -> None:
    # ADR 0084: the provider answered, with a picture that was refused; it is not down.
    route = Route(provider="apinex", protocol="openai_images", model="nano")
    attempt = Attempt(1, route, "none", error=ErrorKind.MODEL_SUBSTITUTED)
    outcome = RouterOutcome("garment_on_model", "v", [attempt])
    assert _error_code(outcome) == "MODEL_SUBSTITUTED"


def test_failed_attempts_keep_the_adapter_code_in_job_qc() -> None:
    # A terminal provider error is diagnosable from the job alone: the fixed adapter code
    # (here the fake's "fake timeout"/"fake 503"), never a response body.
    d, _, repo, _ = deps({"*": "timeout", "apinex:free/grok-imagine-2": "5xx"})
    handle_ai_job(job(), d)
    attempts = repo.finished[0].qc["attempts"]
    assert {a["errorDetail"] for a in attempts} <= {"fake timeout", "fake 503"}
    assert all(a["errorDetail"] for a in attempts)


def test_trace_attempt_numbers_continue_after_earlier_runs() -> None:
    d, _, repo, _ = deps(
        repo=MemRepo(
            {"p1": RefRow("p1", "shops/shop1/p1.png"), "g1": RefRow("g1", "shops/shop1/g1.png")},
            existing_traces=2,
        )
    )
    handle_ai_job(job(), d)
    assert repo.finished[0].traces[0].attempt == 3


def test_the_studio_takes_a_blurry_photo() -> None:
    """Owner request 2026-12-22 (ADR 0085): the merchant's photo is used as it is."""
    storage = MemStorage({"shops/shop1/p1.png": person_png(), "shops/shop1/g1.png": blurry_png()})
    d, fake, _repo, _ = deps(storage=storage)
    assert handle_ai_job(job(), d) == "SUCCEEDED"
    assert len(fake.calls) == 1


def test_a_broken_input_file_fails_without_provider_call() -> None:
    storage = MemStorage({"shops/shop1/p1.png": person_png(), "shops/shop1/g1.png": b"no picture"})
    d, fake, repo, _ = deps(storage=storage)
    assert handle_ai_job(job(), d) == "INPUT_QUALITY_LOW"
    assert fake.calls == [] and repo.finished[0].traces == []
    assert repo.finished[0].qc["input"]["reason"] == "corrupt"


def test_missing_reference_is_invalid_input() -> None:
    d, fake, _repo, _ = deps(repo=MemRepo({"g1": RefRow("g1", "shops/shop1/g1.png")}))
    assert handle_ai_job(job(), d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_malformed_job_input_is_invalid() -> None:
    d, _fake, _repo, _ = deps()
    bad = Job("job1", "shop1", "STUDIO_DRESS", {"refs": []}, 1, 3)
    assert handle_ai_job(bad, d) == "JOB_INPUT_INVALID"


def test_borderline_qc_needs_review_in_studio() -> None:
    d, _, repo, _ = deps(backends={"garment_similarity": Licensed(0.7)})
    assert handle_ai_job(job(), d) == "NEEDS_REVIEW"
    assert repo.finished[0].traces[0].final_verdict == "BORDERLINE"


def test_borderline_tryon_is_delivered_with_label() -> None:
    d, _, repo, _ = deps(backends={"garment_similarity": Licensed(0.7)})
    j = job(
        "CONSUMER_TRYON",
        [{"mediaId": "p1", "role": "PERSON"}, {"mediaId": "g1", "role": "GARMENT"}],
    )
    assert handle_ai_job(j, d) == "SUCCEEDED"
    assert repo.finished[0].qc["label"] == "DETAILS_MAY_DIFFER"


def test_qc_failure_on_every_route_is_qc_failed() -> None:
    # Face check fails on every candidate of a try-on: hard fail, fallback, then QC_FAILED.
    d, _fake, repo, _ = deps(backends={"face_preservation": Licensed(0.1)})
    j = job(
        "CONSUMER_TRYON",
        [{"mediaId": "p1", "role": "PERSON"}, {"mediaId": "g1", "role": "GARMENT"}],
    )
    assert handle_ai_job(j, d) == "QC_FAILED"
    assert [t.fallback_reason for t in repo.finished[0].traces] == ["QC_HARD_FAIL", None]
    assert repo.finished[0].output_keys == []


def test_nsfw_is_content_blocked() -> None:
    d, _, _repo, _ = deps(backends={"safety": Licensed(0.99)})
    assert handle_ai_job(job(), d) == "CONTENT_BLOCKED"


def test_tryon_never_reaches_a_killed_provider() -> None:
    d, fake, repo, _ = deps(providers_override={"apinex": {"allows_personal_images": False}})
    j = job(
        "CONSUMER_TRYON",
        [{"mediaId": "p1", "role": "PERSON"}, {"mediaId": "g1", "role": "GARMENT"}],
    )
    assert handle_ai_job(j, d) == "PROVIDER_ERROR"
    assert fake.calls == [] and repo.finished[0].traces == []
    assert {s["reason"] for s in repo.finished[0].qc["skipped"]} == {"PERSONAL_IMAGES_BLOCKED"}


def test_lost_lock_leaves_no_output_behind() -> None:
    repo = MemRepo(
        {"p1": RefRow("p1", "shops/shop1/p1.png"), "g1": RefRow("g1", "shops/shop1/g1.png")},
        owns=False,
    )
    d, _, _, storage = deps(repo=repo)
    before = set(storage.objects)
    assert handle_ai_job(job(), d) == "lock-lost"
    assert set(storage.objects) == before


def test_request_carries_hashed_job_id_and_role_order() -> None:
    seen = []

    class Spy(FakeAdapter):
        def run(self, req, route):  # type: ignore[no-untyped-def]
            seen.append(req)
            return super().run(req, route)

    d, _, _, _ = deps()
    spy = Spy()
    d.router_for = lambda: build_router(load_router_config(), fake=True, fake_adapter=spy)
    handle_ai_job(job(), d)
    (req,) = seen
    assert req.user_ref == job_key_hash("job1")
    # APInex sees only the first image: the references go as one collage, in role order, and the
    # prompt maps "Image k" to panel k (compose_refs, P0.3).
    assert [img.role for img in req.images] == ["PERSONA"] and len(req.images) == 1
    assert req.prompt.startswith("The input is one picture made of 2 panels")
    assert "Image 1 is the model. Image 2 is the garment." in req.prompt
    assert "دکمه‌های صدفی" in req.prompt
    assert "shop1" not in req.prompt
