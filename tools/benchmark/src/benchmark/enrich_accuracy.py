"""`benchmark enrich-accuracy` (M1.8 acceptance 2): accuracy of the attribute enrichment on
labelled products, through the worker's own code (ai_worker.ai.enrich.extract, ADR 0014).

Manifest: one JSON object per line.

    {"id": "p01", "images": ["p01/front.jpg"], "title": "...", "description": null,
     "expected": {"category": "top.shirt", "fit": "REGULAR", "length_class": "REGULAR"}}

Image paths are relative to the manifest. `expected` holds only the fields that were labelled; a
JSON null means "does not apply" (for example length_class of trousers) and is correct only
when the model also gives none. The seller's category is NOT sent to the model, so the measured
category accuracy is the model's own.

Categories file: a JSON list of the leaf categories the model may choose from,
[{"id": "top.shirt", "name": "پیراهن"}, ...] (the same list the API sends).

Output: enrich-accuracy.json and enrich-accuracy.md in --out. Exit 3 when the category
accuracy is below --target (0.8 by default, phase-1 M1.8)."""

import json
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from ai_worker.ai.enrich import EnrichInput, extract
from ai_worker.ai.request import prepare_refs
from ai_worker.preprocess import InputQualityLow
from ai_worker.prompts import Prompts
from ai_worker.qc.config import InputThresholds
from ai_worker.router import Router
from pydantic import BaseModel, ConfigDict, Field, ValidationError

FIELDS = ("category", "fit", "length_class")
DEFAULT_TARGET = 0.8


class AccuracyCase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=64)
    images: list[str] = Field(min_length=1, max_length=3)
    title: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=4000)
    expected: dict[str, str | None]


class AccuracyError(Exception):
    pass


def load_cases(manifest: Path) -> list[AccuracyCase]:
    cases: list[AccuracyCase] = []
    for n, line in enumerate(manifest.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        try:
            case = AccuracyCase.model_validate_json(line)
        except ValidationError as err:
            raise AccuracyError(f"line {n}: {err.errors()[0]['msg']}") from err
        unknown = set(case.expected) - set(FIELDS)
        if unknown:
            raise AccuracyError(f"line {n}: unknown expected field {sorted(unknown)[0]}")
        for image in case.images:
            if not (manifest.parent / image).is_file():
                raise AccuracyError(f"line {n}: image not found: {image}")
        cases.append(case)
    if not cases:
        raise AccuracyError("empty manifest")
    return cases


def load_categories(path: Path) -> list[dict[str, str]]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list) or not data:
        raise AccuracyError("categories: expected a non-empty list")
    out = []
    for c in data:
        if not isinstance(c, dict) or not isinstance(c.get("id"), str):
            raise AccuracyError("categories: each item needs an id")
        out.append({"id": c["id"], "name": str(c.get("name") or c["id"])[:60]})
    return out


@dataclass
class CaseResult:
    id: str
    predicted: dict[str, str | None]
    error: str | None = None


@dataclass
class FieldScore:
    correct: int = 0
    total: int = 0
    confusion: Counter[tuple[str, str]] = field(default_factory=Counter)

    @property
    def accuracy(self) -> float:
        return self.correct / self.total if self.total else 0.0


def _predicted(result: dict[str, Any]) -> dict[str, str | None]:
    cat = result.get("category")
    attrs = result.get("attributes") or {}
    out: dict[str, str | None] = {"category": cat["value"] if cat else None}
    for key in ("fit", "length_class"):
        slot = attrs.get(key)
        out[key] = slot["value"] if slot else None
    return out


def run_accuracy(
    cases: Sequence[AccuracyCase],
    categories: list[dict[str, str]],
    manifest_dir: Path,
    router: Router,
    prompts: Prompts,
    limits: InputThresholds,
) -> list[CaseResult]:
    results: list[CaseResult] = []
    for case in cases:
        spec = EnrichInput.model_validate(
            {
                "productId": case.id,
                "refs": [
                    {"mediaId": f"{case.id}-{i}", "role": "GARMENT"}
                    for i in range(len(case.images))
                ],
                "title": case.title,
                "description": case.description,
                "categoryId": categories[0]["id"],  # not sent (seller_category=False)
                "categories": categories,
            }
        )
        try:
            prepared = prepare_refs(
                [("GARMENT", (manifest_dir / p).read_bytes()) for p in case.images], limits
            )
        except InputQualityLow as low:
            results.append(CaseResult(case.id, {}, error=low.code))
            continue
        outcome, _, cleaned = extract(
            router,
            prompts,
            spec,
            prepared,
            job_key=f"accuracy:{case.id}",
            user_ref=None,
            seller_category=False,
        )
        error = None if outcome.succeeded else (outcome.error.value if outcome.error else "FAILED")
        results.append(CaseResult(case.id, _predicted(cleaned.result), error=error))
    return results


def score(cases: Sequence[AccuracyCase], results: Sequence[CaseResult]) -> dict[str, FieldScore]:
    by_id = {r.id: r for r in results}
    scores = {f: FieldScore() for f in FIELDS}
    for case in cases:
        result = by_id.get(case.id)
        for name, expected in case.expected.items():
            got = result.predicted.get(name) if result else None
            s = scores[name]
            s.total += 1
            if got == expected:
                s.correct += 1
            else:
                s.confusion[(expected or "—", got or "—")] += 1
    return scores


def write_report(
    out: Path,
    scores: dict[str, FieldScore],
    results: Sequence[CaseResult],
    meta: dict[str, Any],
    target: float,
) -> None:
    out.mkdir(parents=True, exist_ok=True)
    data = {
        **meta,
        "target": {"category": target},
        "fields": {
            name: {
                "correct": s.correct,
                "total": s.total,
                "accuracy": round(s.accuracy, 4),
                "errors": [
                    {"expected": e, "predicted": g, "count": c}
                    for (e, g), c in s.confusion.most_common()
                ],
            }
            for name, s in scores.items()
        },
        "failedCases": [{"id": r.id, "error": r.error} for r in results if r.error],
        "passed": scores["category"].total > 0 and scores["category"].accuracy >= target,
    }
    (out / "enrich-accuracy.json").write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    lines = [
        "# دقت غنی‌سازی ویژگی (M1.8)",
        "",
        f"- موارد: {meta['cases']}، مسیرها: {', '.join(meta['routes'])}، Fake: {meta['fake']}",
        f"- هدف دقت دسته: {round(target * 100)}٪",
        "",
        "| فیلد | درست | کل | دقت |",
        "| --- | --- | --- | --- |",
    ]
    for name, s in scores.items():
        lines.append(f"| {name} | {s.correct} | {s.total} | {s.accuracy:.1%} |")
    lines += ["", "## بیشترین خطاها", ""]
    for name, s in scores.items():
        for (e, g), c in s.confusion.most_common(5):
            lines.append(f"- {name}: انتظار `{e}`، پیش‌بینی `{g}`: {c} بار")
    (out / "enrich-accuracy.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
