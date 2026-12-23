"""FakeAdapter (docs/03 §1.3): no network. Used whenever FAKE_PROVIDER=1 (tests, development).

Behaviour per route comes from a script (Decision Q93): a mapping "provider:model" (or "*") to
one of ok, timeout, 5xx, rate_limited, free_quota (the provider's daily free requests used up),
refused, malformed, slow:<ms>. Default: ok. A key
"prompt:<text>" applies to any request whose prompt contains <text> and wins over the route keys:
the offline gate tests use it to stand for a deliberately bad prompt (M1.13, Q159). The output
image is deterministic: the garment reference centred on a 1024x1536 canvas (per seed)."""

import io
import json
import os
import struct
import time
from decimal import Decimal
from pathlib import Path
from typing import Any

import numpy as np
import yaml
from PIL import Image

from ai_worker.router.types import (
    FREE_QUOTA_EXHAUSTED,
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)

CANVAS = (1024, 1536)
_BACKGROUND = (200, 200, 200)
# Free text of a fake JSON answer: Persian, as the enrichment suggestions are (M1.8, Q173).
FAKE_TEXT = "نمونه آزمایشی"
BEHAVIOURS = (
    "ok",
    "timeout",
    "5xx",
    "rate_limited",
    "free_quota",
    "refused",
    "malformed",
    "provenance",
)
# What "provenance" puts in its JPEG, like a provider that signs its outputs (rule 8 tests).
FAKE_XMP = b"http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>fake-provider</x:xmpmeta>"
FAKE_JUMBF = b"JP\x00\x01\x00\x00\x00\x01\x00\x00\x00\x18jumbfake-c2pa-manifest!"


def _garment_crop(image: Image.Image) -> Image.Image:
    """The garment without its photo background (pixels unlike the median border colour)."""
    arr = np.asarray(image, dtype=np.int16)
    border = np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]])
    mask = np.abs(arr - np.median(border, axis=0)).sum(axis=-1) > 40
    if not mask.any():
        return image
    ys, xs = np.nonzero(mask)
    return image.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))


def _without_board(panel: Image.Image) -> Image.Image:
    """The product photo of a panel, without the white board above and below it (tryon_board
    centres a smaller swatch); else that white would count as part of the garment."""
    rows = np.nonzero((np.asarray(panel).min(axis=-1) < 248).any(axis=1))[0]
    if rows.size == 0:
        return panel
    return panel.crop((0, int(rows[0]), panel.width, int(rows[-1]) + 1))


def fake_image(req: GenerationRequest) -> bytes:
    """A stand-in for a dressed photo: the garment (else the first reference) cut from its
    background and stretched over the torso area of a grey 2:3 canvas, as PNG."""
    # A seed (tools/benchmark) shifts the background a little, so repeats differ like real ones.
    shift = 0 if req.seed is None else 1 + req.seed % 23
    canvas = Image.new("RGB", CANVAS, tuple(c - shift for c in _BACKGROUND))
    ref = next(
        (r for r in req.images if r.role == "GARMENT"), req.images[0] if req.images else None
    )
    if ref is not None:
        with Image.open(io.BytesIO(ref.data)) as src:
            whole = src.convert("RGB")
        # A collage (compose_refs): the garment panel, as a real model would read it.
        box = next((p for p in ref.panels if p[0] == "GARMENT"), None)
        if box is not None:
            whole = _without_board(whole.crop((box[1], 0, box[2], whole.height)))
        garment = _garment_crop(whole)
        w, h = CANVAS
        box = (int(w * 0.2), int(h * 0.22), int(w * 0.8), int(h * 0.8))
        canvas.paste(garment.resize((box[2] - box[0], box[3] - box[1])), box[:2])
    buf = io.BytesIO()
    canvas.save(buf, "PNG")
    return buf.getvalue()


def fake_signed_image(req: GenerationRequest) -> bytes:
    """fake_image as a JPEG carrying an XMP (APP1) and a C2PA/JUMBF (APP11) segment."""
    with Image.open(io.BytesIO(fake_image(req))) as img:
        buf = io.BytesIO()
        img.convert("RGB").save(buf, "JPEG", quality=90)
    jpeg = buf.getvalue()
    segs = b"".join(
        b"\xff" + bytes([m]) + struct.pack(">H", len(p) + 2) + p
        for m, p in ((0xE1, FAKE_XMP), (0xEB, FAKE_JUMBF))
    )
    return jpeg[:2] + segs + jpeg[2:]


def schema_instance(schema: dict[str, Any]) -> Any:
    """A deterministic value valid for `schema` (the subset adapters send: object, array,
    string, number, enum, nullable types): first enum value, FAKE_TEXT for free strings, 0.9 for
    numbers, one item per array. Lets offline flows (E2E) see a well-formed JSON answer."""
    if "enum" in schema:
        return next((v for v in schema["enum"] if v is not None), None)
    kind = schema.get("type")
    if isinstance(kind, list):
        kind = next((k for k in kind if k != "null"), "null")
    if kind == "object":
        props: dict[str, Any] = schema.get("properties", {})
        return {k: schema_instance(v) for k, v in props.items()}
    if kind == "array":
        return [schema_instance(schema.get("items", {}))]
    if kind == "string":
        return FAKE_TEXT
    if kind in ("number", "integer"):
        return 0.9 if kind == "number" else 1
    if kind == "boolean":
        return True
    return None


class FakeAdapter:
    name = "fake"

    def __init__(
        self,
        script: dict[str, str] | None = None,
        call_log: Path | None = None,
        provider_name: str = "fake",
    ) -> None:
        self._script = dict(script or {})
        for behaviour in self._script.values():
            if behaviour not in BEHAVIOURS and not behaviour.startswith("slow:"):
                raise ValueError(f"unknown fake behaviour {behaviour}")
        self._call_log = call_log
        self.provider_name = provider_name
        self.calls: list[str] = []

    @classmethod
    def from_env(cls, provider_name: str) -> "FakeAdapter":
        script_path = os.environ.get("FAKE_PROVIDER_SCRIPT")
        script = {}
        if script_path:
            script = yaml.safe_load(Path(script_path).read_text(encoding="utf-8")) or {}
        log_path = os.environ.get("FAKE_PROVIDER_CALL_LOG")
        return cls(script, Path(log_path) if log_path else None, provider_name)

    def behaviour(self, route: Route, req: GenerationRequest | None = None) -> str:
        if req is not None:
            for key, behaviour in self._script.items():
                if key.startswith("prompt:") and key[len("prompt:") :] in req.prompt:
                    return behaviour
        return self._script.get(route.key, self._script.get("*", "ok"))

    def _record(self, route: Route, behaviour: str) -> None:
        self.calls.append(route.key)
        if self._call_log is not None:
            line = json.dumps(
                {"provider": route.provider, "model": route.model, "behaviour": behaviour}
            )
            # O_APPEND writes of one short line are atomic across worker processes.
            with self._call_log.open("a", encoding="utf-8") as fh:
                fh.write(line + "\n")

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        behaviour = self.behaviour(route, req)
        self._record(route, behaviour)
        if behaviour.startswith("slow:"):
            time.sleep(int(behaviour.split(":", 1)[1]) / 1000)
        elif behaviour == "timeout":
            raise AdapterError(ErrorKind.TIMEOUT, "fake timeout")
        elif behaviour == "5xx":
            raise AdapterError(ErrorKind.PROVIDER_5XX, "fake 503")
        elif behaviour == "rate_limited":
            raise AdapterError(ErrorKind.RATE_LIMITED, "fake 429", retry_after=60)
        elif behaviour == "free_quota":
            raise AdapterError(ErrorKind.RATE_LIMITED, FREE_QUOTA_EXHAUSTED)
        elif behaviour == "refused":
            raise AdapterError(ErrorKind.CONTENT_REFUSED, "fake refusal")
        elif behaviour == "malformed":
            raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "fake malformed")
        base = {
            "provider_ms": 1,
            "cost": Decimal("0"),
            "cost_unit": "fake",
            "provider_model": route.model,
        }
        if req.output == "image":
            make = fake_signed_image if behaviour == "provenance" else fake_image
            return GenerationResult(
                images=tuple(make(req) for _ in range(route.candidates)), **base
            )
        if req.output == "json":
            value = schema_instance(req.json_schema) if req.json_schema else {"fake": True}
            return GenerationResult(json=value, text=json.dumps(value), **base)
        return GenerationResult(text="fake", **base)
