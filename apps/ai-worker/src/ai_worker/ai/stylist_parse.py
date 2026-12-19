"""STYLIST_PARSE (ADR 0061): the stylist expert reads what a shopper wrote, in any wording, and
returns what they want as JSON, through the Model Router (`stylist_parse`, routing.stylist.yaml).

The job input is the scrubbed text and the category list (stylistParseInputSchema): the worker
reads no catalog table. The cleaned answer goes to `job.qc.stylist`; the API merges it with its
rules (numbers stay the rules'). Each attempt is traced (rule 11). The platform owns the job.
The API settles the buyer's reservation only when it delivers a recommendation."""

import hashlib
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ai_worker import metrics
from ai_worker.ai.job import AiDeps, Finish, _error_code, _fail
from ai_worker.ai.llm import llm_traces
from ai_worker.queue import Job
from ai_worker.router import GenerationRequest, GenerationResult, Route, job_key_hash

CAPABILITY = "stylist_parse"
SYSTEM = (
    "You are an expert fashion stylist for Iranian shoppers. You understand formal and spoken "
    "Persian, slang, Finglish and English, and you answer with JSON only."
)
OCCASIONS = [
    "CASUAL",
    "OFFICE",
    "PARTY",
    "FORMAL",
    "UNIVERSITY",
    "SPORT",
    "TRAVEL",
    "WEDDING_GUEST",
]
SLOTS = ["TOP", "BOTTOM", "DRESS", "OUTER", "SHOES", "BAG", "SCARF"]
_WORD = 30
_NULL_STR: dict[str, Any] = {"type": ["string", "null"]}
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "gender": {"enum": ["FEMALE", "MALE", None]},
        "for_child": {"type": "boolean"},
        "occasion": {"enum": [*OCCASIONS, None]},
        "pieces": {
            "type": "array",
            "maxItems": 3,
            "items": {
                "type": "object",
                "properties": {
                    "category": {"type": "string"},
                    "word": _NULL_STR,
                    "also": {"type": "array", "items": {"type": "string"}, "maxItems": 4},
                    "color": _NULL_STR,
                },
                "required": ["category"],
            },
        },
        "colors": {"type": "array", "items": {"type": "string"}},
        "avoid_colors": {"type": "array", "items": {"type": "string"}},
        "modest": {"type": "boolean"},
        "owned": {"type": "array", "items": {"enum": SLOTS}},
        "vibe": _NULL_STR,
    },
    "required": ["gender", "occasion", "pieces"],
}


class _Category(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=60)


class StylistParseInput(BaseModel):
    """Same shape as stylistParseInputSchema in @stylist/contracts."""

    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=500)
    categories: list[_Category] = Field(min_length=1, max_length=300)


# Color names shops do not use, to the ones they do (search matches color names).
_COLOR_SAME = {"سیاه": "مشکی", "سورمه‌ای": "سرمه‌ای", "سورمه ای": "سرمه‌ای", "سرمه ای": "سرمه‌ای"}
# [پیکربندی] What a color word must hold (1405/09/24: «رنگ روشن» came back as «رنوشidar» and the
# color filter left no outfit). «روشن» or «تیره» alone is no color; «سبز روشن» is.
_COLOR_STEMS = (
    "مشکی",
    "سیاه",
    "سفید",
    "طوسی",
    "خاکستری",
    "مدادی",
    "کرم",
    "بژ",
    "نخودی",
    "شیری",
    "استخوانی",
    "سرمه",
    "سورمه",
    "قرمز",
    "زرشکی",
    "آبی",
    "سبز",
    "زرد",
    "صورتی",
    "بنفش",
    "قهوه",
    "نارنجی",
    "یشمی",
    "طلایی",
    "نقره",
    "گلبهی",
    "یاسی",
    "لیمویی",
    "کالباسی",
    "فیروزه",
    "آجری",
    "خردلی",
    "مسی",
    "بادمجانی",
    "شکلاتی",
    "عسلی",
    "کاراملی",
    "زیتونی",
    "سدری",
    "لجنی",
    "فیلی",
    "نفتی",
    "گردویی",
    "دودی",
    "موشی",
    "هلویی",
    "بلوطی",
    "سرخابی",
    "ارغوانی",
    "کبود",
    "تریاکی",
    "شتری",
    "نباتی",
    "گلی",
    "جین",
    "لی",
)


def _color(value: Any) -> str | None:
    w = _word(value)
    # A whole word of the list («سرمه‌ای» → «سرمه», «سبز روشن» → «سبز»), not a piece of one
    # («خیلی» holds «لی»).
    if not w or not any(t in _COLOR_STEMS for t in w.replace("\u200c", " ").split()):
        return None
    return _COLOR_SAME.get(w, w)


def _word(value: Any) -> str | None:
    """A short Persian word, or None (Latin-only words, numbers and long phrases are dropped)."""
    if not isinstance(value, str):
        return None
    w = " ".join(value.split())
    if not w or len(w) > _WORD or not any("؀" <= ch <= "ۿ" for ch in w):
        return None
    # Half Persian, half Latin («رنوشidar») is a broken word, not a shopper's.
    if any("a" <= ch.lower() <= "z" for ch in w):
        return None
    return w


def _colors(value: Any) -> list[str]:
    out: list[str] = []
    for v in value if isinstance(value, list) else []:
        c = _color(v)
        if c and c not in out:
            out.append(c)
    return out[:5]


def _words(value: Any, limit: int) -> list[str]:
    out: list[str] = []
    for v in value if isinstance(value, list) else []:
        w = _word(v)
        if w and w not in out:
            out.append(w)
    return out[:limit]


def clean(answer: Any, categories: set[str]) -> dict[str, Any] | None:
    """The model's answer in the shape of stylistExpertAnswerSchema (camelCase), or None when it
    is not usable at all. Unknown categories, Latin words and duplicates are dropped."""
    if not isinstance(answer, dict):
        return None
    gender = answer.get("gender")
    occasion = answer.get("occasion")
    pieces: list[dict[str, Any]] = []
    for p in answer.get("pieces") if isinstance(answer.get("pieces"), list) else []:
        if not isinstance(p, dict) or p.get("category") not in categories:
            continue
        if any(x["category"] == p["category"] for x in pieces):
            continue
        pieces.append(
            {
                "category": p["category"],
                "word": _word(p.get("word")),
                "also": _words(p.get("also"), 4),
                "color": _color(p.get("color")),
            }
        )
    owned = answer.get("owned")
    vibe = answer.get("vibe")
    vibe_text = " ".join(vibe.split()) if isinstance(vibe, str) else ""
    return {
        "gender": gender if gender in ("FEMALE", "MALE") else None,
        "forChild": answer.get("for_child") is True,
        "occasion": occasion if occasion in OCCASIONS else None,
        "pieces": pieces[:3],
        "colors": _colors(answer.get("colors")),
        "avoidColors": _colors(answer.get("avoid_colors")),
        "modest": answer.get("modest") is True,
        "owned": [s for s in SLOTS if isinstance(owned, list) and s in owned],
        "vibe": vibe_text if 0 < len(vibe_text) <= 40 and _word(vibe_text[:30]) else None,
    }


def _answer_ok(result: GenerationResult, _route: Route) -> Any:
    answer = result.json

    class _Check:
        # A broken shape is retried on the next route (MALFORMED_OUTPUT-like hard fail).
        hard_fail = not (
            isinstance(answer, dict)
            and isinstance(answer.get("pieces", []), list)
            and answer.get("gender", None) in ("FEMALE", "MALE", None)
        )

    return _Check()


def handle_stylist_parse(job: Job, deps: AiDeps) -> str:
    try:
        spec = StylistParseInput.model_validate(job.input)
    except ValidationError:
        return _fail(job, deps, "JOB_INPUT_INVALID", {})
    categories = [{"id": c.id, "name": c.name} for c in spec.categories]
    known = {c.id for c in spec.categories}
    versions: dict[str, str] = {}

    def request_for(route: Route) -> GenerationRequest:
        text, version = deps.prompts.render(
            CAPABILITY,
            route.model,
            {"text": spec.text, "categories": categories, "occasions": OCCASIONS},
        )
        versions[route.key] = version
        return GenerationRequest(
            prompt=text,
            system=SYSTEM,
            output="json",
            json_schema=SCHEMA,
            user_ref=job_key_hash(job.id),
        )

    outcome = deps.router_for().run(
        CAPABILITY, request_for, personal_images=False, job_key=job.id, evaluate=_answer_ok
    )
    for attempt in outcome.attempts:
        metrics.adapter_call(attempt, deps.fake)
    traces, answer_key = llm_traces(
        job,
        outcome,
        prompt_versions=versions,
        storage=deps.storage,
        fake=deps.fake,
        first_attempt=deps.repo.trace_count(job),
        json_expected=True,
    )
    final = outcome.final
    raw = final.result.json if outcome.succeeded and final and final.result else None
    cleaned = clean(raw, known) if outcome.succeeded else None
    ok = cleaned is not None
    status: Literal["SUCCEEDED", "FAILED"] = "SUCCEEDED" if ok else "FAILED"
    code = None if ok else (_error_code(outcome) if not outcome.succeeded else "MALFORMED_OUTPUT")
    qc: dict[str, Any] = {
        "routerConfigVersion": outcome.config_version,
        "promptVersion": versions.get(final.route.key) if final else None,
        "qcConfigVersion": deps.qc.version,
        "checks": [{"check": "json_schema", "verdict": "PASS" if ok else "FAIL"}],
        "stylist": cleaned,
        "attempts": [
            {
                "route": a.route.key,
                "error": a.error.value if a.error else None,
                "fallbackReason": a.fallback_reason,
            }
            for a in outcome.attempts
        ],
        "skipped": [{"route": r.key, "reason": why} for r, why in outcome.skipped],
        "outputs": [],
    }
    finish = Finish(
        status,
        code,
        qc,
        [answer_key] if answer_key else [],
        provider=final.route.provider if final else None,
        provider_model=final.route.model if final else None,
        traces=traces,
        trace_common={
            "routerConfigVersion": outcome.config_version,
            "qcConfigVersion": deps.qc.version,
            "workerVersion": deps.worker_version,
            # The text itself is never in a trace or a log (it may hold anything the shopper typed).
            "inputHashes": [hashlib.sha256(spec.text.encode()).hexdigest()],
            "structuredInput": {"capability": CAPABILITY, "categories": len(categories)},
            "queueMs": job.queue_ms,
            "experimentKey": outcome.experiment_key,
        },
    )
    if not deps.repo.finish(job, finish):
        deps.storage.delete([answer_key] if answer_key else [])
        return "lock-lost"
    return status if code is None else code
