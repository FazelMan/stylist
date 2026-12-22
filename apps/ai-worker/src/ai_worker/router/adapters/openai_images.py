"""OpenAIImagesAdapter: the OpenAI-compatible images API (APInex, docs/03 §1.3).

POST {base}/images/edits when the request carries reference images, otherwise
POST {base}/images/generations (JSON). Edits are multipart: one `image` file part per reference,
in role order (APInex accepts several references only this way; a JSON list under `image` or
`images` is rejected with 400, phase 0 2026-12-06), plus an optional `mask` file. Base64 images out.
Accepting several parts is not using them: in the phase 0 test grok-imagine-2 ignored the second
reference (PROGRESS.md, Q153).
APInex refuses n > 1 ("n must be 1", P0.3 2026-12-07): `route.candidates` images are separate
requests (seed + i when a seed is set), sent at the same time (ADR 0063: one request takes 20 to
60 s). Requests that fail are dropped while at least one image came back; QC then sees fewer
candidates.
APInex ignores `aspect_ratio` on many answers (square images, 2026-12-13); with the OpenAI `size`
parameter 32 of 32 answers were portrait (2026-12-15, ADR 0063), so both are sent.
The response has no usage field: the cost is reported as the number of images returned
(unit "images", like "tokens" in OpenAIChatAdapter); the price per image comes from the provider's
balance, read by the benchmark.
APInex does not always answer with the model asked for: in the Holiday golden run (2026-12-13) 30
of 50 grok-imagine-2 answers were square PNGs signed in C2PA by OpenAI (gpt-image), and most of them
ignored the reference. The vendor named in the answer's C2PA data is added to `provider_model`
(trace, rule 11), e.g. "grok-imagine-2 [c2pa:openai]"; QC still decides whether the image is
used."""

import base64
import time
from concurrent.futures import ThreadPoolExecutor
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

# The OpenAI images `size` of each aspect ratio; another ratio sends `aspect_ratio` alone.
SIZES = {"1:1": "1024x1024", "2:3": "1024x1536", "3:2": "1536x1024"}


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
        started = time.monotonic()
        images: list[bytes] = []
        provider_model: str | None = None
        errors: list[AdapterError] = []
        if route.candidates == 1:
            answers = [self._try(req, route, 0)]
        else:
            with ThreadPoolExecutor(max_workers=route.candidates) as pool:
                answers = list(
                    pool.map(lambda i: self._try(req, route, i), range(route.candidates))
                )
        for answer in answers:
            if isinstance(answer, AdapterError):
                errors.append(answer)
                continue
            images.extend(answer[0])
            provider_model = provider_model or answer[2]
        if not images:
            raise errors[0]
        elapsed = round((time.monotonic() - started) * 1000)
        return GenerationResult(
            images=tuple(images),
            provider_ms=elapsed,
            cost=Decimal(len(images)),
            cost_unit="images",
            provider_model=_with_signer(provider_model or route.model, images),
            signers=_signers(images),
        )

    def _try(
        self, req: GenerationRequest, route: Route, i: int
    ) -> tuple[list[bytes], int, str | None] | AdapterError:
        try:
            return self._one(req, route, i)
        except AdapterError as err:
            return err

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
        if size := SIZES.get(req.aspect_ratio):
            body["size"] = size
        if req.user_ref:
            body["user"] = req.user_ref
        if req.seed is not None:
            body["seed"] = req.seed + i
        if route.json_image and len(req.images) == 1:
            img = req.images[0]
            body["image"] = f"data:{img.mime};base64,{base64.b64encode(img.data).decode()}"
            data, elapsed = self._post("/images/edits", body, route, self._headers())
        elif req.images:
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


def _signers(images: list[bytes]) -> tuple[str, ...]:
    return tuple(sorted({s for s in (c2pa_signer(img) for img in images) if s}))


def _with_signer(model: str, images: list[bytes]) -> str:
    signers = _signers(images)
    return f"{model} [c2pa:{','.join(signers)}]" if signers else model


def _ext(mime: str) -> str:
    return {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(mime, "")
