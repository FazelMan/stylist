"""OpenAIChatAdapter: POST {base}/chat/completions on OpenRouter and APInex (docs/03 §1.3). Text,
vision, JSON output, and image output through `modalities` for models that only offer chat."""

import json
import re
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict

from ai_worker.router.adapters.base import HttpAdapter, data_url, decode_b64, parse
from ai_worker.router.types import (
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)


class _ImageUrl(BaseModel):
    model_config = ConfigDict(extra="allow")
    url: str


class _ImagePart(BaseModel):
    model_config = ConfigDict(extra="allow")
    image_url: _ImageUrl


class _Message(BaseModel):
    model_config = ConfigDict(extra="allow")
    content: str | None = None
    refusal: str | None = None
    images: list[_ImagePart] | None = None


class _Choice(BaseModel):
    model_config = ConfigDict(extra="allow")
    message: _Message
    finish_reason: str | None = None


class _Usage(BaseModel):
    model_config = ConfigDict(extra="allow")
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    cost: Decimal | None = None


class _ChatResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    choices: list[_Choice]
    model: str | None = None
    usage: _Usage | None = None


def usage_cost(usage: _Usage | None) -> tuple[Decimal | None, str | None]:
    """OpenRouter reports USD in usage.cost; otherwise the token count is the real unit."""
    if usage is None:
        return None, None
    if usage.cost is not None:
        return usage.cost, "usd"
    if usage.prompt_tokens is not None or usage.completion_tokens is not None:
        return Decimal((usage.prompt_tokens or 0) + (usage.completion_tokens or 0)), "tokens"
    return None, None


FENCE = re.compile(r"\A\s*`{3}(?:json)?\s*(.*?)\s*`{3}\s*\Z", re.DOTALL | re.IGNORECASE)


def unfence(text: str) -> str:
    """Free chat routes sometimes wrap the requested JSON object in one markdown code block even
    with response_format json_object. Only that exact single wrapper is removed."""
    match = FENCE.match(text)
    return match.group(1) if match else text


class OpenAIChatAdapter(HttpAdapter):
    name = "openai_chat"

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        content: list[dict[str, Any]] = [{"type": "text", "text": req.prompt}]
        content += [
            {"type": "image_url", "image_url": {"url": data_url(img.data, img.mime)}}
            for img in req.images
        ]
        messages: list[dict[str, Any]] = []
        system = req.system
        if req.output == "json" and route.response_format == "json_object" and req.json_schema:
            schema = json.dumps(req.json_schema, ensure_ascii=False, separators=(",", ":"))
            rule = f"The answer is one JSON object valid for this JSON Schema: {schema}"
            system = f"{system}\n{rule}" if system else rule
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": content})
        body: dict[str, Any] = {"model": route.model, "messages": messages}
        if req.output == "image":
            body["modalities"] = ["image", "text"]
            body["n"] = route.candidates
        if req.output == "json":
            if req.json_schema is None:
                raise AdapterError(ErrorKind.PROVIDER_ERROR, "json output needs a schema")
            if route.response_format == "json_object":
                body["response_format"] = {"type": "json_object"}
            else:
                body["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {"name": "output", "strict": True, "schema": req.json_schema},
                }
        if req.user_ref:
            body["user"] = req.user_ref
        if req.seed is not None:
            body["seed"] = req.seed

        data, elapsed = self._post("/chat/completions", body, route, self._headers())
        parsed = parse(_ChatResponse, data)
        if not parsed.choices:
            raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "no choices")
        cost, unit = usage_cost(parsed.usage)
        base = {
            "provider_ms": elapsed,
            "cost": cost,
            "cost_unit": unit,
            "provider_model": parsed.model or route.model,
        }
        for choice in parsed.choices:
            if choice.finish_reason == "content_filter" or choice.message.refusal:
                raise AdapterError(ErrorKind.CONTENT_REFUSED, choice.finish_reason or "refusal")

        if req.output == "image":
            images = tuple(
                decode_b64(part.image_url.url)
                for choice in parsed.choices
                for part in choice.message.images or []
            )
            if not images:
                raise AdapterError(ErrorKind.CONTENT_REFUSED, "no image returned")
            return GenerationResult(images=images, **base)

        text = parsed.choices[0].message.content
        if text is None or not text.strip():
            raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "empty content")
        if req.output == "json":
            try:
                value = json.loads(unfence(text))
            except ValueError as err:
                raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "content is not JSON") from err
            return GenerationResult(json=value, text=text, **base)
        return GenerationResult(text=text, **base)
