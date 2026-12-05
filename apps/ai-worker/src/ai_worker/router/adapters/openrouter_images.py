"""OpenRouterImagesAdapter: POST {base}/images (docs/03 §1.3). Model + prompt + reference images
in, base64 images out. Generation and editing of images."""

from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from ai_worker.router.adapters.base import HttpAdapter, data_url, decode_b64, parse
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


class _Usage(BaseModel):
    model_config = ConfigDict(extra="allow")
    cost: Decimal | None = None


class _ImagesResponse(BaseModel):
    model_config = ConfigDict(extra="allow")
    data: list[_Image]
    model: str | None = None
    usage: _Usage | None = None


class OpenRouterImagesAdapter(HttpAdapter):
    name = "openrouter_images"

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        if req.output != "image":
            raise AdapterError(ErrorKind.PROVIDER_ERROR, "images endpoint returns images only")
        body: dict[str, object] = {
            "model": route.model,
            "prompt": req.prompt,
            "images": [data_url(img.data, img.mime) for img in req.images],
            "n": route.candidates,
            "aspect_ratio": req.aspect_ratio,
            "response_format": "b64_json",
        }
        if route.use_markup_mask and req.mask is not None:
            body["mask"] = data_url(req.mask, "image/png")
        if req.user_ref:
            body["user"] = req.user_ref
        if req.seed is not None:
            body["seed"] = req.seed
        data, elapsed = self._post("/images", body, route, self._headers())
        parsed = parse(_ImagesResponse, data)
        if not parsed.data:
            # No image at all: the model declined (docs/03 §1.3, CONTENT_REFUSED).
            raise AdapterError(ErrorKind.CONTENT_REFUSED, "no image returned")
        images = tuple(decode_b64(item.b64_json) for item in parsed.data)
        cost = parsed.usage.cost if parsed.usage else None
        return GenerationResult(
            images=images,
            provider_ms=elapsed,
            cost=cost,
            cost_unit="usd" if cost is not None else None,
            provider_model=parsed.model or route.model,
        )
