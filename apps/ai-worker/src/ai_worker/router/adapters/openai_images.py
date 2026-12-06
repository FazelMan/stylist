"""OpenAIImagesAdapter: the OpenAI-compatible images API (APInex, docs/03 §1.3).

POST {base}/images/edits when the request carries reference images, otherwise
POST {base}/images/generations (JSON). Edits are multipart: one `image` file part per reference,
in role order (APInex accepts several references only this way; a JSON list under `image` or
`images` is rejected with 400, phase 0 2026-12-06), plus an optional `mask` file. Base64 images out.
Accepting several parts is not using them: in the phase 0 test grok-imagine-2 ignored the second
reference (PROGRESS.md, Q153).
The response has no usage field: the cost is reported as the number of images returned
(unit "images", like "tokens" in OpenAIChatAdapter); the price per image comes from the provider's
balance, read by the benchmark."""

from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from ai_worker.router.adapters.base import HttpAdapter, decode_b64, parse
from ai_worker.router.types import (
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)


class _Image(BaseModel):
    model_config = ConfigDict(extra="allow")
    b64_json: str


class _ImagesResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    data: list[_Image]
    model: str | None = None


class OpenAIImagesAdapter(HttpAdapter):
    name = "openai_images"

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        if req.output != "image":
            raise AdapterError(ErrorKind.PROVIDER_ERROR, "images endpoint returns images only")
        body: dict[str, object] = {
            "model": route.model,
            "prompt": req.prompt,
            "n": route.candidates,
            "aspect_ratio": req.aspect_ratio,
            "response_format": "b64_json",
        }
        if req.user_ref:
            body["user"] = req.user_ref
        if req.seed is not None:
            body["seed"] = req.seed
        if req.images:
            files = [
                ("image", (f"ref{i}{_ext(img.mime)}", img.data, img.mime))
                for i, img in enumerate(req.images, start=1)
            ]
            if route.use_markup_mask and req.mask is not None:
                files.append(("mask", ("mask.png", req.mask, "image/png")))
            data, elapsed = self._post("/images/edits", body, route, self._headers(), files)
        else:
            data, elapsed = self._post("/images/generations", body, route, self._headers())
        parsed = parse(_ImagesResponse, data)
        if not parsed.data:
            # No image at all: the model declined (docs/03 §1.3, CONTENT_REFUSED).
            raise AdapterError(ErrorKind.CONTENT_REFUSED, "no image returned")
        images = tuple(decode_b64(item.b64_json) for item in parsed.data)
        return GenerationResult(
            images=images,
            provider_ms=elapsed,
            cost=Decimal(len(images)),
            cost_unit="images",
            provider_model=parsed.model or route.model,
        )


def _ext(mime: str) -> str:
    return {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(mime, "")
