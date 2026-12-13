"""QC calibration against human labels (phase 0, P0.4): `benchmark calibrate`.

For each QC check that answers one of the human questions, "the rater said no" is the positive
class (a real defect) and "the check flagged it" the prediction. The report gives the precision
and recall of today's thresholds and, for checks with a score, the threshold the labels suggest.
It writes calibration.json and calibration.md and changes nothing: a new threshold goes into
config/qc.yaml as a new version only after an EvalRun (CLAUDE.md rule 12).

With two or more raters an item counts as "ok" only when every rater said yes (a defect one rater
saw is kept), and the agreement of each question is reported (Cohen's kappa for two raters)."""

import csv
import json
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Literal

from benchmark.labels import QUESTIONS, RaterLabels, item_key

Direction = Literal["higher_is_worse", "lower_is_worse"]

# check -> (human question it answers, which side of the score is a defect)
CHECK_QUESTION: dict[str, tuple[str, Direction]] = {
    "color_delta_e": ("colorOk", "higher_is_worse"),
    "garment_similarity": ("shapeOk", "lower_is_worse"),
    "top_length": ("lengthOk", "higher_is_worse"),
    "leg_shape": ("shapeOk", "higher_is_worse"),
    "face_preservation": ("faceOk", "lower_is_worse"),
    "logo_text": ("detailsOk", "lower_is_worse"),
}
# P0.4 acceptance: "shape or length changed" is found with recall >= 80 % at precision >= 70 %.
TARGET_RECALL = 0.8
TARGET_PRECISION = 0.7
SHAPE_LENGTH_CHECKS = ("garment_similarity", "top_length", "leg_shape")
MIN_DEFECTS = 5  # fewer real defects than this: no threshold is suggested


class CalibrationError(Exception):
    pass


@dataclass
class Confusion:
    tp: int = 0
    fp: int = 0
    fn: int = 0
    tn: int = 0

    def add(self, flagged: bool, defect: bool) -> None:
        if flagged and defect:
            self.tp += 1
        elif flagged:
            self.fp += 1
        elif defect:
            self.fn += 1
        else:
            self.tn += 1

    @property
    def precision(self) -> float | None:
        return self.tp / (self.tp + self.fp) if self.tp + self.fp else None

    @property
    def recall(self) -> float | None:
        return self.tp / (self.tp + self.fn) if self.tp + self.fn else None

    def as_dict(self) -> dict[str, object]:
        return {**asdict(self), "precision": self.precision, "recall": self.recall}


@dataclass
class Item:
    key: str
    verdict: str | None
    checks: dict[str, tuple[str | None, float | None]]
    truth: dict[str, bool]  # question -> ok (every rater said yes)


def _float(text: str) -> float | None:
    return float(text) if text not in ("", None) else None


def load_items(run_dir: Path, raters: Sequence[RaterLabels]) -> list[Item]:
    """Results that every rater labelled; the others are left out and counted in the report."""
    if not raters:
        raise CalibrationError("at least one label file is needed")
    with (run_dir / "results.csv").open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    items = []
    for r in rows:
        key = item_key(r["case_id"], r["route"], r["seed"])
        if r["status"] != "OK" or not r["output"]:
            continue
        if not all(key in rater.answers for rater in raters):
            continue
        truth = {q: all(rater.answers[key][q] for rater in raters) for q in QUESTIONS}
        checks = {
            name: (r.get(f"qc_{name}_verdict") or None, _float(r.get(f"qc_{name}_score", "")))
            for name in CHECK_QUESTION
        }
        items.append(Item(key, r["qc_verdict"] or None, checks, truth))
    return items


def kappa(a: Sequence[bool], b: Sequence[bool]) -> float | None:
    n = len(a)
    if n == 0:
        return None
    observed = sum(x == y for x, y in zip(a, b, strict=True)) / n
    pa, pb = sum(a) / n, sum(b) / n
    expected = pa * pb + (1 - pa) * (1 - pb)
    return None if expected == 1 else (observed - expected) / (1 - expected)


def agreement(raters: Sequence[RaterLabels]) -> dict[str, dict[str, float | int | None]]:
    if len(raters) < 2:
        return {}
    first, second = raters[0], raters[1]
    shared = sorted(set(first.answers) & set(second.answers))
    out: dict[str, dict[str, float | int | None]] = {}
    for q in QUESTIONS:
        a = [first.answers[k][q] for k in shared]
        b = [second.answers[k][q] for k in shared]
        same = sum(x == y for x, y in zip(a, b, strict=True))
        out[q] = {
            "items": len(shared),
            "agree": same / len(shared) if shared else None,
            "kappa": kappa(a, b),
        }
    return out


def _flagged(verdict: str | None, *, borderline: bool) -> bool:
    return verdict == "FAIL" or (borderline and verdict == "BORDERLINE")


def _sweep(pairs: list[tuple[float, bool]], direction: Direction) -> dict[str, float | None] | None:
    """The threshold with recall >= target and the best precision; else the best F1."""
    if sum(defect for _, defect in pairs) < MIN_DEFECTS:
        return None
    best: tuple[tuple[int, float, float], float, Confusion] | None = None
    for t in sorted({score for score, _ in pairs}):
        c = Confusion()
        for score, defect in pairs:
            flagged = score >= t if direction == "higher_is_worse" else score <= t
            c.add(flagged, defect)
        p, r = c.precision or 0.0, c.recall or 0.0
        f1 = 2 * p * r / (p + r) if p + r else 0.0
        rank = (int(r >= TARGET_RECALL), p if r >= TARGET_RECALL else f1, r)
        if best is None or rank > best[0]:
            best = (rank, t, c)
    if best is None:
        return None
    _, t, c = best
    return {"threshold": t, "precision": c.precision, "recall": c.recall}


def calibrate(items: Sequence[Item]) -> dict[str, Any]:
    checks: dict[str, object] = {}
    for name, (question, direction) in CHECK_QUESTION.items():
        strict, loose = Confusion(), Confusion()
        pairs: list[tuple[float, bool]] = []
        scored = 0
        for it in items:
            verdict, score = it.checks[name]
            if verdict in (None, "SKIPPED"):
                continue
            scored += 1
            defect = not it.truth[question]
            strict.add(_flagged(verdict, borderline=False), defect)
            loose.add(_flagged(verdict, borderline=True), defect)
            if score is not None:
                pairs.append((score, defect))
        checks[name] = {
            "question": question,
            "direction": direction,
            "scored": scored,
            "defects": sum(not it.truth[question] for it in items),
            "fail": strict.as_dict(),
            "fail_or_borderline": loose.as_dict(),
            "suggested": _sweep(pairs, direction),
        }
    shape_length = Confusion()
    for it in items:
        defect = not (it.truth["shapeOk"] and it.truth["lengthOk"])
        flagged = any(_flagged(it.checks[c][0], borderline=False) for c in SHAPE_LENGTH_CHECKS)
        shape_length.add(flagged, defect)
    overall = Confusion()  # same reading as the console's qcMetrics: PASS predicts publishable
    for it in items:
        overall.add(it.verdict == "PASS", it.truth["publishable"])
    sl = shape_length.as_dict()
    met = (shape_length.recall or 0) >= TARGET_RECALL and (
        shape_length.precision or 0
    ) >= TARGET_PRECISION
    return {
        "items": len(items),
        "human_ok_rate": {q: sum(it.truth[q] for it in items) / len(items) for q in QUESTIONS}
        if items
        else {},
        "checks": checks,
        "shape_or_length": {**sl, "target_met": met},
        "pass_vs_publishable": overall.as_dict(),
    }


def _pct(x: object) -> str:
    return "—" if not isinstance(x, int | float) else f"{round(float(x) * 100)}٪"


def write_report(out_dir: Path, result: dict[str, Any], meta: dict[str, Any]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "calibration.json").write_text(
        json.dumps({"meta": meta, **result}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    lines = [
        "# کالیبراسیون QC در برابر داوری انسانی",
        "",
        f"- اجرا: `{meta['run']}`؛ داورها: {', '.join(map(str, meta['raters']))}",
        f"- خروجی‌های داوری‌شده: {result['items']} (از {meta['outputs']} خروجی)",
        "- «نقص» یعنی داور گفته «خیر». Precision یعنی چند درصد از مواردی که QC رد کرد واقعاً نقص "
        "داشتند؛ Recall یعنی QC چند درصد از نقص‌های واقعی را گرفت.",
        "",
        "## نرخ «بله» داورها",
        "",
        "| سؤال | بله |",
        "| --- | --- |",
    ]
    ok_rate = result["human_ok_rate"]
    lines += [f"| {q} | {_pct(v)} |" for q, v in ok_rate.items()]
    agree = meta.get("agreement") or {}
    if agree:
        lines += ["", "## توافق دو داور", "", "| سؤال | توافق | Kappa |", "| --- | --- | --- |"]
        for q, a in agree.items():
            k = a["kappa"]
            lines.append(f"| {q} | {_pct(a['agree'])} | {'—' if k is None else round(k, 2)} |")
    lines += [
        "",
        "## هر بررسی QC",
        "",
        "| بررسی | سؤال | سنجیده | نقص واقعی | P (FAIL) | R (FAIL) | آستانهٔ پیشنهادی | P | R |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    checks = result["checks"]
    for name, c in checks.items():
        s = c["suggested"] or {}
        lines.append(
            f"| {name} | {c['question']} | {c['scored']} | {c['defects']} | "
            f"{_pct(c['fail']['precision'])} | {_pct(c['fail']['recall'])} | "
            f"{s.get('threshold', '—')} | {_pct(s.get('precision'))} | {_pct(s.get('recall'))} |"
        )
    sl = result["shape_or_length"]
    pv = result["pass_vs_publishable"]
    lines += [
        "",
        "## پذیرش P0.4: تشخیص «فرم یا طول عوض شد»",
        "",
        f"- Recall {_pct(sl['recall'])} (هدف ≥ ۸۰٪)، Precision {_pct(sl['precision'])} "
        f"(هدف ≥ ۷۰٪): {'رسید' if sl['target_met'] else 'نرسید'}.",  # noqa: RUF001
        "",
        "## PASS در برابر «قابل انتشار»",
        "",
        f"- Precision {_pct(pv['precision'])}، Recall {_pct(pv['recall'])} "
        f"(TP {pv['tp']}، FP {pv['fp']}، FN {pv['fn']}، TN {pv['tn']}).",
        "",
        "آستانهٔ پیشنهادی فقط وقتی داده می‌شود که دست‌کم "
        f"{MIN_DEFECTS} نقص واقعی برای آن سؤال باشد. هیچ آستانه‌ای خودکار عوض نمی‌شود.",
        "",
    ]
    (out_dir / "calibration.md").write_text("\n".join(lines), encoding="utf-8")
