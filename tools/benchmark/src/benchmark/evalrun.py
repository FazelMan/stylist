"""EvalRun (docs/06 §5 and §8 step 4, M1.13 task 8): the metrics of one benchmark run, the
configuration that produced them, and how they are recorded.

A run is written as `evalrun.json` next to the report. With `--record` it is also inserted into
`eval_runs` and its report uploaded to the private bucket (`eval/runs/<id>/report.html`).
The CI gate compares the committed result of the current configuration with the baseline
(Decision Q159): CI never reaches a provider, so the real run happens outside CI."""

import hashlib
import json
import statistics
import uuid
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from benchmark.runner import ResultRow

# Files whose change needs a new EvalRun (rule 12): prompts, routing, providers and QC.
_CONFIG_FILES = ("routing.yaml", "providers.yaml", "qc.yaml")


class Rate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    accepted: int
    total: int

    @property
    def rate(self) -> float:
        return self.accepted / self.total if self.total else 0.0


class Metrics(BaseModel):
    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, validate_by_name=True)
    overall: Rate
    by_tag: dict[str, Rate] = Field(default_factory=dict)
    by_route: dict[str, Rate] = Field(default_factory=dict)
    cost: dict[str, str] = Field(default_factory=dict)
    run_ms_p50: int = 0
    run_ms_p95: int = 0


class EvalRunFile(BaseModel):
    """The committed result of one run (apps/ai-worker/eval/runs/<configKey>.json); JSON keys
    are camelCase like the `eval_runs` columns."""

    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, validate_by_name=True)
    id: str
    config_key: str
    config_snapshot: dict[str, Any]
    case_count: int
    metrics: Metrics
    passed_gate: bool = False
    report_key: str = ""
    fake: bool = True
    created_at: str


def config_key(config_dir: Path, prompts_dir: Path | None = None) -> str:
    """Hash of the prompt, routing, provider and QC files: one EvalRun per configuration.
    `prompts_dir` replaces config_dir/prompts (benchmark --prompt-dir)."""
    digest = hashlib.sha256()
    prompts = prompts_dir or config_dir / "prompts"
    files = [
        (p, "prompts/" + p.relative_to(prompts).as_posix()) for p in sorted(prompts.rglob("*.j2"))
    ]
    files += [(config_dir / name, name) for name in _CONFIG_FILES]
    for path, name in files:
        if not path.is_file():
            continue
        digest.update(name.encode())
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()[:16]


def _p(values: list[int], q: float) -> int:
    if not values:
        return 0
    if len(values) == 1:
        return values[0]
    return round(statistics.quantiles(values, n=100, method="inclusive")[int(q * 100) - 1])


def compute_metrics(rows: Sequence[ResultRow]) -> Metrics:
    by_tag: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    by_route: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    cost: dict[str, Decimal] = defaultdict(Decimal)
    for r in rows:
        ok = int(r.accepted)
        for tag in r.tags:
            by_tag[tag][0] += ok
            by_tag[tag][1] += 1
        by_route[r.route_label][0] += ok
        by_route[r.route_label][1] += 1
        if r.cost is not None:
            cost[r.cost_unit or "?"] += r.cost
    run_ms = sorted(r.run_ms for r in rows)
    return Metrics(
        overall=Rate(accepted=sum(int(r.accepted) for r in rows), total=len(rows)),
        by_tag={k: Rate(accepted=v[0], total=v[1]) for k, v in sorted(by_tag.items())},
        by_route={k: Rate(accepted=v[0], total=v[1]) for k, v in sorted(by_route.items())},
        cost={k: str(v) for k, v in sorted(cost.items())},
        run_ms_p50=_p(run_ms, 0.5),
        run_ms_p95=_p(run_ms, 0.95),
    )


def build_evalrun(
    rows: Sequence[ResultRow],
    *,
    capability: str,
    config_dir: Path,
    prompts_dir: Path | None,
    fake: bool,
) -> EvalRunFile:
    snapshot = {
        "capability": capability,
        "routerConfigVersions": sorted({r.router_config_version for r in rows}),
        "qcConfigVersions": sorted({r.qc_config_version for r in rows}),
        "promptVersions": sorted({r.prompt_version for r in rows if r.prompt_version}),
        "routes": sorted({r.route_label for r in rows}),
    }
    return EvalRunFile(
        id=f"er_{uuid.uuid4().hex[:24]}",
        config_key=config_key(config_dir, prompts_dir),
        config_snapshot=snapshot,
        case_count=len({r.case_id for r in rows}),
        metrics=compute_metrics(rows),
        fake=fake,
        created_at=datetime.now(UTC).isoformat(timespec="seconds"),
    )


def write_evalrun(run: EvalRunFile, path: Path) -> None:
    path.write_text(
        json.dumps(run.model_dump(mode="json", by_alias=True), indent=2, ensure_ascii=False) + "\n"
    )


def read_evalrun(path: Path) -> EvalRunFile:
    return EvalRunFile.model_validate_json(path.read_text(encoding="utf-8"))


def record(run: EvalRunFile, report: Path) -> EvalRunFile:
    """Uploads the report to the private bucket and inserts the row into `eval_runs`."""
    import psycopg
    from ai_worker.settings import load_settings
    from ai_worker.storage import S3Storage

    settings = load_settings()
    key = f"eval/runs/{run.id}/report.html"
    S3Storage(settings).put(key, report.read_bytes(), "text/html; charset=utf-8")
    recorded = run.model_copy(update={"report_key": key})
    with psycopg.connect(str(settings.database_url)) as conn:
        conn.execute(
            'INSERT INTO eval_runs ("id", "configSnapshot", "caseCount", "metrics", "passedGate",'
            ' "reportKey") VALUES (%s, %s, %s, %s, %s, %s)',
            (
                recorded.id,
                json.dumps({**recorded.config_snapshot, "configKey": recorded.config_key}),
                recorded.case_count,
                recorded.metrics.model_dump_json(by_alias=True),
                recorded.passed_gate,
                key,
            ),
        )
    return recorded
