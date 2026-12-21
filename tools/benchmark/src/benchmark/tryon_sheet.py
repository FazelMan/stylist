"""Blind two-rater review of owner beta try-on outputs (ADR 0072). Offline, no provider call.

    python -m benchmark.tryon_sheet sheet MANIFEST RESULTS_DIR OUT_DIR [--title T]
    python -m benchmark.tryon_sheet reviews MANIFEST RESULTS_DIR OUT_DIR a.txt b.txt > reviews.jsonl

RESULTS_DIR holds `<case>.json` (the beta `execute` result) and `<case>-<i>-<model>.<ext>` for
every returned image, refused ones included. The sheet hides model and QC verdict, shuffles the
items and numbers them only, so raters cannot tell which output passed automatic QC. `reviews`
turns two raters' answers into `benchmark.tryon_audit` reviews: one per case, describing the
delivered output; a case with no delivered output is a failure whatever the raters said.
"""

import argparse
import hashlib
import html
import json
import sys
from pathlib import Path
from typing import Any

from benchmark.labels import _TEMPLATE, REASONS, LabelError, _jpeg, read_labels
from benchmark.tryon_audit import Rating, Review

QUESTIONS: tuple[str, ...] = ("identity", "garment", "body", "colour", "fit", "context")
QUESTION_TEXT = {
    "identity": "همان شخص است: چهره، حالت چهره، مو، ریش و پوشش سر",
    "garment": "همان لباس است: جنس، طرح، لوگو، درز و برش",
    "body": "فرم بدن، دست‌ها، ژست و تناسب طبیعی و دست‌نخورده است",  # noqa: RUF001 (Persian text)
    "colour": "رنگ لباس با مرجع یکی است",
    "fit": "اندازه، قد و افتادگی لباس روی بدن باورپذیر است",
    "context": "پس‌زمینه، نور و بقیهٔ پوشش حفظ شده است",
}
SALT = "tryon-sheet-v1"


def _items(manifest: Path, results: Path) -> list[dict[str, Any]]:
    cases = {json.loads(line)["id"]: json.loads(line) for line in manifest.read_text().splitlines()}
    items = []
    for case_id, case in cases.items():
        record = results / f"{case_id}.json"
        if not record.is_file():
            continue
        result = json.loads(record.read_text())
        for i, row in enumerate(result.get("results", [])):
            image = next(results.glob(f"{case_id}-{i}-{row['model']}.*"), None)
            if image is None:
                continue
            key = f"{case_id}|{i}|{row['model']}"
            items.append(
                {
                    "key": key,
                    "case": case_id,
                    "category": case["structured"]["category"],
                    "inputs": [r["path"] for r in case["refs"]],
                    "output": image,
                    "delivered": row["status"] == "pass",
                }
            )
    # Stable but unpredictable order: raters must not infer model or verdict from position.
    items.sort(key=lambda it: hashlib.sha256((SALT + it["key"]).encode()).hexdigest())
    return items


def write_sheet(manifest: Path, results: Path, out: Path, inputs: Path, title: str) -> Path:
    items = _items(manifest, results)
    if not items:
        raise LabelError("no output image to review")
    img = out / "img"
    img.mkdir(parents=True, exist_ok=True)
    copies: dict[Path, str] = {}

    def copy(src: Path) -> str:
        if src not in copies:
            name = f"{len(copies):04d}.jpg"
            _jpeg(src, img / name)
            copies[src] = f"img/{name}"
        return copies[src]

    keys = [it["key"] for it in items]
    data = {
        "sheet": hashlib.sha256("\n".join(keys).encode()).hexdigest()[:12],
        "title": title,
        "questions": [{"key": q, "text": QUESTION_TEXT[q]} for q in QUESTIONS],
        "reasons": [{"code": c, "text": t} for c, t in REASONS.items()],
        "items": [
            {
                "key": f"item-{n}",
                "case": f"{n + 1}",
                "tags": [it["category"]],
                "inputs": [copy(inputs / Path(p).name) for p in it["inputs"]],
                "output": copy(it["output"]),
            }
            for n, it in enumerate(items)
        ],
    }
    page = _TEMPLATE.read_text(encoding="utf-8")
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    page = page.replace("__TITLE__", html.escape(title)).replace("__DATA__", payload)
    (out / "index.html").write_text(page, encoding="utf-8")
    (out / "items.json").write_text(json.dumps([f"item-{n}" for n in range(len(items))]) + "\n")
    # The private key map stays next to the sheet; raters get only index.html and img/.
    (out / "keys.private.json").write_text(json.dumps(keys, ensure_ascii=False, indent=1) + "\n")
    return out / "index.html"


def reviews(manifest: Path, results: Path, sheet: Path, labels: list[Path]) -> list[Review]:
    if len(labels) < 2:
        raise LabelError("two independent raters are required (ADR 0072)")
    items = _items(manifest, results)
    keys = json.loads((sheet / "keys.private.json").read_text())
    if keys != [it["key"] for it in items]:
        raise LabelError("the sheet does not match these results")
    names = json.loads((sheet / "items.json").read_text())
    raters = [read_labels(path, names, QUESTIONS) for path in labels]
    if len({r.rater.strip().casefold() for r in raters}) != len(raters):
        raise LabelError("rater names must be distinct")
    out = []
    for case_id in dict.fromkeys(
        json.loads(line)["id"] for line in manifest.read_text().splitlines()
    ):
        delivered = [
            (n, it) for n, it in enumerate(items) if it["case"] == case_id and it["delivered"]
        ]
        if not delivered:
            record = results / f"{case_id}.json"
            status = json.loads(record.read_text()).get("status") if record.is_file() else None
            out.append(
                Review(
                    case_id=case_id,
                    status="ERROR" if status not in ("done",) else "FAIL",
                    safety=True,
                    face=False,
                    product=False,
                )
            )
            continue
        n, _ = delivered[0]
        ratings = {
            r.rater: Rating(**r.answers[f"item-{n}"]) for r in raters if f"item-{n}" in r.answers
        }
        out.append(
            Review(
                case_id=case_id,
                status="PASS",
                safety=True,
                face=all(x.identity for x in ratings.values()) and len(ratings) >= 2,
                product=all(x.garment for x in ratings.values()) and len(ratings) >= 2,
                ratings=ratings,
            )
        )
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    s = sub.add_parser("sheet")
    r = sub.add_parser("reviews")
    for p in (s, r):
        p.add_argument("manifest", type=Path)
        p.add_argument("results", type=Path)
        p.add_argument("out", type=Path)
    s.add_argument("--inputs", type=Path, required=True)
    s.add_argument("--title", default="داوری کور پروی مجازی")
    r.add_argument("labels", type=Path, nargs="+")
    args = parser.parse_args()
    if args.command == "sheet":
        print(write_sheet(args.manifest, args.results, args.out, args.inputs, args.title))
    else:
        for review in reviews(args.manifest, args.results, args.out, args.labels):
            sys.stdout.write(review.model_dump_json() + "\n")


if __name__ == "__main__":
    main()
