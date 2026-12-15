"""STYLIST_PARSE (ADR 0061): the stylist expert's answer is cleaned to the contract's shape,
unknown categories and Latin words are dropped, a broken answer falls back to the next route, the
shopper's text never reaches a trace, and a media_stylist worker can call nothing else."""

import json
import re
from pathlib import Path
from typing import Any

import pytest
from test_ai_job import MemRepo, MemStorage
from test_enrich import Scripted

from ai_worker.ai.job import AiDeps
from ai_worker.ai.readiness import assert_stylist_ready
from ai_worker.ai.stylist_parse import OCCASIONS, SLOTS, clean, handle_stylist_parse
from ai_worker.prompts import Prompts
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.queue import Job
from ai_worker.router import ConfigError, Router, build_router, load_router_config

REPO_ROOT = Path(__file__).resolve().parents[4]
ROUTING = "routing.stylist.yaml"
CATEGORIES = [
    {"id": "top.sweatshirt", "name": "سویشرت و هودی"},
    {"id": "top.tshirt", "name": "تیشرت"},
    {"id": "bottom.trousers", "name": "شلوار"},
    {"id": "acc.shoes", "name": "کفش"},
]
IDS = {c["id"] for c in CATEGORIES}
OWNER = "یه استایل جاگر و یه هودی خفن پسرونه میخوام"


def answer(**over: Any) -> dict[str, Any]:
    a: dict[str, Any] = {
        "gender": "MALE",
        "for_child": False,
        "occasion": None,
        "pieces": [
            {"category": "bottom.trousers", "word": "جاگر", "also": ["اسلش", "گرمکن"]},
            {"category": "top.sweatshirt", "word": "هودی", "also": ["سویشرت کلاه‌دار"]},
        ],
        "colors": [],
        "avoid_colors": [],
        "modest": False,
        "owned": [],
        "vibe": "اسپرت خیابانی",
    }
    a.update(over)
    return a


def job(text: str = OWNER) -> Job:
    return Job(
        id="job-st1",
        shop_id="platform",
        type="STYLIST_PARSE",
        input={"text": text, "categories": CATEGORIES},
        attempts=1,
        max_attempts=1,
        queue_ms=7,
    )


def deps(adapter: Any) -> tuple[AiDeps, MemRepo, MemStorage]:
    repo = MemRepo({})
    storage = MemStorage({})

    def router_for() -> Router:
        return build_router(
            load_router_config(routing_file=ROUTING), fake=True, fake_adapter=adapter
        )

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


def test_vocabulary_matches_contracts() -> None:
    src = (REPO_ROOT / "packages/contracts/src/stylist.ts").read_text(encoding="utf-8")
    occ = src[src.index("export const STYLIST_OCCASIONS") :]
    occ = occ[: occ.index("] as const")]
    assert re.findall(r"'([A-Z_]+)'", occ) == OCCASIONS
    slots = src[src.index("export const STYLIST_SLOTS") :]
    slots = slots[: slots.index("] as const")]
    assert re.findall(r"'([A-Z_]+)'", slots) == SLOTS


def test_owner_sentence_is_read_and_stored_in_qc() -> None:
    adapter = Scripted({"*": answer()})
    d, repo, _ = deps(adapter)
    assert handle_stylist_parse(job(), d) == "SUCCEEDED"
    finish = repo.finished[-1]
    st = finish.qc["stylist"]
    assert st["gender"] == "MALE"
    assert [p["category"] for p in st["pieces"]] == ["bottom.trousers", "top.sweatshirt"]
    assert st["pieces"][0]["word"] == "جاگر"
    assert st["pieces"][0]["also"] == ["اسلش", "گرمکن"]
    assert st["vibe"] == "اسپرت خیابانی"
    # The prompt held the text and the category list; the trace holds neither.
    route, req = adapter.requests[0]
    assert OWNER in req.prompt and "bottom.trousers" in req.prompt
    assert route.endswith("free/gemini-3.8-flash")
    common = json.dumps(finish.trace_common, ensure_ascii=False)
    assert OWNER not in common and "جاگر" not in common
    assert finish.traces and finish.traces[0].prompt_version == "stylist_parse/default@3"


def test_unknown_categories_latin_words_and_duplicates_are_dropped() -> None:
    raw = answer(
        pieces=[
            {"category": "bottom.trousers", "word": "jogger", "also": ["اسلش", "slash", "اسلش"]},
            {"category": "bottom.trousers", "word": "شلوار"},
            {"category": "kids.romper", "word": "سرهمی"},
            {"category": "acc.shoes", "word": "کتونی", "color": "سفید"},
        ],
        gender="UNISEX",
        occasion="BEACH",
        owned=["TOP", "HAT"],
        colors=["مشکی", "black", "مشکی"],
    )
    st = clean(raw, IDS)
    assert st is not None
    assert st["gender"] is None and st["occasion"] is None
    assert [p["category"] for p in st["pieces"]] == ["bottom.trousers", "acc.shoes"]
    first = {"category": "bottom.trousers", "word": None, "also": ["اسلش"], "color": None}
    assert st["pieces"][0] == first
    assert st["pieces"][1]["color"] == "سفید"
    assert st["owned"] == ["TOP"]
    assert st["colors"] == ["مشکی"]
    assert clean("not json", IDS) is None


# 1405/09/24, live: «رنگ روشن» came back as «رنوشidar»; the color filter left no outfit.
def test_only_real_color_words_are_kept() -> None:
    raw = answer(
        pieces=[{"category": "one.dress", "word": "لباس مجلسی", "color": "رنوشidar"}],
        colors=["رنوشidar", "روشن", "سبز روشن", "سرمه‌ای", "خیلی شیک", "سیاه"],
        avoid_colors=["تیره", "قرمز"],
    )
    st = clean(raw, IDS | {"one.dress"})
    assert st is not None
    assert st["pieces"][0]["color"] is None
    assert st["colors"] == ["سبز روشن", "سرمه‌ای", "مشکی"]
    assert st["avoidColors"] == ["قرمز"]


def test_broken_answer_falls_back_to_the_next_free_route() -> None:
    first = "apinex:free/gemini-3.8-flash"
    adapter = Scripted({first: {"gender": 7, "pieces": "x"}, "*": answer()})
    d, repo, _ = deps(adapter)
    assert handle_stylist_parse(job(), d) == "SUCCEEDED"
    keys = [k for k, _ in adapter.requests]
    assert keys[0] == first and keys[1].endswith("free/qwen-3.8-max")
    assert len(repo.finished[-1].traces) == 2


def test_invalid_input_fails_without_a_call() -> None:
    adapter = Scripted({"*": answer()})
    d, _, _ = deps(adapter)
    bad = Job("j", "platform", "STYLIST_PARSE", {"text": ""}, 1, 1)
    assert handle_stylist_parse(bad, d) == "JOB_INPUT_INVALID"
    assert adapter.requests == []


def test_stylist_routing_holds_only_its_capability_free_models_first() -> None:
    cfg = load_router_config(routing_file=ROUTING)
    assert set(cfg.routing.capabilities) == {"stylist_parse"}
    routes = cfg.routing.capabilities["stylist_parse"]
    free = [r.model.startswith("free/") for r in routes]
    # Free routes first; a paid one only after them (owner, 1405/09/24: paid once free is used up).
    assert free[0] and free == sorted(free, reverse=True)
    assert_stylist_ready("development", cfg, {})
    # Approved by its EvalRuns (rule 12): one for the free routes in order, one per paid route
    # alone (`--only-model`), each a committed report naming this routing version.
    assert cfg.routing.status == "APPROVED"
    runs = REPO_ROOT / "apps/ai-worker/eval/runs"
    names = [f"stylist_parse-{cfg.routing.version}.json"] + [
        f"stylist_parse-{cfg.routing.version}-{r.model.replace('/', '_')}.json"
        for r in routes
        if not r.model.startswith("free/")
    ]
    prompt = (REPO_ROOT / "apps/ai-worker/config/prompts/stylist_parse/default.j2").read_text()
    for name in names:
        report = json.loads((runs / name).read_text(encoding="utf-8"))
        assert report["fake"] is False and report["gate"]["passed"] is True, name
        assert report["routingVersion"].split("+")[0] == cfg.routing.version
        assert all(v in prompt for v in report["promptVersions"])
    paid = [r.model for r in routes if not r.model.startswith("free/")]
    for model in paid:
        report = json.loads((runs / names[1 + paid.index(model)]).read_text(encoding="utf-8"))
        assert report["onlyModel"] == model and set(report["models"]) == {model}
    assert_stylist_ready("production", cfg, {"APINEX_API_KEY": "k"})
    with pytest.raises(ConfigError):
        assert_stylist_ready("production", cfg, {})
    with pytest.raises(ConfigError):
        assert_stylist_ready("development", load_router_config(), {})


def test_media_stylist_scope_claims_the_expert_first_and_media() -> None:
    from ai_worker.__main__ import job_types
    from ai_worker.queue import MEDIA_JOB_TYPES

    assert job_types("media_stylist") == ["STYLIST_PARSE", *MEDIA_JOB_TYPES]


def test_eval_scorer_reads_like_a_human_stylist() -> None:
    from ai_worker.eval_stylist import score

    case = {
        "text": OWNER,
        "gender": "MALE",
        "pieces": ["bottom.trousers", "top.sweatshirt"],
        "words": {"bottom.trousers": "جاگر"},
    }
    good = clean(answer(), IDS)
    assert score(case, good)["case_pass"] is True
    wrong = clean(answer(pieces=[{"category": "top.sweatshirt", "word": "هودی"}]), IDS)
    checks = score(case, wrong)
    assert checks["pieces_ok"] is False and checks["case_pass"] is False
    child = {"text": "لباس نوزادی", "for_child": True, "pieces": []}
    assert score(child, clean(answer(for_child=True), IDS))["case_pass"] is True
    assert score(child, good)["child_ok"] is False
    assert score(case, None)["json_ok"] is False


def test_eval_set_and_categories_are_valid() -> None:
    import json as _json

    import yaml

    base = REPO_ROOT / "apps/ai-worker/eval/stylist_parse"
    cats = {c["id"] for c in _json.loads((base / "categories.json").read_text(encoding="utf-8"))}
    seed = (REPO_ROOT / "packages/db/src/seed-data.ts").read_text(encoding="utf-8")
    assert all(f"cat('{c}'" in seed for c in cats)
    spec = yaml.safe_load((base / "cases.yaml").read_text(encoding="utf-8"))
    assert len(spec["cases"]) >= 40
    for case in spec["cases"]:
        assert set(case.get("pieces") or []) <= cats, case["text"]
        assert case.get("gender") in (None, "MALE", "FEMALE")
