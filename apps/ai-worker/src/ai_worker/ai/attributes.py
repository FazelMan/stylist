"""Attribute vocabulary of the enrichment job (M1.8, docs/03 §6): the JSON Schema the model must
answer with, and the cleaning of its answer.

The vocabulary mirrors ATTRIBUTE_ENUMS and OCCASIONS in packages/contracts/src/catalog.ts
(tests/unit/test_enrich.py checks they agree). The API validates every value again with
attributeValueSchemas before it stores anything, so a drift here can only drop a value.

AI never fills a measurement: the schema has no numeric field other than `confidence`, the
material percentage is always null, and a suggested title or description that states a size
(a number with cm, سانت, inch, …) is dropped. So is any text (title, description, tag, fabric
name) with letters of another script: the suggestions are Persian (Q173)."""

import re
from dataclasses import dataclass, field
from typing import Any

ENUMS: dict[str, tuple[str, ...]] = {
    "fit": ("SLIM", "REGULAR", "RELAXED", "OVERSIZED"),
    "length_class": ("CROPPED", "REGULAR", "LONGLINE", "MIDI", "MAXI"),
    "leg_shape": ("SKINNY", "SLIM", "STRAIGHT", "WIDE", "FLARED", "BAGGY"),
    "neckline": (
        "ROUND",
        "V",
        "SQUARE",
        "BOAT",
        "TURTLE",
        "COLLAR",
        "HOODED",
        "OFF_SHOULDER",
        "OTHER",
    ),
    "sleeve_type": ("SLEEVELESS", "SHORT", "THREE_QUARTER", "LONG", "CAP", "PUFF", "OTHER"),
    "pattern": ("SOLID", "STRIPED", "CHECKED", "FLORAL", "PRINT", "LOGO"),
    "closure": ("NONE", "BUTTON", "ZIPPER", "TIE", "HOOK", "ELASTIC", "OTHER"),
    "pockets": ("NONE", "SIDE", "FRONT", "BACK", "SIDE_AND_BACK", "PATCH", "OTHER"),
    "stretch": ("NONE", "LOW", "MEDIUM", "HIGH"),
    "sheerness": ("OPAQUE", "SEMI_SHEER", "SHEER"),
    "season": ("SPRING_SUMMER", "FALL_WINTER", "ALL_SEASON"),
}
OCCASIONS: tuple[str, ...] = ("CASUAL", "FORMAL", "OFFICE", "PARTY", "SPORT", "HOME", "CEREMONY")
LIST_KEYS = ("occasion", "style_tags", "material")
ATTRIBUTE_KEYS: tuple[str, ...] = (*ENUMS, *LIST_KEYS)

MAX_TITLE = 120
MAX_DESCRIPTION = 1500
MAX_TAGS = 10
MAX_TAG = 30
MAX_MATERIALS = 6
MAX_MATERIAL = 40

# A size in free text: a number (Latin, Persian or Arabic-Indic digits, with an optional decimal
# part) followed by a length unit.
_DIGITS = "0-9\u06f0-\u06f9\u0660-\u0669"
_SIZE = re.compile(
    rf"[{_DIGITS}]+(?:[.,/\u066b][{_DIGITS}]+)?\s*"
    r"(?:cm\b|centimet|mm\b|inch|\u0633\u0627\u0646\u062a|\u0627\u06cc\u0646\u0686|\u0645\u06cc\u0644\u06cc)",
    re.IGNORECASE,
)


def _nullable(schema: dict[str, Any]) -> dict[str, Any]:
    if "enum" in schema:
        return {**schema, "type": [schema["type"], "null"], "enum": [*schema["enum"], None]}
    return {**schema, "type": [schema["type"], "null"]}


def _slot(value: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "value": _nullable(value),
            "confidence": {"type": "number", "minimum": 0, "maximum": 1},
        },
        "required": ["value", "confidence"],
        "additionalProperties": False,
    }


def json_schema(category_ids: list[str]) -> dict[str, Any]:
    """Strict JSON Schema of the answer (OpenAI structured outputs: every property required,
    no additional properties, null for unknown)."""
    attrs: dict[str, Any] = {
        key: _slot({"type": "string", "enum": list(values)}) for key, values in ENUMS.items()
    }
    attrs["occasion"] = _slot(
        {"type": "array", "items": {"type": "string", "enum": list(OCCASIONS)}}
    )
    attrs["style_tags"] = _slot(
        {"type": "array", "items": {"type": "string", "maxLength": MAX_TAG}}
    )
    attrs["material"] = _slot(
        {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"name": {"type": "string", "maxLength": MAX_MATERIAL}},
                "required": ["name"],
                "additionalProperties": False,
            },
        }
    )
    return {
        "type": "object",
        "properties": {
            "category": _slot({"type": "string", "enum": category_ids}),
            "attributes": {
                "type": "object",
                "properties": attrs,
                "required": list(attrs),
                "additionalProperties": False,
            },
            "title": {"type": ["string", "null"], "maxLength": MAX_TITLE},
            "description": {"type": ["string", "null"], "maxLength": MAX_DESCRIPTION},
        },
        "required": ["category", "attributes", "title", "description"],
        "additionalProperties": False,
    }


# Letters of another script (Latin, CJK, Hangul, Cyrillic, Greek, …) in a Persian text: free
# models sometimes leak foreign words into Persian sentences (M1.8 findings). Persian/Arabic
# letters, digits, spaces, ZWNJ and punctuation are allowed.
_FOREIGN = re.compile(
    r"[A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af"
    r"\u0e00-\u0e7f\u0900-\u097f\u0c80-\u0cff\uff00-\uffef]"
)


def states_size(text: str) -> bool:
    return _SIZE.search(text) is not None


def foreign_script(text: str) -> bool:
    return _FOREIGN.search(text) is not None


def _confidence(raw: Any) -> float | None:
    if isinstance(raw, bool) or not isinstance(raw, int | float):
        return None
    return round(min(1.0, max(0.0, float(raw))), 3)


def _text(raw: Any, limit: int) -> str | None:
    if not isinstance(raw, str):
        return None
    text = " ".join(raw.split())
    if not text or len(text) > limit or states_size(text) or foreign_script(text):
        return None
    return text


def _value(key: str, raw: Any) -> Any:
    """The value in the vocabulary, or None."""
    if key in ENUMS:
        return raw if isinstance(raw, str) and raw in ENUMS[key] else None
    if not isinstance(raw, list):
        return None
    if key == "occasion":
        picked = [v for v in dict.fromkeys(raw) if isinstance(v, str) and v in OCCASIONS]
        return picked or None
    if key == "style_tags":
        tags = [t for t in (_text(v, MAX_TAG) for v in raw) if t]
        return list(dict.fromkeys(tags))[:MAX_TAGS] or None
    # material: names only; the percentage is never guessed (no numeric value from AI).
    names = [
        n for n in (_text(m.get("name"), MAX_MATERIAL) for m in raw if isinstance(m, dict)) if n
    ]
    return [{"name": n, "pct": None} for n in dict.fromkeys(names)][:MAX_MATERIALS] or None


@dataclass
class Cleaned:
    """The cleaned answer (shape of enrichResultSchema) and the names of what was dropped."""

    result: dict[str, Any]
    dropped: list[str] = field(default_factory=list)


def clean(answer: Any, category_ids: list[str]) -> Cleaned:
    """Keeps only known keys with values in the vocabulary. Anything else (an unknown key, a
    number, a size in a text) is dropped and listed in `dropped`."""
    res: dict[str, Any] = {"category": None, "attributes": {}, "title": None, "description": None}
    out = Cleaned(res)
    if not isinstance(answer, dict):
        out.dropped.append("answer")
        return out
    cat = answer.get("category")
    if isinstance(cat, dict):
        value, conf = cat.get("value"), _confidence(cat.get("confidence"))
        if isinstance(value, str) and value in category_ids and conf is not None:
            res["category"] = {"value": value, "confidence": conf}
    attrs = answer.get("attributes")
    if isinstance(attrs, dict):
        for key, slot in attrs.items():
            if key not in ATTRIBUTE_KEYS:
                out.dropped.append(str(key)[:40])
                continue
            if not isinstance(slot, dict) or slot.get("value") is None:
                continue
            value, conf = _value(key, slot.get("value")), _confidence(slot.get("confidence"))
            if value is None or conf is None:
                out.dropped.append(key)
                continue
            res["attributes"][key] = {"value": value, "confidence": conf}
    for key, limit in (("title", MAX_TITLE), ("description", MAX_DESCRIPTION)):
        raw = answer.get(key)
        text = _text(raw, limit)
        if raw is not None and text is None:
            out.dropped.append(key)
        res[key] = text
    for key in answer:
        if key not in ("category", "attributes", "title", "description"):
            out.dropped.append(str(key)[:40])
    return out
