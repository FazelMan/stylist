"""Research adapters (docs/03 §5): CatVTON and similar models with non-commercial weights, for
internal comparison only. They live only in tools/benchmark, run only with --research, and are
never imported by ai-worker (tests/test_isolation.py).

No model code or weights are in this repository (Decision Q110): each adapter is an HTTP client
for a server the researcher runs locally, given by an environment variable. The URL must be a
loopback address: golden-set photos of real people may go to the researcher's own machine, never
to another host (Decision Q112). Request:
POST {url} {"prompt", "images": [{"role", "mime", "data" (base64)}], "seed"};
response: {"images": [base64, ...]}."""

import base64
import os
import time
from urllib.parse import urlsplit

import httpx
from ai_worker.router import AdapterError, ErrorKind, GenerationRequest, GenerationResult, Route
from pydantic import BaseModel, ValidationError

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


class _Response(BaseModel):
    images: list[str]


class ResearchHttpAdapter:
    def __init__(self, name: str, url_env: str, client: httpx.Client | None = None) -> None:
        self.name = f"research/{name}"
        self.url_env = url_env
        self._client = client or httpx.Client()

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult:
        url = os.environ.get(self.url_env)
        if not url:
            raise AdapterError(ErrorKind.PROVIDER_ERROR, f"not configured ({self.url_env})")
        if urlsplit(url).hostname not in LOOPBACK_HOSTS:
            raise AdapterError(ErrorKind.PROVIDER_ERROR, f"{self.url_env} must be a local address")
        body = {
            "prompt": req.prompt,
            "images": [
                {"role": i.role, "mime": i.mime, "data": base64.b64encode(i.data).decode()}
                for i in req.images
            ],
            "seed": req.seed,
        }
        started = time.monotonic()
        try:
            res = self._client.post(url, json=body, timeout=route.timeout_s)
        except httpx.TimeoutException as err:
            raise AdapterError(ErrorKind.TIMEOUT, "research server timeout") from err
        except httpx.HTTPError as err:
            raise AdapterError(ErrorKind.PROVIDER_ERROR, type(err).__name__) from err
        if res.status_code >= 500:
            raise AdapterError(ErrorKind.PROVIDER_5XX, f"HTTP {res.status_code}")
        if res.status_code >= 400:
            raise AdapterError(ErrorKind.PROVIDER_ERROR, f"HTTP {res.status_code}")
        try:
            parsed = _Response.model_validate(res.json())
            images = tuple(base64.b64decode(i, validate=True) for i in parsed.images)
        except (ValueError, ValidationError) as err:
            raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "bad research response") from err
        if not images:
            raise AdapterError(ErrorKind.CONTENT_REFUSED, "no image returned")
        return GenerationResult(
            images=images,
            provider_ms=round((time.monotonic() - started) * 1000),
            provider_model=route.model,
        )


# name → environment variable with the local server URL.
RESEARCH_ADAPTERS: dict[str, str] = {
    "catvton": "BENCH_RESEARCH_CATVTON_URL",
}


def research_adapter(name: str, client: httpx.Client | None = None) -> ResearchHttpAdapter:
    return ResearchHttpAdapter(name, RESEARCH_ADAPTERS[name], client)
