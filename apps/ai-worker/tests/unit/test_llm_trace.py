"""M1.13 task 11 (docs/06 §10): every LLM attempt gets a trace row with versions, model, time and
cost; the answer goes to the job's private folder, never into the trace row."""

import json
from decimal import Decimal

from ai_worker.ai.llm import llm_traces
from ai_worker.queue import Job
from ai_worker.router import Attempt, RouterOutcome
from ai_worker.router.types import ErrorKind, GenerationResult, Route


class FakeStorage:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def get(self, key: str) -> bytes | None:
        return self.objects.get(key)

    def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data


JOB = Job(id="j1", shop_id="s1", type="ENRICH_ATTRIBUTES", input={}, attempts=1, max_attempts=3)
OR = Route(provider="openrouter", protocol="openai_chat", model="anthropic/claude-sonnet-5.5")
AX = Route(provider="apinex", protocol="anthropic_messages", model="claude-sonnet-5.5")


def test_fallback_then_answer() -> None:
    outcome = RouterOutcome(
        capability="attribute_extraction",
        config_version="routing-x+abc",
        attempts=[
            Attempt(
                index=0,
                route=OR,
                adapter="openai_chat",
                run_ms=40,
                error=ErrorKind.MALFORMED_OUTPUT,
                fallback_reason="MALFORMED_OUTPUT",
            ),
            Attempt(
                index=1,
                route=AX,
                adapter="anthropic_messages",
                run_ms=55,
                result=GenerationResult(
                    json={"color": "navy"},
                    text='{"color": "navy"}',
                    provider_ms=50,
                    cost=Decimal(812),
                    cost_unit="tokens",
                    provider_model="claude-sonnet-5.5",
                ),
            ),
        ],
    )
    storage = FakeStorage()
    rows, key = llm_traces(
        JOB,
        outcome,
        prompt_versions={
            OR.key: "attribute_extraction/default@1",
            AX.key: "attribute_extraction/default@1",
        },
        storage=storage,
        fake=False,
        first_attempt=0,
        json_expected=True,
    )
    assert key == "shops/s1/jobs/j1/a1-llm.json"
    assert json.loads(storage.objects[key]) == {"answer": {"color": "navy"}}
    first, second = rows
    assert (first.adapter, first.final_verdict, first.fallback_reason) == (
        "openrouter/openai_chat",
        "FAIL",
        "MALFORMED_OUTPUT",
    )
    assert first.qc_results[0]["verdict"] == "FAIL" and first.output_key is None
    assert second.provider_model == "claude-sonnet-5.5"
    assert second.prompt_version == "attribute_extraction/default@1"
    assert (second.provider_cost, second.provider_cost_unit, second.provider_ms) == (
        Decimal(812),
        "tokens",
        50,
    )
    assert second.qc_results == [
        {"check": "json_schema", "score": None, "threshold": None, "verdict": "PASS"}
    ]
    assert second.output_key == key and second.attempt == 1
    # The answer is never part of the trace row.
    assert "navy" not in repr(rows)


def test_no_answer_stores_nothing() -> None:
    outcome = RouterOutcome(
        capability="qc_vlm_judge",
        config_version="v",
        attempts=[Attempt(index=0, route=OR, adapter="openai_chat", error=ErrorKind.TIMEOUT)],
    )
    storage = FakeStorage()
    rows, key = llm_traces(
        JOB,
        outcome,
        prompt_versions={},
        storage=storage,
        fake=True,
        first_attempt=3,
        json_expected=False,
    )
    assert key is None and storage.objects == {}
    assert rows[0].adapter == "fake:openrouter/openai_chat" and rows[0].attempt == 3
    assert rows[0].qc_results == []
