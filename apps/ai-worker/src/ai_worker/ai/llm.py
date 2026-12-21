"""Traces of LLM calls (M1.13 task 11, docs/06 §10 and §11): text and JSON capabilities
(attribute extraction, VLM judges) are traced in `generation_traces` like image attempts, with no
Langfuse and no LiteLLM in the MVP. The answer itself is stored as a JSON file in the job's
private folder (`outputKey`), never in the trace row or a log.

Wired into the ENRICH_ATTRIBUTES job in M1.8; M1.13 builds and tests the trace rows."""

import json
from typing import Any

from ai_worker.ai.job import TraceRow
from ai_worker.queue import Job
from ai_worker.router import Attempt, RouterOutcome
from ai_worker.storage import Storage


def _check(attempt: Attempt, json_expected: bool) -> list[dict[str, Any]]:
    """The one QC result of an LLM answer: a JSON answer validated against its schema (the
    Router reports a broken one as MALFORMED_OUTPUT)."""
    if not json_expected:
        return []
    ok = attempt.ok and attempt.result is not None and attempt.result.json is not None
    return [
        {
            "check": "json_schema",
            "score": None,
            "threshold": None,
            "verdict": "PASS" if ok else "FAIL",
        }
    ]


def llm_traces(
    job: Job,
    outcome: RouterOutcome,
    *,
    prompt_versions: dict[str, str],
    storage: Storage,
    fake: bool,
    first_attempt: int,
    json_expected: bool,
) -> tuple[list[TraceRow], str | None]:
    """Trace rows of every attempt of one LLM call, and the key of the stored final answer."""
    final = outcome.final
    output_key: str | None = None
    if outcome.succeeded and final is not None and final.result is not None:
        answer: Any = final.result.json if json_expected else final.result.text
        output_key = f"shops/{job.shop_id}/jobs/{job.id}/a{job.attempts}-llm.json"
        storage.put(
            output_key,
            json.dumps({"answer": answer}, ensure_ascii=False).encode(),
            "application/json",
        )
    rows: list[TraceRow] = []
    for attempt in outcome.attempts:
        result = attempt.result
        name = f"{attempt.route.provider}/{attempt.route.protocol or 'local'}"
        rows.append(
            TraceRow(
                attempt=first_attempt + attempt.index,
                adapter=f"fake:{name}" if fake else name,
                provider_model=(
                    result.provider_model
                    if result and result.provider_model
                    else attempt.route.model
                ),
                prompt_version=prompt_versions.get(attempt.route.key),
                qc_results=_check(attempt, json_expected),
                final_verdict="PASS" if attempt.ok else "FAIL",
                fallback_reason=attempt.fallback_reason,
                run_ms=attempt.run_ms,
                provider_ms=result.provider_ms if result else None,
                provider_cost=result.cost if result else None,
                provider_cost_unit=result.cost_unit if result else None,
                output_key=output_key if attempt is final and attempt.ok else None,
                account_id=attempt.account_id,
            )
        )
    return rows, output_key
