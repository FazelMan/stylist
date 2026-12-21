"""Human labelling of a benchmark run (phase 0, P0.4): `benchmark label-sheet` writes one offline
page per run, and `read_labels` reads what a rater sends back.

The page is a folder `label/` inside the run: index.html with inline CSS and script (no font, CDN
or other external resource, rule 9) and smaller JPEG copies of the inputs and outputs. It keeps the
answers in the browser's localStorage and gives them back as a JSON file or as a short text code
that a rater can paste into a message. The questions and reason codes are those of the console's
`/admin/review` (docs/06 §3, evalAnswersSchema), so both label sets mean the same thing."""

import csv
import hashlib
import html
import io
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

QUESTIONS: tuple[str, ...] = (
    "colorOk",
    "shapeOk",
    "lengthOk",
    "detailsOk",
    "faceOk",
    "publishable",
)
QUESTION_TEXT: dict[str, str] = {
    "colorOk": "رنگ درست است",
    "shapeOk": "فرم و برش درست است",
    "lengthOk": "قد لباس درست است",
    "detailsOk": "جزئیات (دکمه، چاپ، بافت) درست است",
    "faceOk": "چهره همان مدل است و بدن طبیعی است",
    "publishable": "قابل انتشار است",
}
# docs/06 §3 reason codes that a studio output can have (SLOW and IDENTITY_DRIFT do not apply).
REASONS: dict[str, str] = {
    "SHAPE_CHANGED": "فرم عوض شد",
    "LENGTH_CHANGED": "قد عوض شد",
    "COLOR_WRONG": "رنگ اشتباه",
    "FACE_CHANGED": "چهره عوض شد",
    "DETAIL_LOST": "جزئیات یا لوگو از بین رفت",
    "TEXTURE_SCALE": "مقیاس بافت اشتباه",
    "LOOKS_AI": "مصنوعی به نظر می‌رسد",
    "HANDS_WRONG": "دست‌ها ایراد دارد",  # noqa: RUF001 (Persian text)
    "LOW_QUALITY": "کیفیت تصویر پایین",
    "OTHER": "دیگر",
}
_LONG_SIDE = 900
_TEMPLATE = Path(__file__).with_name("label.html")


class LabelError(Exception):
    pass


@dataclass(frozen=True)
class SheetItem:
    key: str  # case_id|route|seed, the join key with results.csv
    case_id: str
    route: str
    seed: int
    tags: list[str]
    inputs: list[str]
    output: str


@dataclass
class RaterLabels:
    rater: str
    sheet: str
    answers: dict[str, dict[str, bool]] = field(default_factory=dict)
    reasons: dict[str, list[str]] = field(default_factory=dict)


def item_key(case_id: str, route: str, seed: int | str) -> str:
    return f"{case_id}|{route}|{seed}"


def _jpeg(src: Path, dest: Path) -> None:
    with Image.open(src) as im:
        rgb = im.convert("RGB")
        rgb.thumbnail((_LONG_SIDE, _LONG_SIDE))
        buf = io.BytesIO()
        rgb.save(buf, "JPEG", quality=82, optimize=True)
    dest.write_bytes(buf.getvalue())


def _rows(run_dir: Path) -> list[dict[str, str]]:
    path = run_dir / "results.csv"
    if not path.is_file():
        raise LabelError(f"{path} not found: run the benchmark first")
    with path.open(encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def sheet_items(run_dir: Path) -> list[SheetItem]:
    """Every result that produced an image, whatever its QC verdict: the raters must also see the
    outputs QC rejected, or its recall cannot be measured."""
    items = []
    for r in _rows(run_dir):
        if r["status"] != "OK" or not r["output"]:
            continue
        out = run_dir / r["output"]
        inputs = sorted(out.parent.parent.glob("input-*.png"))
        items.append(
            SheetItem(
                key=item_key(r["case_id"], r["route"], r["seed"]),
                case_id=r["case_id"],
                route=r["route"],
                seed=int(r["seed"]),
                tags=r["tags"].split(),
                inputs=[p.relative_to(run_dir).as_posix() for p in inputs],
                output=r["output"],
            )
        )
    return items


def sheet_id(items: list[SheetItem]) -> str:
    return hashlib.sha256("\n".join(i.key for i in items).encode()).hexdigest()[:12]


def write_label_sheet(run_dir: Path, title: str) -> Path:
    items = sheet_items(run_dir)
    if not items:
        raise LabelError("no output image in this run: nothing to label")
    dest = run_dir / "label"
    img_dir = dest / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    copies: dict[str, str] = {}

    def copy(rel: str) -> str:
        if rel not in copies:
            name = f"{len(copies):04d}.jpg"
            _jpeg(run_dir / rel, img_dir / name)
            copies[rel] = f"img/{name}"
        return copies[rel]

    data = {
        "sheet": sheet_id(items),
        "title": title,
        "questions": [{"key": q, "text": QUESTION_TEXT[q]} for q in QUESTIONS],
        "reasons": [{"code": c, "text": t} for c, t in REASONS.items()],
        "items": [
            {
                "key": i.key,
                "case": i.case_id,
                "tags": i.tags,
                "inputs": [copy(p) for p in i.inputs],
                "output": copy(i.output),
            }
            for i in items
        ],
    }
    page = _TEMPLATE.read_text(encoding="utf-8")
    payload = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    page = page.replace("__TITLE__", html.escape(title)).replace("__DATA__", payload)
    (dest / "index.html").write_text(page, encoding="utf-8")
    (dest / "items.json").write_text(
        json.dumps([i.key for i in items], ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    return dest / "index.html"


# A pasted code: a header line, then one line per labelled item:
#   rater=<name> sheet=<id> n=<count>
#   <index>:<six digits, 1 yes 0 no, in QUESTIONS order>[:<REASON>,<REASON>]
_HEADER = re.compile(r"^rater=(?P<rater>\S+)\s+sheet=(?P<sheet>[0-9a-f]{12})(?:\s+n=\d+)?$")
_LINE = re.compile(r"^(?P<i>\d+):(?P<bits>[01]{6})(?::(?P<reasons>[A-Z_,]*))?$")


def read_labels(path: Path, keys: list[str], questions: tuple[str, ...] = QUESTIONS) -> RaterLabels:
    """A rater's JSON file or pasted text code; `keys` is label/items.json of the same sheet.
    `questions` is the sheet's question order (the try-on sheet uses its own six)."""
    text = path.read_text(encoding="utf-8").strip()
    if text.startswith("{"):
        raw = json.loads(text)
        labels = RaterLabels(rater=str(raw["rater"]), sheet=str(raw["sheet"]))
        for key, entry in raw["labels"].items():
            if key not in keys:
                raise LabelError(f"{path.name}: unknown item {key}")
            labels.answers[key] = {q: bool(entry["answers"][q]) for q in questions}
            labels.reasons[key] = _reasons(entry.get("reasons", []), path)
        return labels
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    head = _HEADER.match(lines[0]) if lines else None
    if head is None:
        raise LabelError(f"{path.name}: first line must be 'rater=<name> sheet=<id>'")
    labels = RaterLabels(rater=head["rater"], sheet=head["sheet"])
    for ln in lines[1:]:
        m = _LINE.match(ln)
        if m is None:
            raise LabelError(f"{path.name}: cannot read line {ln!r}")
        index = int(m["i"])
        if index >= len(keys):
            raise LabelError(f"{path.name}: item {index} is not on this sheet")
        key = keys[index]
        labels.answers[key] = {q: b == "1" for q, b in zip(questions, m["bits"], strict=True)}
        labels.reasons[key] = _reasons([c for c in (m["reasons"] or "").split(",") if c], path)
    return labels


def _reasons(codes: list[str], path: Path) -> list[str]:
    unknown = [c for c in codes if c not in REASONS]
    if unknown:
        raise LabelError(f"{path.name}: unknown reason code {unknown[0]}")
    return list(codes)
