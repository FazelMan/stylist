"""manifest.jsonl: schema, file paths, fixed role order; errors carry the line number."""

import json
from pathlib import Path

import pytest

from benchmark.manifest import ManifestError, load_manifest


def write(tmp: Path, lines: list[object]) -> Path:
    (tmp / "g.png").write_bytes(b"png")
    (tmp / "p.png").write_bytes(b"png")
    path = tmp / "manifest.jsonl"
    path.write_text(
        "\n".join(x if isinstance(x, str) else json.dumps(x) for x in lines) + "\n",
        encoding="utf-8",
    )
    return path


GOOD = {
    "id": "pants-01",
    "refs": [{"path": "p.png", "role": "PERSON"}, {"path": "g.png", "role": "GARMENT"}],
    "structured": {"category": "women.pants", "legShape": "WIDE"},
    "tags": ["WIDE_LEG", "HARD_CASE"],
    "measurements": {"lengthCm": 101},
}


def test_loads_cases_with_paths_relative_to_the_manifest(tmp_path: Path) -> None:
    cases = load_manifest(write(tmp_path, [GOOD, "", {**GOOD, "id": "pants-02"}]))
    assert [c.id for c in cases] == ["pants-01", "pants-02"]
    assert cases[0].refs[1].path == tmp_path / "g.png"
    assert cases[0].structured.leg_shape == "WIDE"
    assert cases[0].tags == ["WIDE_LEG", "HARD_CASE"]
    assert cases[0].has_person


@pytest.mark.parametrize(
    ("line", "message"),
    [
        ("{not json", "JSON"),
        ({**GOOD, "refs": [{"path": "missing.png", "role": "GARMENT"}]}, "missing.png"),
        (
            {
                **GOOD,
                "refs": [{"path": "g.png", "role": "GARMENT"}, {"path": "p.png", "role": "PERSON"}],
            },
            "order",
        ),
        ({**GOOD, "id": "../escape"}, "id"),
        ({**GOOD, "refs": [{"path": "../outside.png", "role": "GARMENT"}]}, "outside"),
        ({**GOOD, "unknown": 1}, "unknown"),
    ],
)
def test_errors_name_the_line(tmp_path: Path, line: object, message: str) -> None:
    if isinstance(line, dict) and line.get("id") == GOOD["id"]:
        line = {**line, "id": "pants-02"}
    path = write(tmp_path, [GOOD, line])
    with pytest.raises(ManifestError) as err:
        load_manifest(path)
    assert err.value.line == 2
    assert message in str(err.value)


def test_duplicate_ids_are_rejected(tmp_path: Path) -> None:
    with pytest.raises(ManifestError) as err:
        load_manifest(write(tmp_path, [GOOD, GOOD]))
    assert err.value.line == 2 and "duplicate" in str(err.value)


def test_empty_manifest_is_an_error(tmp_path: Path) -> None:
    with pytest.raises(ManifestError):
        load_manifest(write(tmp_path, [""]))
