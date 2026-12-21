import json
from pathlib import Path

import pytest
from PIL import Image

from benchmark.labels import LabelError
from benchmark.tryon_audit import audit
from benchmark.tryon_sheet import QUESTIONS, reviews, write_sheet


def _setup(tmp_path: Path) -> tuple[Path, Path, Path]:
    inputs, results = tmp_path / "in", tmp_path / "out"
    inputs.mkdir()
    results.mkdir()
    rows = []
    for i, (status, rows_out) in enumerate(
        [
            ("done", [("nano-banana-3", "pass")]),
            ("done", [("nano-banana-3", "quality"), ("gpt-image-2.6-flare", "pass")]),
            ("done", [("nano-banana-3", "quality")]),
            ("review_unavailable", []),
        ]
    ):
        for name in (f"p{i}.webp", f"g{i}.webp"):
            Image.new("RGB", (40, 60), (i * 40, 80, 120)).save(inputs / name)
        rows.append(
            {
                "id": f"c{i}",
                "capability": "consumer_tryon",
                "structured": {"category": "top.shirt"},
                "refs": [
                    {"role": "PERSON", "path": str(inputs / f"p{i}.webp")},
                    {"role": "GARMENT", "path": str(inputs / f"g{i}.webp")},
                ],
            }
        )
        result = {"status": status, "results": [{"model": m, "status": s} for m, s in rows_out]}
        (results / f"c{i}.json").write_text(json.dumps(result))
        for j, (m, _) in enumerate(rows_out):
            Image.new("RGB", (40, 60), (j * 90, 10, 10)).save(results / f"c{i}-{j}-{m}.webp")
    manifest = tmp_path / "manifest.jsonl"
    manifest.write_text("\n".join(json.dumps(r) for r in rows))
    return manifest, results, inputs


def test_sheet_is_blind_and_reviews_count_every_case(tmp_path: Path) -> None:
    manifest, results, inputs = _setup(tmp_path)
    sheet = tmp_path / "sheet"
    page = write_sheet(manifest, results, sheet, inputs, "t").read_text()
    # Four outputs, refused ones included; no model name, verdict or case id on the page.
    assert len(json.loads((sheet / "items.json").read_text())) == 4
    for hidden in ("nano", "flare", "gpt-image", '"c1"', '"delivered"'):
        assert hidden not in page
    data = json.loads(page.split("const DATA = ")[1].split(";\n")[0])
    assert all(set(it) == {"key", "case", "tags", "inputs", "output"} for it in data["items"])
    keys = json.loads((sheet / "keys.private.json").read_text())
    data_items = json.loads((sheet / "items.json").read_text())
    yes = "1" * len(QUESTIONS)
    for rater in ("a", "b"):
        lines = [f"rater={rater} sheet=" + page.split('"sheet": "')[1][:12]]
        lines += [f"{n}:{yes}" for n in range(len(data_items))]
        (tmp_path / f"{rater}.txt").write_text("\n".join(lines))
    labels = [tmp_path / "a.txt", tmp_path / "b.txt"]
    result = reviews(manifest, results, sheet, labels)
    assert [r.case_id for r in result] == ["c0", "c1", "c2", "c3"]
    assert [r.status for r in result] == ["PASS", "PASS", "FAIL", "ERROR"]
    assert result[1].ratings and len(result[1].ratings) == 2 and result[1].product
    assert len(keys) == 4
    summary = audit(manifest, result)
    assert summary["accepted"] == 2 and summary["cases"] == 4
    with pytest.raises(LabelError):
        reviews(manifest, results, sheet, labels[:1])


def test_a_rater_veto_blocks_the_case(tmp_path: Path) -> None:
    manifest, results, inputs = _setup(tmp_path)
    sheet = tmp_path / "sheet"
    page = write_sheet(manifest, results, sheet, inputs, "t").read_text()
    sid = page.split('"sheet": "')[1][:12]
    keys = json.loads((sheet / "keys.private.json").read_text())
    first = keys.index("c0|0|nano-banana-3")
    n = len(keys)
    (tmp_path / "a.txt").write_text(
        "\n".join([f"rater=a sheet={sid}"] + [f"{i}:111111" for i in range(n)])
    )
    (tmp_path / "b.txt").write_text(
        "\n".join(
            [f"rater=b sheet={sid}"]
            + [f"{i}:{'011111' if i == first else '111111'}" for i in range(n)]
        )
    )
    result = reviews(manifest, results, sheet, [tmp_path / "a.txt", tmp_path / "b.txt"])
    assert not result[0].accepted() and result[1].accepted()
