"""results.csv and report.html (phase 0, P0.1). The report is one self-contained file: inline CSS,
no script, no font or other external resource; images are relative paths inside the run folder,
so the folder opens offline and can be copied as a whole."""

import csv
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any

import jinja2

from benchmark.runner import CHECK_NAMES, ResultRow

RESEARCH_LABEL = "پژوهشی، غیرتجاری، ممنوع در تولید"

BASE_COLUMNS = (
    "case_id",
    "input_sha256",
    "tags",
    "capability",
    "route",
    "adapter",
    "research",
    "seed",
    "prompt_version",
    "router_config_version",
    "qc_config_version",
    "status",
    "error_detail",
    "run_ms",
    "attempts",
    "provider_ms",
    "cost",
    "cost_unit",
    "provider_model",
    "qc_verdict",
    "accepted",
)


def columns() -> list[str]:
    checks = [f"qc_{name}_{part}" for name in CHECK_NAMES for part in ("verdict", "score")]
    return [*BASE_COLUMNS, *checks, "output"]


def _cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def write_csv(rows: Sequence[ResultRow], path: Path) -> None:
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=columns())
        writer.writeheader()
        for r in rows:
            record: dict[str, Any] = {
                "case_id": r.case_id,
                "input_sha256": " ".join(r.input_hashes),
                "tags": " ".join(r.tags),
                "capability": r.capability,
                "route": r.route_label,
                "adapter": r.adapter,
                "research": r.research,
                "seed": r.seed,
                "prompt_version": r.prompt_version,
                "router_config_version": r.router_config_version,
                "qc_config_version": r.qc_config_version,
                "status": r.status,
                "error_detail": r.error_detail,
                "run_ms": r.run_ms,
                "attempts": r.attempts,
                "provider_ms": r.provider_ms,
                "cost": r.cost,
                "cost_unit": r.cost_unit,
                "provider_model": r.provider_model,
                "qc_verdict": r.qc_verdict,
                "accepted": r.accepted,
                "output": r.output,
            }
            for name in CHECK_NAMES:
                verdict, score = r.checks.get(name, (None, None))
                record[f"qc_{name}_verdict"] = verdict
                record[f"qc_{name}_score"] = score
            writer.writerow({k: _cell(v) for k, v in record.items()})


# ---------- summary ----------


def _rate(part: int, whole: int) -> str:
    return f"{100 * part / whole:.0f}٪ ({part}/{whole})" if whole else "—"


@dataclass
class RouteSummary:
    label: str
    research: bool
    rows: int
    ok: int
    accepted: str
    borderline: int
    qc_fail: int
    errors: dict[str, int]
    refused_on_person: str
    mean_run_ms: str
    cost: str


_NOT_CALLED = frozenset({"INPUT_QUALITY_LOW", "PERSONAL_IMAGES_BLOCKED", "NO_ADAPTER"})


def summarise(rows: Sequence[ResultRow]) -> list[RouteSummary]:
    by_route: dict[str, list[ResultRow]] = defaultdict(list)
    for r in rows:
        by_route[r.route_label].append(r)
    out = []
    for label, group in by_route.items():
        ok = [r for r in group if r.status == "OK"]
        errors: dict[str, int] = defaultdict(int)
        for r in group:
            if r.status != "OK":
                errors[r.status] += 1
        # Refusal rate on real people's photos (P0.3): only calls that reached a provider.
        person = [r for r in group if r.has_person and r.status not in _NOT_CALLED]
        costs: dict[str, Decimal] = defaultdict(Decimal)
        for r in group:
            if r.cost is not None:
                costs[r.cost_unit or "?"] += r.cost
        timed = [r.run_ms for r in ok]
        out.append(
            RouteSummary(
                label=label,
                research=group[0].research,
                rows=len(group),
                ok=len(ok),
                accepted=_rate(sum(r.accepted for r in group), len(group)),
                borderline=sum(r.qc_verdict == "BORDERLINE" for r in ok),
                qc_fail=sum(r.qc_verdict == "FAIL" for r in ok),
                errors=dict(sorted(errors.items())),
                refused_on_person=_rate(
                    sum(r.status == "CONTENT_REFUSED" for r in person), len(person)
                ),
                mean_run_ms=f"{sum(timed) / len(timed):.0f}" if timed else "—",
                cost=" + ".join(f"{v} {k}" for k, v in sorted(costs.items())) or "—",
            )
        )
    return out


def by_tag(rows: Sequence[ResultRow]) -> tuple[list[str], list[str], dict[tuple[str, str], str]]:
    """Acceptance per tag (hard cases) x route."""
    routes = list(dict.fromkeys(r.route_label for r in rows))
    tags = sorted({t for r in rows for t in r.tags})
    cells: dict[tuple[str, str], str] = {}
    for tag in tags:
        for route in routes:
            group = [r for r in rows if r.route_label == route and tag in r.tags]
            cells[(tag, route)] = _rate(sum(r.accepted for r in group), len(group))
    return tags, routes, cells


# ---------- HTML ----------

# Persian RTL template next to this module (no external resource; see module docstring).
_TEMPLATE = Path(__file__).with_name("report.html.j2")


@dataclass
class _CaseView:
    id: str
    tags: list[str]
    inputs: list[str]
    cells: dict[str, list[ResultRow]]


def write_html(rows: Sequence[ResultRow], path: Path, meta: dict[str, Any]) -> None:
    env = jinja2.Environment(autoescape=True, undefined=jinja2.StrictUndefined)
    cases: dict[str, _CaseView] = {}
    for r in rows:
        view = cases.setdefault(r.case_id, _CaseView(r.case_id, r.tags, r.inputs, {}))
        view.inputs = view.inputs or r.inputs
        view.cells.setdefault(r.route_label, []).append(r)
    tags, tag_routes, tag_cells = by_tag(rows)
    html = env.from_string(_TEMPLATE.read_text(encoding="utf-8")).render(
        meta=meta,
        summary=summarise(rows),
        tags=tags,
        tag_routes=tag_routes,
        tag_cells=tag_cells,
        routes=list(dict.fromkeys(r.route_label for r in rows)),
        cases=list(cases.values()),
        rows=rows,
        check_names=CHECK_NAMES,
        research_label=RESEARCH_LABEL,
    )
    path.write_text(html, encoding="utf-8")
