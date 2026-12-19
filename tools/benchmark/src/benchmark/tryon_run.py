"""One real consumer pipeline per synthetic pair. Default is an offline cost plan.

A fresh directory acts as a run lock. Never re-send a paid edit after interruption.
The estimate uses the observed tariff, not a provider-enforced account spending limit.
"""

import argparse
import json
import os
from decimal import Decimal
from pathlib import Path

import httpx
from ai_worker.ai.request import build_request_for, prepare_refs, qc_input
from ai_worker.ai.tryon_retry import TryonRetry
from ai_worker.output import normalise
from ai_worker.qc import Evaluation
from ai_worker.router import job_key_hash

from benchmark.manifest import Case, load_manifest
from benchmark.runner import BenchmarkEnv, build_env
from benchmark.tryon_audit import audit

CENTS = {"nano-banana-3": 3, "gpt-image-2.6-flare": 5}
CAPABILITY = "consumer_tryon"


def stop_reason(total: int, failures: int, remaining: int) -> str | None:
    if (total - failures) * 10 <= 9 * total:
        return "target_unreachable"
    if remaining < sum(CENTS.values()):
        return "budget"
    return None


def balance(client: httpx.Client, key: str) -> int:
    response = client.get(
        "https://api.apinex.bond/v1/balance",
        headers={"Authorization": f"Bearer {key}"},
        timeout=15,
        follow_redirects=False,
    )
    response.raise_for_status()
    amount = Decimal(str(response.json()["balance_usd"]))
    if not amount.is_finite() or amount < 0:
        raise ValueError("invalid balance")
    return int(amount * 100)


def pair(case: Case, env: BenchmarkEnv, directory: Path) -> tuple[str, int]:
    prepared = prepare_refs(
        [(ref.role, ref.path.read_bytes()) for ref in case.refs], env.qc.config.input
    )
    spec = case.job_input()
    source = qc_input(prepared, spec.structured, "tryon", CAPABILITY)
    if env.qc.tryon_problem(source.person):
        return "BLOCKED", 0
    versions: dict[str, str] = {}
    build = build_request_for(
        CAPABILITY,
        env.prompts,
        prepared,
        spec,
        user_ref=job_key_hash(case.id),
        versions=versions,
        find_face=env.qc.find_face,
    )
    retry = TryonRetry(
        build, lambda result, route: env.qc.evaluate(source, result.images), versions
    )
    outcome = env.router.run(
        CAPABILITY, retry.request, personal_images=True, job_key=case.id, evaluate=retry.evaluate
    )
    attempts = []
    cost = 0
    for attempt in outcome.attempts:
        # Count transport failures against the cap even if the provider may refund them.
        cost += CENTS[attempt.route.model]
        checks = attempt.evaluation
        attempts.append(
            {
                "model": attempt.route.model,
                "reported": attempt.result.provider_model if attempt.result else None,
                "error": attempt.error,
                "checks": checks.as_json() if isinstance(checks, Evaluation) else [],
            }
        )
    last = outcome.final
    ev = last.evaluation if last else None
    status = "ERROR"
    if isinstance(ev, Evaluation):
        status = "BLOCKED" if ev.content_blocked else "FAIL"
        passed = {x.check for x in ev.results if x.verdict == "PASS"}
        if (
            outcome.succeeded
            and last
            and last.result
            and ev.chosen is not None
            and ev.decision.verdict == "PASS"
            and {"face_preservation", "safety", "color_delta_e"}.issubset(passed)
        ):
            image = normalise(last.result.images[ev.chosen])
            (directory / f"{case.id}.{image.extension}").write_bytes(image.data)
            status = "PASS"
    trace = dict(
        attempts=attempts, prompts=versions, qc=env.qc.version, router=outcome.config_version
    )
    (directory / f"{case.id}.json").write_text(json.dumps(trace))
    return status, cost


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--models", type=Path)
    parser.add_argument("--live-budget-cents", type=int, default=0)
    args = parser.parse_args()
    audit(args.manifest, [])
    cases = load_manifest(args.manifest)
    cap = args.live_budget_cents
    print(
        json.dumps(dict(cases=len(cases), primary_cents=3 * len(cases), max_cents=8 * len(cases)))
    )
    if cap == 0:
        return
    if not args.models or not args.out or cap < 8:
        parser.error("live evaluation needs --out, --models and at least 8 cents")
    key = os.environ["APINEX_API_KEY"]
    with httpx.Client() as client:
        env = build_env(
            fake=False, client=client, models_dir=args.models, api_keys={"APINEX_API_KEY": key}
        )
        routes = env.router.routes(CAPABILITY)
        if tuple(r.model for r in routes) != tuple(CENTS) or any(
            r.provider != "apinex" or r.candidates != 1 for r in routes
        ):
            raise ValueError("unpriced route change")
        if env.qc.tryon_problem(None) == "QC_UNAVAILABLE":
            raise ValueError("identity or safety backend missing")
        initial = balance(client, key)
        if cap > initial:
            parser.error("insufficient account balance for requested cap")
        args.out.mkdir(mode=0o700, exist_ok=False)
        failures = spent = 0
        with (args.out / "reviews.jsonl").open("x") as reviews:
            for case in cases:
                available = balance(client, key)
                remaining = min(cap - spent, available, cap - initial + available)
                reason = stop_reason(len(cases), failures, remaining)
                if reason:
                    print(reason)
                    break
                status, cents = pair(case, env, args.out)
                spent += cents
                failures += status != "PASS"
                ok = status == "PASS"
                # A human must still verify product fidelity and score each delivered candidate.
                row = dict(
                    case_id=case.id, status=status, safety=ok, face=ok, product=False, ratings={}
                )
                print(json.dumps(row), file=reviews, flush=True)
                print(case.id, status, spent, flush=True)


if __name__ == "__main__":
    main()
