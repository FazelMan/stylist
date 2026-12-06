"""ENRICH_ATTRIBUTES (M1.8): the JSON schema, the cleaning of the model's answer (AI never fills
a measurement), fallback on a broken answer, traces, and agreement of the vocabulary with
packages/contracts/src/catalog.ts."""

import json
import re
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from test_ai_job import GARMENT, MemRepo, MemStorage

from ai_worker.ai import attributes
from ai_worker.ai.attributes import clean, json_schema, states_size
from ai_worker.ai.enrich import CAPABILITY, handle_enrich_job
from ai_worker.ai.job import AiDeps, RefRow
from ai_worker.prompts import Prompts
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.queue import Job
from ai_worker.router import (
    AdapterError,
    ErrorKind,
    FakeAdapter,
    GenerationRequest,
    GenerationResult,
    Route,
    Router,
    build_router,
    load_router_config,
)
from ai_worker.router.fake import schema_instance

REPO_ROOT = Path(__file__).resolve().parents[4]
CATEGORIES = [
    {"id": "top.shirt", "name": "پیراهن"},
    {"id": "top.tshirt", "name": "تیشرت"},
    {"id": "bottom.jeans", "name": "شلوار جین"},
]
IDS = [c["id"] for c in CATEGORIES]


def good_answer(**over: Any) -> dict[str, Any]:
    answer: dict[str, Any] = {
        "category": {"value": "top.shirt", "confidence": 0.93},
        "attributes": {
            "fit": {"value": "REGULAR", "confidence": 0.81},
            "length_class": {"value": "REGULAR", "confidence": 0.55},
            "leg_shape": {"value": None, "confidence": 0},
            "sleeve_type": {"value": "LONG", "confidence": 0.97},
            "pattern": {"value": "STRIPED", "confidence": 0.9},
            "occasion": {"value": ["OFFICE", "CASUAL", "OFFICE"], "confidence": 0.7},
            "style_tags": {"value": ["کلاسیک", "رسمی"], "confidence": 0.6},
            "material": {"value": [{"name": "نخ"}], "confidence": 0.4},
        },
        "title": "پیراهن مردانه راه‌راه آستین بلند",
        "description": "پیراهن نخی راه‌راه با یقه کلاسیک.",
    }
    answer.update(over)
    return answer


def job(input_: dict[str, Any] | None = None) -> Job:
    return Job(
        id="job1",
        shop_id="shop1",
        type="ENRICH_ATTRIBUTES",
        input=input_
        or {
            "productId": "prod1",
            "refs": [{"mediaId": "g1", "role": "GARMENT"}],
            "title": "پیراهن",
            "description": None,
            "categoryId": "top.shirt",
            "categories": CATEGORIES,
        },
        attempts=1,
        max_attempts=3,
        queue_ms=42,
    )


class Scripted:
    """An adapter answering each route with a fixed JSON (or raising), recording requests."""

    name = "scripted"

    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers = answers
        self.requests: list[tuple[str, GenerationRequest]] = []

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        self.requests.append((route.key, req))
        answer = self.answers.get(route.key, self.answers.get("*"))
        if isinstance(answer, ErrorKind):
            raise AdapterError(answer, "scripted")
        return GenerationResult(
            json=answer,
            text=json.dumps(answer),
            provider_ms=5,
            cost=Decimal("0"),
            cost_unit="tokens",
            provider_model=route.model,
        )


def deps(adapter: Any) -> tuple[AiDeps, MemRepo, MemStorage]:
    repo = MemRepo({"g1": RefRow("g1", "shops/shop1/g1.png")})
    storage = MemStorage({"shops/shop1/g1.png": GARMENT})

    def router_for() -> Router:
        return build_router(load_router_config(), fake=True, fake_adapter=adapter)

    d = AiDeps(
        repo=repo,
        storage=storage,
        router_for=router_for,
        qc=QualityControl(load_qc_config()),
        prompts=Prompts(),
        worker_version="sha-test",
        fake=True,
    )
    return d, repo, storage


# ---------- schema ----------


def _numeric_paths(schema: dict[str, Any], path: str = "") -> list[str]:
    found: list[str] = []
    kind = schema.get("type")
    kinds = kind if isinstance(kind, list) else [kind]
    if "number" in kinds or "integer" in kinds:
        found.append(path)
    for name, sub in schema.get("properties", {}).items():
        found += _numeric_paths(sub, f"{path}.{name}")
    if "items" in schema:
        found += _numeric_paths(schema["items"], f"{path}[]")
    return found


def test_schema_has_no_numeric_field_but_confidence() -> None:
    """Acceptance (M1.8): AI never fills a numeric size; the only number it gives is confidence."""
    paths = _numeric_paths(json_schema(IDS))
    assert paths, "confidence fields are numbers"
    assert all(p.endswith(".confidence") for p in paths), paths


def test_schema_is_strict() -> None:
    def walk(s: dict[str, Any]) -> None:
        if s.get("type") == "object" or "properties" in s:
            assert s["additionalProperties"] is False
            assert set(s["required"]) == set(s["properties"])
            for sub in s["properties"].values():
                walk(sub)
        if "items" in s:
            walk(s["items"])

    schema = json_schema(IDS)
    walk(schema)
    assert schema["properties"]["category"]["properties"]["value"]["enum"] == [*IDS, None]
    assert set(schema["properties"]["attributes"]["properties"]) == set(attributes.ATTRIBUTE_KEYS)


def test_vocabulary_matches_contracts() -> None:
    """The worker's vocabulary mirrors ATTRIBUTE_ENUMS and OCCASIONS of @stylist/contracts."""
    src = (REPO_ROOT / "packages/contracts/src/catalog.ts").read_text(encoding="utf-8")
    block = src[src.index("export const ATTRIBUTE_ENUMS") : src.index("} as const;")]
    ts_enums = {
        key: tuple(re.findall(r"'([A-Z_]+)'", values))
        for key, values in re.findall(r"(\w+): \[([^\]]*)\]", block)
    }
    assert ts_enums == attributes.ENUMS
    occ = src[src.index("export const OCCASIONS") :]
    occ = occ[: occ.index("] as const")]
    assert tuple(re.findall(r"'([A-Z_]+)'", occ)) == attributes.OCCASIONS
    keys = src[src.index("export const attributeValueSchemas") :]
    keys = keys[: keys.index("} as const")]
    assert set(re.findall(r"^\s+(\w+): ", keys, re.M)) == set(attributes.ATTRIBUTE_KEYS)


# ---------- cleaning ----------


def test_clean_keeps_vocabulary_values_and_drops_numbers() -> None:
    answer = good_answer()
    answer["attributes"]["chest_flat"] = {"value": 52, "confidence": 0.9}
    answer["attributes"]["fit"] = {"value": "SUPER_SLIM", "confidence": 0.9}
    answer["attributes"]["material"] = {
        "value": [{"name": "نخ", "pct": 80}, {"name": "پلی‌استر", "pct": 20}],
        "confidence": 1.4,
    }
    answer["length_cm"] = 72
    out = clean(answer, IDS)
    res = out.result
    assert res["category"] == {"value": "top.shirt", "confidence": 0.93}
    assert "chest_flat" not in res["attributes"]
    assert "fit" not in res["attributes"]  # not in the vocabulary
    assert res["attributes"]["material"] == {
        "value": [{"name": "نخ", "pct": None}, {"name": "پلی‌استر", "pct": None}],
        "confidence": 1.0,
    }
    assert res["attributes"]["occasion"]["value"] == ["OFFICE", "CASUAL"]
    assert "leg_shape" not in res["attributes"]  # null = not applicable
    assert {"chest_flat", "fit", "length_cm"} <= set(out.dropped)
    for slot in res["attributes"].values():
        assert 0 <= slot["confidence"] <= 1


# Persian digits with the Arabic decimal separator, escaped (ruff RUF001).
DECIMAL_FA = "\u0637\u0648\u0644 \u06f3\u06f5\u066b\u06f5 \u0633\u0627\u0646\u062a\u06cc"


@pytest.mark.parametrize(
    "text",
    ["پیراهن با قد ۷۲ سانت", "length 72cm", DECIMAL_FA, "عرض 40 mm", "12 inch"],
)
def test_text_stating_a_size_is_dropped(text: str) -> None:
    assert states_size(text)
    out = clean(good_answer(title=text, description=text), IDS)
    assert out.result["title"] is None and out.result["description"] is None
    assert {"title", "description"} <= set(out.dropped)


@pytest.mark.parametrize(
    "text",
    ["تاپ آبی spunی با یقه گرد", "مناسب Für فصول گرم", "پیراهن 夏季 نخی", "لباس Кубка"],
)
def test_text_with_another_script_is_dropped(text: str) -> None:
    """Free models leak foreign words into Persian (M1.8 findings): such text is not shown."""
    answer = good_answer(title=text, description=text)
    answer["attributes"]["style_tags"] = {"value": [text, "کلاسیک"], "confidence": 0.8}
    res = clean(answer, IDS).result
    assert res["title"] is None and res["description"] is None
    assert res["attributes"]["style_tags"]["value"] == ["کلاسیک"]


def test_text_without_size_is_kept() -> None:
    out = clean(good_answer(), IDS)
    assert out.result["title"] == "پیراهن مردانه راه‌راه آستین بلند"
    assert not states_size("سایز 38 موجود است")


def test_unknown_category_is_dropped() -> None:
    out = clean(good_answer(category={"value": "kids.dress", "confidence": 0.9}), IDS)
    assert out.result["category"] is None


@pytest.mark.parametrize("answer", [None, [], "text", {"attributes": "x"}])
def test_clean_never_raises(answer: Any) -> None:
    res = clean(answer, IDS).result
    assert res["attributes"] == {}


# ---------- the job ----------


def test_enrich_job_succeeds_with_trace_and_cleaned_result() -> None:
    adapter = Scripted({"*": good_answer()})
    d, repo, storage = deps(adapter)
    assert handle_enrich_job(job(), d) == "SUCCEEDED"
    [fin] = repo.finished
    assert fin.status == "SUCCEEDED" and fin.error_code is None
    assert fin.qc["enrichment"]["attributes"]["sleeve_type"]["value"] == "LONG"
    assert fin.qc["promptVersion"] == "attribute_extraction/default@1"
    assert fin.qc["outputs"] == []
    [trace] = fin.traces
    assert trace.final_verdict == "PASS" and trace.output_key == fin.output_keys[0]
    assert trace.qc_results == [
        {"check": "json_schema", "score": None, "threshold": None, "verdict": "PASS"}
    ]
    assert fin.trace_common["structuredInput"]["capability"] == CAPABILITY
    assert fin.trace_common["structuredInput"]["structured"] == {"category": "top.shirt"}
    assert len(fin.trace_common["inputHashes"]) == 1
    stored = json.loads(storage.objects[fin.output_keys[0]])
    assert stored["answer"]["category"]["value"] == "top.shirt"
    # The request: one garment image, JSON output with the strict schema, the seller's text.
    [(route, req)] = adapter.requests
    assert route == "apinex:free/claude-sonnet-4.6"
    assert req.output == "json" and req.json_schema == json_schema(IDS)
    assert [i.role for i in req.images] == ["GARMENT"]
    assert "«پیراهن»" in req.prompt and "top.tshirt" in req.prompt
    assert req.user_ref is not None and "job1" not in req.user_ref


def test_broken_answer_falls_back_to_the_next_free_route() -> None:
    adapter = Scripted({"apinex:free/claude-sonnet-4.6": {"oops": 1}, "*": good_answer()})
    d, repo, _ = deps(adapter)
    assert handle_enrich_job(job(), d) == "SUCCEEDED"
    [fin] = repo.finished
    assert [t.final_verdict for t in fin.traces] == ["FAIL", "PASS"]
    assert fin.traces[0].fallback_reason == "QC_HARD_FAIL"
    assert fin.provider_model == "free/qwen-3.8-max"  # second free route


def test_every_route_failing_fails_the_job_with_traces() -> None:
    adapter = Scripted({"*": ErrorKind.PROVIDER_5XX})
    d, repo, storage = deps(adapter)
    assert handle_enrich_job(job(), d) == "PROVIDER_ERROR"
    [fin] = repo.finished
    assert fin.status == "FAILED" and "enrichment" not in fin.qc
    assert len(fin.traces) == 3 and fin.output_keys == []
    assert all(not k.endswith("-llm.json") for k in storage.objects)


def test_invalid_input_fails_without_a_call() -> None:
    adapter = Scripted({"*": good_answer()})
    d, repo, _ = deps(adapter)
    assert handle_enrich_job(job({"productId": "p"}), d) == "JOB_INPUT_INVALID"
    assert adapter.requests == [] and repo.finished[0].status == "FAILED"


def test_missing_image_fails_without_a_call() -> None:
    adapter = Scripted({"*": good_answer()})
    d, _, _ = deps(adapter)
    spec = dict(job().input, refs=[{"mediaId": "gone", "role": "GARMENT"}])
    assert handle_enrich_job(job(spec), d) == "JOB_INPUT_INVALID"
    assert adapter.requests == []


def test_fake_adapter_answers_a_valid_instance_of_the_schema() -> None:
    """Offline flows (FAKE_PROVIDER=1, E2E) get a well-formed answer."""
    instance = schema_instance(json_schema(IDS))
    res = clean(instance, IDS)
    assert res.dropped == [] and res.result["title"] == "نمونه آزمایشی"
    assert res.result["category"] == {"value": "top.shirt", "confidence": 0.9}
    assert res.result["attributes"]["fit"]["value"] == "SLIM"
    d, repo, _ = deps(FakeAdapter())
    assert handle_enrich_job(job(), d) == "SUCCEEDED"
    assert repo.finished[0].qc["enrichment"]["attributes"]["fit"]["value"] == "SLIM"
