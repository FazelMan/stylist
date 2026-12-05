"""AnthropicMessagesAdapter: POST {base}/messages on APInex (docs/03 §1.3). Claude with prompt
caching: the constant prompt prefix is sent as a cached system block."""

import base64
import json
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict

from ai_worker.router.adapters.base import HttpAdapter, parse
from ai_worker.router.types import (
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)

ANTHROPIC_VERSION = "2023-06-01"
MAX_TOKENS = 4096


class _Block(BaseModel):
    model_config = ConfigDict(extra="allow")
    type: str
    text: str | None = None


class _Usage(BaseModel):
    model_config = ConfigDict(extra="allow")
    input_tokens: int | None = None
    output_tokens: int | None = None
    cache_read_input_tokens: int | None = None
    cache_creation_input_tokens: int | None = None


class _MessagesResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    content: list[_Block]
    stop_reason: str | None = None
    model: str | None = None
    usage: _Usage | None = None


def _tokens(usage: _Usage | None) -> Decimal | None:
    if usage is None:
        return None
    parts = (
        usage.input_tokens,
        usage.output_tokens,
        usage.cache_read_input_tokens,
        usage.cache_creation_input_tokens,
    )
    if all(p is None for p in parts):
        return None
    return Decimal(sum(p or 0 for p in parts))


class AnthropicMessagesAdapter(HttpAdapter):
    name = "anthropic_messages"

    def _headers(self) -> dict[str, str]:
        headers = {
            "x-api-key": self._api_key,
            "anthropic-version": ANTHROPIC_VERSION,
            "Content-Type": "application/json",
        }
        headers.update({k: v for k, v in self.provider.extra_headers.items() if v})
        return headers

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        if req.output == "image":
            raise AdapterError(ErrorKind.PROVIDER_ERROR, "messages endpoint returns text only")
        system: list[dict[str, Any]] = []
        if req.cacheable_prefix:
            system.append(
                {
                    "type": "text",
                    "text": req.cacheable_prefix,
                    "cache_control": {"type": "ephemeral"},
                }
            )
        if req.system:
            system.append({"type": "text", "text": req.system})
        if req.output == "json":
            if req.json_schema is None:
                raise AdapterError(ErrorKind.PROVIDER_ERROR, "json output needs a schema")
            system.append(
                {
                    "type": "text",
                    "text": "Answer with one JSON object only, matching this JSON Schema: "
                    + json.dumps(req.json_schema, sort_keys=True),
                }
            )
        content: list[dict[str, Any]] = [
            {
                "type": "image",
                "source": {
                    "type": "base64",
                    "media_type": img.mime,
                    "data": base64.b64encode(img.data).decode(),
                },
            }
            for img in req.images
        ]
        content.append({"type": "text", "text": req.prompt})
        body: dict[str, Any] = {
            "model": route.model,
            "max_tokens": MAX_TOKENS,
            "messages": [{"role": "user", "content": content}],
        }
        if system:
            body["system"] = system
        if req.user_ref:
            body["metadata"] = {"user_id": req.user_ref}

        data, elapsed = self._post("/messages", body, route, self._headers())
        parsed = parse(_MessagesResponse, data)
        if parsed.stop_reason == "refusal":
            raise AdapterError(ErrorKind.CONTENT_REFUSED, "refusal")
        text = "".join(b.text or "" for b in parsed.content if b.type == "text")
        if not text.strip():
            raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "empty content")
        tokens = _tokens(parsed.usage)
        base = {
            "provider_ms": elapsed,
            "cost": tokens,
            "cost_unit": "tokens" if tokens is not None else None,
            "provider_model": parsed.model or route.model,
        }
        if req.output == "json":
            try:
                value = json.loads(text)
            except ValueError as err:
                raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "content is not JSON") from err
            return GenerationResult(json=value, text=text, **base)
        return GenerationResult(text=text, **base)
