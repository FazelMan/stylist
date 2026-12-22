"""M1.7 ب simple studio tools in the worker: STUDIO_MODEL_CREATE makes one full-length image of a
fictional model; STUDIO_DRESS describes a persona without a photo; STUDIO_PRODUCT_SHOT uses the
merchant's background. FakeAdapter only (no network)."""

from typing import Any

from test_ai_job import GARMENT, Licensed, MemRepo, MemStorage, deps
from test_photoshoot import shot_job

from ai_worker.ai.job import RefRow, handle_ai_job
from ai_worker.ai.photoshoot import handle_model_create
from ai_worker.router.types import GenerationRequest

DESCRIPTION = {
    "gender": "FEMALE",
    "ageBand": "26_35",
    "heightCm": 167,
    "bodyShape": "SLIM",
    "skinTone": "MEDIUM",
    "hair": "COVERED",
}


def capture(fake: Any) -> list[GenerationRequest]:
    """Requests the FakeAdapter received (it only logs route keys)."""
    seen: list[GenerationRequest] = []
    real = fake.run

    def run(req: GenerationRequest, route: Any) -> Any:
        seen.append(req)
        return real(req, route)

    fake.run = run
    return seen


def model_input(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {"personaId": "persona1", "description": DESCRIPTION, "text": None}
    base.update(over)
    return base


def garment_deps():  # type: ignore[no-untyped-def]
    repo = MemRepo({"g1": RefRow("g1", "shops/shop1/g1.png")})
    storage = MemStorage({"shops/shop1/g1.png": GARMENT})
    return deps(None, repo=repo, storage=storage)


def studio_input(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "refs": [{"mediaId": "g1", "role": "GARMENT"}],
        "structured": {"category": "women.tops.shirts"},
        "details": None,
        "persona": None,
        "background": None,
        "studio": {
            "productId": "prod1",
            "colorName": None,
            "personaId": "public-persona-f1",
            "noReferenceAngle": False,
            "regenerateOf": None,
        },
    }
    base.update(over)
    return base


def test_model_create_makes_one_jpeg_with_a_trace() -> None:
    d, fake, repo, storage = garment_deps()
    seen = capture(fake)
    assert handle_model_create(shot_job(model_input(), "STUDIO_MODEL_CREATE"), d) == "SUCCEEDED"
    fin = repo.finished[0]
    assert len(fin.output_keys) == 1
    assert storage.content_types[fin.output_keys[0]] == "image/jpeg"
    assert len(fake.calls) == 1
    req = seen[0]
    assert req.images == ()
    assert "a woman around thirty, 167 cm tall, slim build" in req.prompt
    assert "Not a real person." in req.prompt
    assert fin.qc["promptVersion"] == "model_create/default@5"
    # @4 (owner request 2026-12-20): a natural pose, a warm expression and catalogue styling.
    assert "never stiff" in req.prompt
    assert "standing straight" not in req.prompt
    assert "Styling: soft natural makeup" in req.prompt
    assert "provenanceKept" in fin.qc["outputs"][0]
    assert fin.trace_common["structuredInput"]["personaId"] == "persona1"
    assert fin.trace_common["structuredInput"]["hasText"] is False
    # A provider call and the finishing step each have a trace row.
    assert [t.adapter.split("/")[0] for t in fin.traces][-1] == "local"


def test_model_create_refuses_a_likeness_request_before_any_call() -> None:
    d, fake, repo, _ = garment_deps()
    job = shot_job(model_input(text="look like a famous actress"), "STUDIO_MODEL_CREATE")
    assert handle_model_create(job, d) == "CONTENT_REFUSED"
    assert fake.calls == []
    assert repo.finished[0].output_keys == []


def test_model_create_invalid_input() -> None:
    d, fake, _, _ = garment_deps()
    job = shot_job({"personaId": "p"}, "STUDIO_MODEL_CREATE")
    assert handle_model_create(job, d) == "JOB_INPUT_INVALID"
    assert fake.calls == []


def test_model_create_provider_failure() -> None:
    repo = MemRepo({})
    d, _, repo, _ = deps({"*": "5xx"}, repo=repo, storage=MemStorage({}))
    assert (
        handle_model_create(shot_job(model_input(), "STUDIO_MODEL_CREATE"), d) == "PROVIDER_ERROR"
    )
    assert repo.finished[0].output_keys == []


def test_dress_describes_a_persona_without_a_photo() -> None:
    d, fake, repo, _ = garment_deps()
    seen = capture(fake)
    job = shot_job(studio_input(persona=DESCRIPTION), "STUDIO_DRESS")
    assert handle_ai_job(job, d) == "SUCCEEDED"
    prompt = seen[0].prompt
    assert "worn by a fictional fashion model: a woman around thirty" in prompt
    assert "hair covered by a plain headscarf" in prompt
    assert repo.finished[0].qc["promptVersion"].startswith("garment_on_model/default@10")


def test_product_shot_uses_the_chosen_background() -> None:
    d, fake, _, _ = garment_deps()
    seen = capture(fake)
    job = shot_job(
        studio_input(background={"kind": "BRAND", "hex": "#B02C34"}), "STUDIO_PRODUCT_SHOT"
    )
    assert handle_ai_job(job, d) == "SUCCEEDED"
    assert "on a plain studio background in the colour #B02C34" in seen[-1].prompt


def test_old_inputs_without_the_new_fields_still_parse() -> None:
    d, _, _, _ = garment_deps()
    inp = studio_input()
    for k in ("persona", "background", "studio"):
        inp.pop(k)
    assert handle_ai_job(shot_job(inp, "STUDIO_DRESS"), d) == "SUCCEEDED"


def test_dress_refuses_details_naming_a_famous_person_before_any_call() -> None:
    d, fake, repo, _ = garment_deps()
    job = shot_job(studio_input(details="مدل شبیه بازیگر معروف باشد"), "STUDIO_DRESS")
    assert handle_ai_job(job, d) == "CONTENT_REFUSED"
    assert fake.calls == []
    assert repo.finished[0].output_keys == []


def test_dress_details_with_an_ordinary_comparison_still_run() -> None:
    d, _, _, _ = garment_deps()
    job = shot_job(studio_input(details="یقه مثل عکس دوم است"), "STUDIO_DRESS")
    assert handle_ai_job(job, d) == "SUCCEEDED"


# ---------- M2.5 (ADR 0024) ----------


def test_garment_extract_asks_for_the_garment_alone() -> None:
    d, fake, repo, _ = garment_deps()
    seen = capture(fake)
    job = shot_job(
        studio_input(
            background={"kind": "WHITE", "hex": "#FFFFFF"},
            edit={"pose": None, "scene": None, "extractStyle": "FLAT"},
        ),
        "STUDIO_GARMENT_EXTRACT",
    )
    assert handle_ai_job(job, d) == "SUCCEEDED"
    prompt = seen[0].prompt
    assert "flat lay seen from above" in prompt
    assert "nothing of the person may remain" in prompt
    assert repo.finished[0].qc["promptVersion"] == "garment_extract/default@1"
    assert repo.finished[0].trace_common["structuredInput"]["capability"] == "garment_extract"


def test_restyle_changes_only_pose_and_scene_and_checks_the_face() -> None:
    # The model photo is the face reference: a licensed face model that sees another face
    # rejects every candidate (hard), so the job fails instead of publishing a new face.
    inp = studio_input(
        refs=[{"mediaId": "p1", "role": "PERSONA"}],
        edit={"pose": "WALKING", "scene": "CAFE", "extractStyle": None},
    )
    d, fake, repo, _ = deps(None)
    seen = capture(fake)
    assert handle_ai_job(shot_job(inp, "STUDIO_RESTYLE"), d) == "SUCCEEDED"
    prompt = seen[0].prompt
    assert "walking towards the camera" in prompt
    assert "a bright modern cafe interior" in prompt
    assert "Do not change the person's face" in prompt
    checks = {c["check"]: c["verdict"] for c in repo.finished[0].qc["checks"]}
    assert checks["face_preservation"] == "SKIPPED"  # no licensed face model yet (ADR 0024)

    d, _, repo, _ = deps(None, backends={"face_preservation": Licensed(0.2)})
    assert handle_ai_job(shot_job(inp, "STUDIO_RESTYLE"), d) == "QC_FAILED"
    assert repo.finished[0].output_keys == []


def test_dress_with_a_persona_photo_checks_the_face_in_the_studio() -> None:
    inp = studio_input(
        refs=[{"mediaId": "p1", "role": "PERSONA"}, {"mediaId": "g1", "role": "GARMENT"}]
    )
    d, _, repo, _ = deps(None, backends={"face_preservation": Licensed(0.9)})
    assert handle_ai_job(shot_job(inp, "STUDIO_DRESS"), d) == "SUCCEEDED"
    checks = {c["check"]: c["verdict"] for c in repo.finished[0].qc["checks"]}
    assert checks["face_preservation"] == "PASS"
    d, _, _, _ = deps(None, backends={"face_preservation": Licensed(0.1)})
    assert handle_ai_job(shot_job(inp, "STUDIO_DRESS"), d) == "QC_FAILED"


def test_rack_sends_every_garment_in_one_collage() -> None:
    repo = MemRepo({f"g{i}": RefRow(f"g{i}", f"shops/shop1/g{i}.png") for i in range(1, 4)})
    storage = MemStorage({f"shops/shop1/g{i}.png": GARMENT for i in range(1, 4)})
    d, fake, repo, _ = deps(None, repo=repo, storage=storage)
    seen = capture(fake)
    inp = studio_input(
        refs=[{"mediaId": f"g{i}", "role": "GARMENT"} for i in range(1, 4)],
        structured={"category": "rack"},
        edit={"pose": None, "scene": "BOUTIQUE", "extractStyle": None},
    )
    assert handle_ai_job(shot_job(inp, "STUDIO_RACK"), d) == "SUCCEEDED"
    assert len(seen[0].images) == 1  # compose_refs: one side-by-side collage
    assert "all 3 garments hanging side by side" in seen[0].prompt
    assert "clothing boutique" in seen[0].prompt
    checks = {c["check"] for c in repo.finished[0].qc["checks"]}
    assert "face_preservation" not in checks
