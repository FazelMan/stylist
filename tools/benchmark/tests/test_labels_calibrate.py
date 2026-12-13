"""P0.4: the offline label sheet, the raters' answers (JSON or pasted code), the calibration of
QC thresholds against them, and the retry of transient provider errors."""

import json
import re
from pathlib import Path

import pytest
from ai_worker.router import Attempt, ErrorKind

from benchmark.__main__ import EXIT_CONFIG, EXIT_OK, main
from benchmark.calibrate import (
    Item,
    agreement,
    calibrate,
    kappa,
)
from benchmark.labels import QUESTIONS, LabelError, RaterLabels, read_labels
from benchmark.manifest import load_manifest
from benchmark.routes import resolve_routes
from benchmark.runner import build_env, run_benchmark

AX_FREE = "apinex:grok-imagine-2"


@pytest.fixture
def run_dir(sample3: Path, tmp_path: Path) -> Path:
    out = tmp_path / "run"
    code = main(
        [
            "run",
            "--manifest",
            str(sample3),
            "--capability",
            "garment_on_model",
            "--routes",
            AX_FREE,
            "--out",
            str(out),
        ]
    )
    assert code == EXIT_OK
    return out


def _sheet(run_dir: Path) -> tuple[str, list[str]]:
    assert main(["label-sheet", "--run", str(run_dir), "--title", "داوری آزمایشی"]) == EXIT_OK
    page = (run_dir / "label" / "index.html").read_text(encoding="utf-8")
    keys = json.loads((run_dir / "label" / "items.json").read_text(encoding="utf-8"))
    sheet = re.search(r'"sheet": "([0-9a-f]{12})"', page)
    assert sheet is not None
    return sheet.group(1), keys


def test_label_sheet_is_offline_and_lists_every_output(run_dir: Path) -> None:
    sheet, keys = _sheet(run_dir)
    page = (run_dir / "label" / "index.html").read_text(encoding="utf-8")
    assert len(keys) == 3 and all(
        k.endswith(f"|{AX_FREE.replace(':', ':openai_images:')}|1") for k in keys
    )
    assert "http://" not in page and "https://" not in page  # rule 9: nothing external
    assert "داوری آزمایشی" in page and "قابل انتشار است" in page
    imgs = re.findall(r"img/\d{4}\.jpg", page)
    assert imgs and all((run_dir / "label" / i).is_file() for i in set(imgs))
    assert len(sheet) == 12


def test_label_sheet_without_outputs_is_an_error(tmp_path: Path) -> None:
    (tmp_path / "results.csv").write_text(
        "case_id,route,seed,status,output,tags\n", encoding="utf-8"
    )
    assert main(["label-sheet", "--run", str(tmp_path)]) == EXIT_CONFIG


def test_pasted_code_and_json_read_the_same(tmp_path: Path) -> None:
    keys = ["a|r|1", "b|r|1"]
    code = tmp_path / "code.txt"
    code.write_text("rater=Ali sheet=0123456789ab n=2\n0:111111\n1:101110:LENGTH_CHANGED\n")
    as_code = read_labels(code, keys)
    js = tmp_path / "labels.json"
    js.write_text(
        json.dumps(
            {
                "rater": "Ali",
                "sheet": "0123456789ab",
                "labels": {
                    "a|r|1": {"answers": dict.fromkeys(QUESTIONS, True), "reasons": []},
                    "b|r|1": {
                        "answers": dict(
                            zip(QUESTIONS, [True, False, True, True, True, False], strict=True)
                        ),
                        "reasons": ["LENGTH_CHANGED"],
                    },
                },
            }
        )
    )
    as_json = read_labels(js, keys)
    assert as_code.answers == as_json.answers and as_code.reasons == as_json.reasons
    assert as_code.answers["b|r|1"]["shapeOk"] is False
    assert as_code.reasons["b|r|1"] == ["LENGTH_CHANGED"]


@pytest.mark.parametrize(
    "text",
    [
        "0:111111",  # no header
        "rater=A sheet=0123456789ab\n5:111111",  # not on the sheet
        "rater=A sheet=0123456789ab\n0:11111",  # five answers
        "rater=A sheet=0123456789ab\n0:111111:NOT_A_CODE",
    ],
)
def test_bad_codes_are_refused(tmp_path: Path, text: str) -> None:
    path = tmp_path / "code.txt"
    path.write_text(text)
    with pytest.raises(LabelError):
        read_labels(path, ["a|r|1"])


def _item(i: int, *, delta_e: float, color_ok: bool, publishable: bool, verdict: str) -> Item:
    checks: dict[str, tuple[str | None, float | None]] = {
        "color_delta_e": ("FAIL" if delta_e > 10 else "PASS", delta_e),
        "garment_similarity": ("SKIPPED", None),
        "top_length": ("SKIPPED", None),
        "leg_shape": ("SKIPPED", None),
        "face_preservation": ("PASS", 0.9),
        "logo_text": ("SKIPPED", None),
    }
    truth = dict.fromkeys(QUESTIONS, True) | {"colorOk": color_ok, "publishable": publishable}
    return Item(f"c{i}|r|1", verdict, checks, truth)


def test_calibration_measures_today_and_suggests_a_threshold() -> None:
    # Real colour defects all have delta E >= 6; today's FAIL (> 10) catches only two of six.
    items = [
        _item(i, delta_e=d, color_ok=ok, publishable=ok, verdict="FAIL" if d > 10 else "PASS")
        for i, (d, ok) in enumerate(
            [
                (2, True),
                (3, True),
                (4, True),
                (5, True),
                (6, False),
                (7, False),
                (8, False),
                (9, False),
                (12, False),
                (14, False),
                (3.5, True),
                (4.5, True),
            ]
        )
    ]
    result = calibrate(items)
    color = result["checks"]["color_delta_e"]  # type: ignore[index]
    assert color["defects"] == 6
    assert color["fail"]["precision"] == 1.0 and color["fail"]["recall"] == pytest.approx(2 / 6)
    assert color["suggested"] == {"threshold": 6, "precision": 1.0, "recall": 1.0}
    skipped = result["checks"]["garment_similarity"]  # type: ignore[index]
    assert skipped["scored"] == 0 and skipped["suggested"] is None
    sl = result["shape_or_length"]  # type: ignore[index]
    assert sl["target_met"] is False  # no shape/length detector scored anything
    pv = result["pass_vs_publishable"]  # type: ignore[index]
    assert pv["tp"] == 6 and pv["fp"] == 4 and pv["tn"] == 2


def test_two_raters_kappa_and_strict_truth(run_dir: Path, tmp_path: Path) -> None:
    sheet, _keys = _sheet(run_dir)
    a = tmp_path / "a.txt"
    b = tmp_path / "b.txt"
    a.write_text(f"rater=A sheet={sheet}\n0:111111\n1:111111\n2:011110\n")
    b.write_text(f"rater=B sheet={sheet}\n0:111111\n1:110111\n2:011110\n")
    assert main(["calibrate", "--run", str(run_dir), "--labels", str(a), str(b)]) == EXIT_OK
    report = json.loads((run_dir / "calibration" / "calibration.json").read_text())
    assert report["items"] == 3
    assert report["meta"]["raters"] == ["A", "B"]
    # Item 1: B saw a length defect, A did not -> the item counts as not ok.
    assert report["human_ok_rate"]["lengthOk"] == pytest.approx(2 / 3)
    assert report["meta"]["agreement"]["colorOk"]["kappa"] == 1.0
    md = (run_dir / "calibration" / "calibration.md").read_text(encoding="utf-8")
    assert "کالیبراسیون QC" in md and "P0.4" in md


def test_label_files_of_two_sheets_are_refused(run_dir: Path, tmp_path: Path) -> None:
    sheet, _ = _sheet(run_dir)
    a = tmp_path / "a.txt"
    b = tmp_path / "b.txt"
    a.write_text(f"rater=A sheet={sheet}\n0:111111\n")
    b.write_text("rater=B sheet=ffffffffffff\n0:111111\n")
    assert main(["calibrate", "--run", str(run_dir), "--labels", str(a), str(b)]) == EXIT_CONFIG


def test_kappa_and_agreement() -> None:
    assert kappa([True, False, True, False], [True, False, True, False]) == 1.0
    assert kappa([], []) is None
    assert kappa([True, True], [True, True]) is None  # no variance: undefined
    r1 = RaterLabels("A", "s", {"k": dict.fromkeys(QUESTIONS, True)})
    r2 = RaterLabels("B", "s", {"k": dict.fromkeys(QUESTIONS, True)})
    assert agreement([r1, r2])["colorOk"]["agree"] == 1.0
    assert agreement([r1]) == {}


def test_transient_errors_are_retried_and_counted(
    sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = build_env(fake=True)
    routes = resolve_routes(AX_FREE, "garment_on_model", env.router.config, research=False)
    real = env.router.run_route
    calls = {"n": 0}

    def flaky(route, build, evaluate, *, personal_images):  # type: ignore[no-untyped-def]
        calls["n"] += 1
        if calls["n"] % 2 == 1:  # every first call of a case answers 502
            failed = Attempt(1, route, "fake")
            failed.error, failed.error_detail = ErrorKind.PROVIDER_5XX, "502"
            return failed
        return real(route, build, evaluate, personal_images=personal_images)

    monkeypatch.setattr(env.router, "run_route", flaky)
    cases = load_manifest(sample3)
    rows = run_benchmark(cases, "garment_on_model", routes, 1, tmp_path / "out", env, retries=1)
    assert [r.status for r in rows] == ["OK"] * 3
    assert [r.attempts for r in rows] == [2, 2, 2]

    calls["n"] = 0
    no_retry = run_benchmark(cases, "garment_on_model", routes, 1, tmp_path / "o2", env)
    assert no_retry[0].status == "PROVIDER_5XX" and no_retry[0].attempts == 1


def test_rescore_recomputes_qc_without_a_provider_call(
    run_dir: Path, sample3: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = tmp_path / "calls.log"
    monkeypatch.setenv("FAKE_PROVIDER_CALL_LOG", str(calls))
    before = (run_dir / "results.csv").read_text(encoding="utf-8")
    code = main(["rescore", "--run", str(run_dir), "--manifest", str(sample3)])
    assert code == EXIT_OK
    assert not calls.exists()  # no adapter was called
    after = (run_dir / "results.csv").read_text(encoding="utf-8")
    assert after.splitlines()[0] == before.splitlines()[0]  # same columns
    assert len(after.splitlines()) == len(before.splitlines())


def test_garment_on_model_checks_the_persona_face(sample3: Path) -> None:
    """The benchmark passes the capability to qc_input, as a job does (FACE_CAPABILITIES)."""
    from ai_worker.ai import request as worker_request

    env = build_env(fake=True)
    case = load_manifest(sample3)[0]
    raws = [(r.role, r.path.read_bytes()) for r in case.refs]
    prepared = worker_request.prepare_refs(raws, env.qc.config.input)
    qc_in = worker_request.qc_input(
        prepared, case.job_input().structured, "studio", "garment_on_model"
    )
    assert qc_in.person is not None
