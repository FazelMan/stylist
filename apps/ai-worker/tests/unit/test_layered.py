"""M3.4 (ADR 0032) in the worker: a layered try-on puts the pieces on in layer order, checks the
final image against every piece and shows nothing partial; a swap starts from the stored step under
the swapped piece. FakeAdapter only (no network)."""

from typing import Any

from test_ai_job import GARMENT, Licensed, MemStorage, deps, person_png
from test_tryon_worker import ShopperRepo

from ai_worker.ai.job import RefRow, handle_ai_job
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.queue import Job

TROUSERS = {"category": "bottom.trousers", "garmentKind": "BOTTOM"}
COAT = {"category": "outer.coat", "garmentKind": "OUTERWEAR"}
REFS = [
    {"mediaId": "photo1", "role": "PERSON"},
    {"mediaId": "g1", "role": "GARMENT"},
    {"mediaId": "g2", "role": "GARMENT"},
]
LAYERS = [
    {"garment": 0, "layer": "BOTTOM", "structured": TROUSERS},
    {"garment": 1, "layer": "OUTER", "structured": COAT},
]


def layered_job(
    layers: list[dict[str, Any]] | None = None,
    start_from: dict[str, Any] | None = None,
    job_type: str = "CONSUMER_TRYON",
) -> Job:
    return Job(
        id="job1",
        shop_id="shop1",
        type=job_type,
        input={
            "refs": REFS,
            "structured": TROUSERS,
            "layers": layers or LAYERS,
            "startFrom": start_from,
        },
        attempts=1,
        max_attempts=3,
        queue_ms=10,
        traceparent=None,
    )


def setup(
    script: dict[str, str] | None = None, extra: dict[str, bytes] | None = None, **kw: Any
) -> tuple[Any, Any, ShopperRepo, MemStorage]:
    repo = ShopperRepo(
        {"g1": RefRow("g1", "shops/shop1/g1.png"), "g2": RefRow("g2", "shops/shop1/g2.png")},
        photos={"photo1": RefRow("photo1", "p/abc")},
    )
    shop_store = MemStorage({"shops/shop1/g1.png": GARMENT, "shops/shop1/g2.png": GARMENT})
    shopper = MemStorage({"p/abc": person_png(), **(extra or {})})
    d, fake, _, _ = deps(script, repo=repo, storage=shop_store, **kw)
    d.shopper_storage = shopper
    return d, fake, repo, shopper


class FinalCheckFails:
    """The real QC, except that the coat fails when the final image is checked (2nd evaluation of
    the coat): the step itself passed."""

    def __init__(self, real: QualityControl) -> None:
        self.real = real
        self.bad = QualityControl(load_qc_config(), {"face_preservation": Licensed(0.05)})
        self.coat_calls = 0

    def __getattr__(self, name: str) -> Any:
        return getattr(self.real, name)

    def evaluate(self, q: Any, images: tuple[bytes, ...]) -> Any:
        if q.structured.get("category") == "outer.coat":
            self.coat_calls += 1
            if self.coat_calls >= 2:
                return self.bad.evaluate(q, images)
        return self.real.evaluate(q, images)


def tryon_keys(store: MemStorage) -> list[str]:
    return sorted(k for k in store.objects if k.startswith("tryon/"))


def test_pieces_go_on_in_layer_order_and_the_final_image_is_the_result() -> None:
    d, fake, repo, shopper = setup()
    assert handle_ai_job(layered_job(), d) == "SUCCEEDED"
    (fin,) = repo.finished
    assert len(fake.calls) == 2, "one try-on step per piece"
    assert fin.output_keys[0].startswith("tryon/job1/a1-s1."), "the last step is the result"
    assert fin.output_keys[1].startswith("tryon/job1/a1-s0.")
    assert all(k in shopper.objects for k in fin.output_keys)
    assert [s["layer"] for s in fin.qc["steps"]] == ["BOTTOM", "OUTER"]
    # Item 2: the final image was checked against every piece.
    assert {c["piece"] for c in fin.qc["checks"]} == {0, 1}
    # Rule 11: a trace per attempt of every step, tagged with its step.
    assert len(fin.traces) == 2
    assert {r["step"] for t in fin.traces for r in t.qc_results} == {0, 1}
    assert fin.trace_common["structuredInput"]["layered"].startswith("layered-")


def test_one_piece_failing_the_final_check_fails_all_and_leaves_nothing() -> None:
    d, _, repo, shopper = setup()
    d.qc = FinalCheckFails(d.qc)
    assert handle_ai_job(layered_job(), d) == "QC_FAILED"
    (fin,) = repo.finished
    assert fin.status == "FAILED" and fin.output_keys == []
    assert fin.qc["failedPiece"] == 1
    assert tryon_keys(shopper) == [], "no partial result or step image survives"


def test_a_failed_step_fails_the_job_without_any_image() -> None:
    d, _, repo, shopper = setup({"*": "5xx"})
    assert handle_ai_job(layered_job(), d) == "PROVIDER_ERROR"
    assert repo.finished[0].output_keys == []
    assert tryon_keys(shopper) == []


def test_a_swap_starts_from_the_locked_step_and_makes_only_the_rest() -> None:
    locked = "tryon/old1/a1-s0.webp"
    d, fake, repo, shopper = setup(extra={locked: person_png()})
    start = {"jobId": "old1", "step": 1, "key": locked}
    assert handle_ai_job(layered_job(start_from=start), d) == "SUCCEEDED"
    assert len(fake.calls) == 1, "the locked piece is not generated again"
    (fin,) = repo.finished
    assert [s["step"] for s in fin.qc["steps"]] == [0, 1]
    # The locked image is kept under this job too: a later swap of this result can lock it again.
    lock = fin.qc["steps"][0]["key"]
    assert lock.startswith("tryon/job1/") and lock in fin.output_keys
    assert shopper.objects[lock] == person_png()
    assert fin.trace_common["structuredInput"]["startFrom"] == 1
    assert shopper.objects[locked] == person_png(), "the earlier job's step is untouched"


def test_a_start_outside_its_own_job_or_missing_is_refused_without_a_call() -> None:
    d, fake, _, _ = setup(extra={"p/other": person_png()})
    start = {"jobId": "old1", "step": 1, "key": "p/other"}
    assert handle_ai_job(layered_job(start_from=start), d) == "JOB_INPUT_INVALID"
    gone = {"jobId": "old1", "step": 1, "key": "tryon/old1/a1-s0.webp"}
    assert handle_ai_job(layered_job(start_from=gone), d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_layers_out_of_order_or_on_one_layer_are_refused() -> None:
    d, fake, _, _ = setup()
    reversed_ = [
        {"garment": 0, "layer": "OUTER", "structured": COAT},
        {"garment": 1, "layer": "BOTTOM", "structured": TROUSERS},
    ]
    same = [
        {"garment": 0, "layer": "TOP", "structured": COAT},
        {"garment": 1, "layer": "TOP", "structured": COAT},
    ]
    assert handle_ai_job(layered_job(reversed_), d) == "JOB_INPUT_INVALID"
    assert handle_ai_job(layered_job(same), d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_layers_only_for_a_shopper_try_on() -> None:
    d, fake, _, _ = setup()
    assert handle_ai_job(layered_job(job_type="STUDIO_DRESS"), d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_a_killed_provider_is_never_reached_by_any_step() -> None:
    d, fake, _repo, shopper = setup(
        providers_override={"apinex": {"allows_personal_images": False}}
    )
    assert handle_ai_job(layered_job(), d) == "PROVIDER_ERROR"
    assert fake.calls == []
    assert tryon_keys(shopper) == []
