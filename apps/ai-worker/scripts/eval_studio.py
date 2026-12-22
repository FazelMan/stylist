"""EvalRun of the studio routes: dress, restyle, rack and photoshoot shot (rule 12, ADR 0084).

Runs the real job handler (preprocessing → Model Router → QC per attempt) for the cases of a
manifest, without the database: nothing is written to the shop, no credit moves. The inputs are
the ones the API builds (`refs`, `structured`, `edit`…), the photos are read from the private
bucket, the outputs go to `--out`. RESTYLE cases may take the accepted output of an earlier case
as their photo (`"from": "<case id>"`), so no real person's face is needed.

Money (owner's rules): before every provider request the worst case is written to the budget
ledger (`--budget`, TSV: time, id, model, cents, note); the run stops before `--cap-cents`. A
request whose outcome is unclear stays counted as spent. Automatic QC only: a person still has to
look at every accepted output before the verdict.

    python scripts/eval_studio.py MANIFEST.json --out DIR --budget FILE --cap-cents 249 \
        [--only ID ...] [--parallel 2]
MANIFEST: [{"id", "type": a STUDIO_JOB_TYPES value except IDENTITY_PACK_CREATE, "tags", "input",
            "keys": {mediaId: key}, "from": case id | null}]
FAKE_PROVIDER decides fake or real, as in the worker.
"""

from __future__ import annotations

import argparse
import json
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from ai_worker.__main__ import DEFAULT_MODELS_DIR, STUDIO_ROUTING
from ai_worker.ai.job import AiDeps, Finish, RefRow, handle_ai_job
from ai_worker.ai.photoshoot import handle_photoshoot_shot
from ai_worker.prompts import Prompts
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.qc.backends import load_qc_backends
from ai_worker.queue import Job
from ai_worker.router import (
    GenerationRequest,
    GenerationResult,
    Route,
    Router,
    RouterOutcome,
    build_router,
    config_dir,
    load_router_config,
)
from ai_worker.settings import Settings
from ai_worker.storage import S3Storage

CENTS = {"nano-banana-3": 3, "gpt-image-2.6-flare": 5}  # list prices (private_beta.PRICES)
FROM_KEY = "eval/"


# Unanswered requests in a row (timeout, 5xx) before the whole run stops: the way to the provider is
# broken then, not the prompt, and every further request may still be billed (2026-12-22: 14 of 14).
OUTAGE_AFTER = 2


class StopRunError(RuntimeError):
    """No further paid request in this run; the message is the case outcome."""


class Ledger:
    def __init__(self, path: Path, cap: int) -> None:
        self.path, self.cap, self._lock = path, cap, threading.Lock()
        self._unanswered = 0

    def spent(self) -> int:
        total = 0
        for line in self.path.read_text(encoding="utf-8").splitlines():
            parts = line.split("\t")
            if len(parts) >= 4 and parts[3].lstrip("-").isdigit():
                total += int(parts[3])
        return total

    def reserve(self, case: str, model: str) -> None:
        cents = CENTS[model]  # an unpriced model must never be called
        with self._lock:
            if self._unanswered >= OUTAGE_AFTER:
                raise StopRunError("PROVIDER_OUTAGE")
            if self.spent() + cents > self.cap:
                raise StopRunError("CAP_REACHED")
            self._unanswered += 1  # until `answered` says otherwise
            now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
            with self.path.open("a", encoding="utf-8") as f:
                f.write(f"{now}\t{case}\t{model}\t{cents}\treserve worst case\n")

    def answered(self) -> None:
        with self._lock:
            self._unanswered = 0


def accepted(out: Path, case: str) -> Path | None:
    """The accepted output of a case (raw candidates are named <case>.try<n>.img)."""
    found = [p for p in out.glob(f"{case}.*") if p.suffix in {".png", ".jpg", ".webp"}]
    return found[0] if found else None


class EvalStorage:
    """Reads the shop's private bucket; writes only below the output directory."""

    def __init__(self, s3: S3Storage, out: Path, case: str) -> None:
        self.s3, self.out, self.case = s3, out, case

    def get(self, key: str) -> bytes | None:
        if key.startswith(FROM_KEY):
            made = accepted(self.out, key.removeprefix(FROM_KEY))
            return made.read_bytes() if made else None
        return self.s3.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        (self.out / f"{self.case}.{key.rsplit('.', 1)[-1]}").write_bytes(data)

    def delete(self, keys: list[str]) -> None:
        raise NotImplementedError

    def put_public(self, key: str, data: bytes, content_type: str) -> None:
        raise NotImplementedError

    def delete_public(self, keys: list[str]) -> None:
        raise NotImplementedError


class EvalRepo:
    """The manifest instead of the database; keeps the job's result for the report."""

    def __init__(self, keys: dict[str, str]) -> None:
        self.keys = keys
        self.result: Finish | None = None

    def load_refs(self, shop_id: str, media_ids: list[str]) -> dict[str, RefRow]:
        return {m: RefRow(m, self.keys[m]) for m in media_ids if m in self.keys}

    def load_shopper_photo(self, shop_id: str, photo_id: str) -> RefRow | None:
        return None  # never a shopper's photo here

    def trace_count(self, job: Job) -> int:
        return 0

    def finish(self, job: Job, finish: Finish) -> bool:
        self.result = finish
        return True


class BudgetRouter:
    """The worker's Router with a ledger line before, and the raw answer kept after, each call."""

    def __init__(self, router: Router, ledger: Ledger, out: Path, case: str, fake: bool) -> None:
        self.router, self.ledger, self.out, self.case = router, ledger, out, case
        self.fake = fake

    def run(self, capability: str, req: Any, *, evaluate: Any, **kwargs: Any) -> RouterOutcome:
        answers = 0

        def request_for(route: Route) -> GenerationRequest:
            built: GenerationRequest = req(route)
            if not self.fake:
                self.ledger.reserve(self.case, route.model)
            return built

        def keep(result: GenerationResult, route: Route) -> Any:
            nonlocal answers
            answers += 1
            self.ledger.answered()
            (self.out / f"{self.case}.try{answers}.img").write_bytes(result.images[0])
            return evaluate(result, route)

        return self.router.run(capability, request_for, evaluate=keep, **kwargs)


def run_case(case: dict[str, Any], settings: Settings, out: Path, ledger: Ledger) -> dict[str, Any]:
    cid, source = str(case["id"]), case.get("from")
    keys = dict(case["keys"])
    if source:
        if accepted(out, source) is None:
            return {"id": cid, "type": case["type"], "outcome": "SKIPPED_NO_SOURCE"}
        keys = {case["input"]["refs"][0]["mediaId"]: f"{FROM_KEY}{source}"}
    cfg = config_dir(settings.ai_config_dir)
    # Own QC per case: the OpenCV face detector is not thread safe.
    qc = QualityControl(
        load_qc_config(cfg),
        load_qc_backends(Path(settings.local_models_dir or DEFAULT_MODELS_DIR)),
    )
    fake = settings.fake_provider
    router = build_router(
        load_router_config(cfg, routing_file=STUDIO_ROUTING), fake=fake, api_keys=settings.api_keys
    )
    repo = EvalRepo(keys)
    deps = AiDeps(
        repo=repo,
        storage=EvalStorage(S3Storage(settings), out, cid),
        router_for=lambda: BudgetRouter(router, ledger, out, cid, fake),  # type: ignore[arg-type,return-value]
        qc=qc,
        prompts=Prompts(cfg),
        worker_version=settings.git_sha,
        fake=fake,
    )
    job = Job(f"eval-{cid}", "eval", case["type"], case["input"], 1, 1)
    row: dict[str, Any] = {"id": cid, "type": case["type"], "tags": case.get("tags", [])}
    try:
        shot = case["type"] == "PHOTOSHOOT_SHOT"
        row["outcome"] = handle_photoshoot_shot(job, deps) if shot else handle_ai_job(job, deps)
    except StopRunError as stop:
        return row | {"outcome": str(stop)}
    done = repo.result
    if done is not None:
        row |= {
            "qc": {k: done.qc.get(k) for k in ("routerConfigVersion", "promptVersion", "label")},
            "errors": [a.get("errorDetail") for a in done.qc.get("attempts", [])],
            "attempts": [
                {
                    "model": t.provider_model,
                    "prompt": t.prompt_version,
                    "verdict": t.final_verdict,
                    "fallback": t.fallback_reason,
                    "ms": t.run_ms,
                    "failed": [r["check"] for r in t.qc_results if r["verdict"] == "FAIL"],
                    "scores": {r["check"]: r["score"] for r in t.qc_results},
                }
                for t in done.traces
                if not t.adapter.startswith("local/")  # a photoshoot's own steps
            ],
        }
    return row


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("manifest", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--budget", type=Path, required=True)
    ap.add_argument("--cap-cents", type=int, required=True)
    ap.add_argument("--only", nargs="*", default=None)
    ap.add_argument("--parallel", type=int, default=2)
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    if not args.budget.is_file():
        raise SystemExit("the budget ledger must exist: a missing one would hide earlier spending")
    ledger = Ledger(args.budget, args.cap_cents)
    settings = Settings()
    cases = json.loads(args.manifest.read_text(encoding="utf-8"))
    chosen = [c for c in cases if args.only is None or c["id"] in args.only]
    results = args.out / "results.jsonl"
    with ThreadPoolExecutor(max_workers=args.parallel) as pool:
        for row in pool.map(lambda c: run_case(c, settings, args.out, ledger), chosen):
            with results.open("a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
            print(json.dumps(row, ensure_ascii=False), flush=True)
    print("ledger (worst case):", ledger.spent(), "of", args.cap_cents, "cents")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
