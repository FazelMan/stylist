"""OpenAIImagesAdapter: the OpenAI-compatible images API (APInex, docs/03 §1.3).

POST {base}/images/edits when the request carries reference images, otherwise
POST {base}/images/generations (JSON). Edits are multipart: one `image` file part per reference,
in role order (APInex accepts several references only this way; a JSON list under `image` or
`images` is rejected with 400, phase 0 2026-12-06), plus an optional `mask` file. Base64 images out.
Accepting several parts is not using them: in the phase 0 test grok-imagine-2 ignored the second
reference (PROGRESS.md, Q153).
APInex refuses n > 1 ("n must be 1", P0.3 2026-12-07): `route.candidates` images are asked one
request at a time (seed + i when a seed is set). A later request that fails after an image already
came back ends the loop with the images so far; QC then sees fewer candidates.
The response has no usage field: the cost is reported as the number of images returned
(unit "images", like "tokens" in OpenAIChatAdapter); the price per image comes from the provider's
balance, read by the benchmark.
APInex does not always answer with the model asked for: in the Holiday golden run (2026-12-13) 30
of 50 grok-imagine-2 answers were square PNGs signed in C2PA by OpenAI (gpt-image), and most of them
ignored the reference. The vendor named in the answer's C2PA data is added to `provider_model`
(trace, rule 11), e.g. "grok-imagine-2 [c2pa:openai]"; QC still decides whether the image is
used."""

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
        images: list[bytes] = []
        elapsed = 0
        provider_model: str | None = None
        for i in range(route.candidates):
            try:
                batch, ms, model = self._one(req, route, i)
            except AdapterError:
                if images:
                    break
                raise
            images.extend(batch)
            elapsed += ms
            provider_model = provider_model or model
        return GenerationResult(
            images=tuple(images),
            provider_ms=elapsed,
            cost=Decimal(len(images)),
            cost_unit="images",
            provider_model=_with_signer(provider_model or route.model, images),
        )

    def _one(
        self, req: GenerationRequest, route: Route, i: int
    ) -> tuple[list[bytes], int, str | None]:
        body: dict[str, object] = {
            "model": route.model,
            "prompt": req.prompt,
            "n": 1,
            "aspect_ratio": req.aspect_ratio,
            "response_format": "b64_json",
        }
        if req.user_ref:
            body["user"] = req.user_ref
        if req.seed is not None:
            body["seed"] = req.seed + i
        if req.images:
            files = [
                ("image", (f"ref{n}{_ext(img.mime)}", img.data, img.mime))
                for n, img in enumerate(req.images, start=1)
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
        return [decode_b64(item.b64_json) for item in parsed.data], elapsed, parsed.model


# Vendor names as they appear in a C2PA manifest (claim generator, signing certificates).
_C2PA_SIGNERS = ((b"OpenAI", "openai"), (b"Google", "google"), (b"ByteDance", "bytedance"))


def c2pa_signer(data: bytes) -> str | None:
    """The vendor of the C2PA manifest embedded in an image, None without one."""
    if b"c2pa" not in data:
        return None
    return next((name for marker, name in _C2PA_SIGNERS if marker in data), "unknown")


def _with_signer(model: str, images: list[bytes]) -> str:
    signers = sorted({s for s in (c2pa_signer(img) for img in images) if s})
    return f"{model} [c2pa:{','.join(signers)}]" if signers else model


def _ext(mime: str) -> str:
    return {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(mime, "")
