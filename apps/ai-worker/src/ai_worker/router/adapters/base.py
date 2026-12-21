"""Shared HTTP handling of the three generic adapters (docs/03 §1.3): httpx only, no
intermediary SDK, every response validated with Pydantic, errors classified into ErrorKind."""

import base64
import binascii
import os
import time
from collections.abc import Mapping
from typing import Any, Protocol

import httpx
from pydantic import BaseModel, ValidationError

from ai_worker.apinex_pool import (
    NoPoolError,
    Outcome,
    PoolExhaustedError,
    PoolUnavailableError,
    report,
    select_account,
)
from ai_worker.router.config import ProviderConfig
from ai_worker.router.types import (
    FREE_QUOTA_EXHAUSTED,
    FREE_QUOTA_MARK,
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)

# ADR 0075: at most this many accounts are tried for one call, each only after a definite refusal.
MAX_POOL_TRIES = 8

# Error codes providers use for a content-policy refusal (OpenAI-style and OpenRouter moderation).
REFUSAL_CODES = frozenset(
    {"content_policy_violation", "content_filter", "moderation", "safety", "refusal"}
)


class GenerationAdapter(Protocol):
    name: str

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult: ...


class HttpAdapter:
    """Base of the HTTP adapters: one provider, one httpx client, sync calls (docs/03 §1.3)."""

    name = "http"

    def __init__(
        self, provider_name: str, provider: ProviderConfig, api_key: str, client: httpx.Client
    ) -> None:
        self.provider_name = provider_name
        self.provider = provider
        self._api_key = api_key
        self._client = client
        # ADR 0075: the console account the last call used (read by the Router for the trace).
        self.last_account_id: str | None = None

    def _headers(self) -> dict[str, str]:
        headers = {"Authorization": f"Bearer {self._api_key}", "Content-Type": "application/json"}
        headers.update({k: v for k, v in self.provider.extra_headers.items() if v})
        return headers

    def _post(
        self,
        path: str,
        body: dict[str, Any],
        route: Route,
        headers: Mapping[str, str],
        files: list[tuple[str, tuple[str, bytes, str]]] | None = None,
    ) -> tuple[Any, int]:
        """POSTs JSON, or multipart form fields + files when `files` is given; returns (parsed
        JSON body, elapsed ms) or raises AdapterError."""
        url = self.provider.base_url.rstrip("/") + path
        self.last_account_id = None
        if not (
            self.provider_name == "apinex"
            and os.getenv("APINEX_SOCKET")
            and not os.getenv("APINEX_PIN_JOB")
        ):
            return self._exchange(url, path, body, route, headers, files)
        if self.provider.base_url.rstrip("/") != "https://api.apinex.bond/v1":
            raise AdapterError(ErrorKind.PROVIDER_ERROR, "invalid origin")
        # Image aliases marked free/ are billable too.
        free = route.model.startswith("free/") and not path.startswith("/images/")
        cents = 0 if route.model.startswith("free/") else 1
        if path.startswith("/images/"):
            cents = 5 * route.candidates
        exclude: list[str] = []
        refused: AdapterError | None = None
        for _ in range(MAX_POOL_TRIES):
            try:
                chosen = select_account(cents, tier="free" if free else "paid", exclude=exclude)
            except NoPoolError:
                return self._exchange(url, path, body, route, headers, files)
            except PoolExhaustedError:
                if refused is not None:
                    raise refused from None
                raise AdapterError(ErrorKind.PROVIDER_ERROR, "pool exhausted") from None
            except PoolUnavailableError:
                raise AdapterError(ErrorKind.PROVIDER_ERROR, "pool unavailable") from None
            if "x-api-key" in headers:
                keyed = {**headers, "x-api-key": chosen.key}
            else:
                keyed = {**headers, "Authorization": f"Bearer {chosen.key}"}
            self.last_account_id = chosen.account_id
            try:
                answer = self._exchange(url, path, body, route, keyed, files)
            except AdapterError as err:
                outcome = refusal_outcome(err)
                if chosen.account_id is None or outcome is None:
                    raise
                # Refused before any generation: free to try the next account.
                report(chosen.account_id, outcome)
                exclude.append(chosen.account_id)
                refused = err
                continue
            if chosen.account_id is not None:
                report(chosen.account_id, "ok")
            return answer
        raise refused or AdapterError(ErrorKind.PROVIDER_ERROR, "pool exhausted")

    def _exchange(
        self,
        url: str,
        path: str,
        body: dict[str, Any],
        route: Route,
        headers: Mapping[str, str],
        files: list[tuple[str, tuple[str, bytes, str]]] | None,
    ) -> tuple[Any, int]:
        """One HTTP call, classified into AdapterError."""
        started = time.monotonic()
        try:
            if files is None:
                resp = self._client.post(
                    url, json=body, headers=dict(headers), timeout=route.timeout_s
                )
            else:
                # httpx sets the multipart Content-Type with its boundary.
                plain = {k: v for k, v in headers.items() if k.lower() != "content-type"}
                form = {k: str(v) for k, v in body.items()}
                resp = self._client.post(
                    url, data=form, files=files, headers=plain, timeout=route.timeout_s
                )
        except httpx.TimeoutException as err:
            raise AdapterError(ErrorKind.TIMEOUT, type(err).__name__) from err
        except httpx.TransportError as err:
            # Connection reset, DNS, TLS: transient, like a 5xx.
            raise AdapterError(ErrorKind.PROVIDER_5XX, type(err).__name__) from err
        elapsed = round((time.monotonic() - started) * 1000)
        if resp.status_code == 429:
            # APInex (owner, 1405/09/24): the account's free-model requests of the day are used up;
            # every free/ route fails the same way until 00:00 UTC, a paid route still answers.
            if FREE_QUOTA_MARK in resp.text:
                raise AdapterError(ErrorKind.RATE_LIMITED, FREE_QUOTA_EXHAUSTED)
            if (
                self.provider_name == "apinex"
                and "requests per minute for this account" in resp.text
            ):
                raise AdapterError(
                    ErrorKind.RATE_LIMITED, "ACCOUNT_LIMIT", retry_after=_retry_after(resp.headers)
                )
            raise AdapterError(
                ErrorKind.RATE_LIMITED, "429", retry_after=_retry_after(resp.headers)
            )
        if resp.status_code >= 500 and self.provider_name == "apinex":
            # A JSON policy response is terminal even behind an upstream gateway.
            try:
                if _is_refusal(resp.json()):
                    raise AdapterError(ErrorKind.CONTENT_REFUSED, str(resp.status_code))
            except ValueError:
                pass
        if resp.status_code >= 500:
            raise AdapterError(ErrorKind.PROVIDER_5XX, str(resp.status_code))
        try:
            data = resp.json()
        except ValueError as err:
            if resp.status_code >= 400:
                raise AdapterError(ErrorKind.PROVIDER_ERROR, str(resp.status_code)) from err
            raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "response is not JSON") from err
        if resp.status_code >= 400:
            if _is_refusal(data):
                raise AdapterError(ErrorKind.CONTENT_REFUSED, str(resp.status_code))
            error = data.get("error") if isinstance(data, dict) else None
            if (
                self.provider_name == "apinex"
                and path == "/images/edits"
                and resp.status_code in (400, 404)
                and isinstance(error, dict)
                and error.get("code") in ("model_not_found", "model_unavailable")
            ):
                raise AdapterError(ErrorKind.PROVIDER_ERROR, "MODEL_UNAVAILABLE")
            raise AdapterError(ErrorKind.PROVIDER_ERROR, str(resp.status_code))
        return data, elapsed


def refusal_outcome(err: AdapterError) -> Outcome | None:
    """A refusal the provider gives before generating anything (so another account may take the
    same call); None for anything ambiguous (timeouts, 5xx, transport errors), never retried."""
    if err.kind is ErrorKind.RATE_LIMITED:
        return "free_quota" if err.detail == FREE_QUOTA_EXHAUSTED else "rate"
    if err.kind is ErrorKind.PROVIDER_ERROR:
        if err.detail == "402":
            return "payment"
        if err.detail in ("401", "403"):
            return "auth"
    return None


def parse[M: BaseModel](model: type[M], data: Any) -> M:
    """Validates a provider response; a wrong shape is MALFORMED_OUTPUT (fallback)."""
    try:
        return model.model_validate(data)
    except ValidationError as err:
        raise AdapterError(ErrorKind.MALFORMED_OUTPUT, f"{model.__name__}: shape") from err


def decode_b64(data: str) -> bytes:
    """base64 or a data: URL → bytes; broken or empty input is MALFORMED_OUTPUT."""
    payload = data.split(",", 1)[1] if data.startswith("data:") else data
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as err:
        raise AdapterError(ErrorKind.MALFORMED_OUTPUT, "bad base64") from err
    if not raw:
        raise AdapterError(ErrorKind.CONTENT_REFUSED, "empty image")
    return raw


def data_url(data: bytes, mime: str) -> str:
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


def _retry_after(headers: httpx.Headers) -> float | None:
    value = headers.get("retry-after")
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None


def _is_refusal(data: Any) -> bool:
    if not isinstance(data, dict):
        return False
    err = data.get("error")
    if isinstance(err, dict):
        code = str(err.get("code") or err.get("type") or "").lower()
        return code in REFUSAL_CODES or str(err.get("type")).lower() in REFUSAL_CODES
    return False
