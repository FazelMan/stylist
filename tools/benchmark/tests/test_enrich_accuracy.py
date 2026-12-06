"""benchmark enrich-accuracy (M1.8 acceptance 2) with the Fake provider: the FakeAdapter answers
the first enum value of each field (category = first listed, fit SLIM, length_class CROPPED)."""

import json
import shutil
from pathlib import Path

import pytest

from benchmark.__main__ import EXIT_CONFIG, EXIT_GATE, EXIT_OK, main
from benchmark.enrich_accuracy import AccuracyError, load_cases

GARMENT = Path(__file__).resolve().parents[3] / "apps/ai-worker/tests/fixtures/qc/garment_red.png"
CATEGORIES = [{"id": "top.shirt", "name": "پیراهن"}, {"id": "bottom.jeans", "name": "جین"}]


def write_set(root: Path, expected: list[dict[str, str | None]]) -> tuple[Path, Path]:
    (root / "img").mkdir(parents=True)
    shutil.copy(GARMENT, root / "img/g.png")
    lines = [
        json.dumps(
            {"id": f"p{i}", "images": ["img/g.png"], "title": "لباس", "expected": exp},
            ensure_ascii=False,
        )
        for i, exp in enumerate(expected)
    ]
    manifest = root / "manifest.jsonl"
    manifest.write_text("\n".join(lines) + "\n", encoding="utf-8")
    cats = root / "categories.json"
    cats.write_text(json.dumps(CATEGORIES, ensure_ascii=False), encoding="utf-8")
    return manifest, cats


def test_accuracy_report_per_field(tmp_path: Path) -> None:
    manifest, cats = write_set(
        tmp_path / "set",
        [
            {"category": "top.shirt", "fit": "SLIM", "length_class": "CROPPED"},
            {"category": "top.shirt", "fit": "REGULAR", "length_class": None},
            {"category": "top.shirt", "fit": "SLIM"},
            {"category": "top.shirt"},
            {"category": "bottom.jeans"},
        ],
    )
    out = tmp_path / "out"
    code = main(
        ["enrich-accuracy", "--manifest", str(manifest), "--categories", str(cats),
         "--out", str(out)]
    )  # fmt: skip
    assert code == EXIT_OK  # category 4/5 = 80% meets the target
    report = json.loads((out / "enrich-accuracy.json").read_text(encoding="utf-8"))
    assert report["fields"]["category"] == {
        "correct": 4,
        "total": 5,
        "accuracy": 0.8,
        "errors": [{"expected": "bottom.jeans", "predicted": "top.shirt", "count": 1}],
    }
    assert report["fields"]["fit"]["correct"] == 2 and report["fields"]["fit"]["total"] == 3
    # null = "does not apply": wrong when the model gives a value.
    assert report["fields"]["length_class"]["correct"] == 1
    assert report["fields"]["length_class"]["total"] == 2
    assert report["passed"] is True and report["fake"] is True
    assert report["routes"][0] == "apinex:free/claude-sonnet-4.6"
    assert "| category | 4 | 5 | 80.0% |" in (out / "enrich-accuracy.md").read_text("utf-8")


def test_below_target_exits_3(tmp_path: Path) -> None:
    manifest, cats = write_set(tmp_path / "set", [{"category": "bottom.jeans"}] * 2)
    code = main(
        ["enrich-accuracy", "--manifest", str(manifest), "--categories", str(cats),
         "--out", str(tmp_path / "out")]
    )  # fmt: skip
    assert code == EXIT_GATE


def test_bad_manifest_is_a_config_error(tmp_path: Path) -> None:
    manifest, cats = write_set(tmp_path / "set", [{"colour": "RED"}])
    with pytest.raises(AccuracyError, match="unknown expected field"):
        load_cases(manifest)
    code = main(
        ["enrich-accuracy", "--manifest", str(manifest), "--categories", str(cats),
         "--out", str(tmp_path / "out")]
    )  # fmt: skip
    assert code == EXIT_CONFIG
