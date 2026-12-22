"""Model Router (docs/03 §1, ADR 0005): the only way to an AI model.

A library, independent of the job queue: no database, no object storage (ADR 0014, owner
condition 3). The worker and tools/benchmark both use it:
- `Router.run()` tries the routes of a capability in order with fallback (the worker).
- `Router.run_route()` runs one route without fallback (the benchmark).
"""

import hashlib
import threading
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Protocol

from ai_worker.router.config import RouterConfig, now_utc
from ai_worker.router.types import (
    FREE_MODEL_PREFIX,
    FREE_QUOTA_EXHAUSTED,
    AdapterError,
    ErrorKind,
    GenerationRequest,
    GenerationResult,
    Route,
)


class Adapter(Protocol):
    name: str

    def run(self, req: GenerationRequest, route: Route) -> GenerationResult: ...


class Evaluation(Protocol):
    """What `evaluate` returns: QC of one attempt. A hard fail triggers QC_HARD_FAIL fallback."""

    @property
    def hard_fail(self) -> bool: ...


AdapterResolver = Callable[[Route], Adapter | None]
# A fixed request, or one built per route (prompts are versioned per model family, docs/03 §3.1).
RequestFor = GenerationRequest | Callable[[Route], GenerationRequest]
Evaluate = Callable[[GenerationResult, Route], Evaluation]

SKIP_PERSONAL_IMAGES = "PERSONAL_IMAGES_BLOCKED"
SKIP_NO_ADAPTER = "MODEL_NOT_LICENSED"
SKIP_PROVIDER_DISABLED = "PROVIDER_DISABLED"
SKIP_FREE_QUOTA = FREE_QUOTA_EXHAUSTED


def next_utc_midnight(now: datetime) -> datetime:
    return (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)


class FreeQuota:
    """Providers whose free-model requests of the day are used up (owner, 1405/09/24: «هرموقع مدل
    رایگان تموم میشه سوییچ کن به مدل پولی»). A Router is built per job, so this lives as long as
    the worker process: once one free route answers FREE_QUOTA_EXHAUSTED, every free route of that
    provider is skipped (no request, no wait) until 00:00 UTC, and the paid routes after them in
    the list answer. A fresh process tries a free route once more and learns it again."""

    def __init__(self) -> None:
        self._until: dict[str, datetime] = {}
        self._lock = threading.Lock()
        self._resume: dict[str, datetime] = {}

    def pause(self, provider: str, now: datetime, seconds: float) -> None:
        with self._lock:
            self._resume[provider] = now + timedelta(seconds=min(60, max(1, seconds)))

    def paused(self, provider: str, now: datetime) -> bool:
        with self._lock:
            return self._resume.get(provider, now) > now

    def exhaust(self, provider: str, now: datetime) -> None:
        with self._lock:
            self._until[provider] = next_utc_midnight(now)

    def exhausted(self, provider: str, now: datetime) -> bool:
        with self._lock:
            until = self._until.get(provider)
            if until is not None and now >= until:
                del self._until[provider]
                return False
            return until is not None


# The worker process's one record (tests pass their own).
FREE_QUOTA = FreeQuota()


def is_free(route: Route) -> bool:
    # Both APInex image aliases bill per output, even the one prefixed free/.
    return route.protocol != "openai_images" and route.model.startswith(FREE_MODEL_PREFIX)


@dataclass
class Attempt:
    index: int
    route: Route
    adapter: str
    run_ms: int = 0
    result: GenerationResult | None = None
    error: ErrorKind | None = None
    error_detail: str = ""
    retry_after: float | None = None
    evaluation: Evaluation | None = None
    # Why the Router moved on to another attempt after this one (None for the last attempt).
    fallback_reason: str | None = None
    # ADR 0075: the console account the provider call used (None: env key, fake or no call).
    account_id: str | None = None

    @property
    def ok(self) -> bool:
        return self.error is None


@dataclass
class RouterOutcome:
    capability: str
    config_version: str
    attempts: list[Attempt] = field(default_factory=list)
    skipped: list[tuple[Route, str]] = field(default_factory=list)
    experiment_key: str | None = None

    @property
    def final(self) -> Attempt | None:
        return self.attempts[-1] if self.attempts else None

    @property
    def succeeded(self) -> bool:
        last = self.final
        return last is not None and last.ok

    @property
    def error(self) -> ErrorKind:
        """Kind of the final failure; PROVIDER_ERROR when no route could be tried."""
        last = self.final
        if last is None or last.error is None:
            return ErrorKind.PROVIDER_ERROR
        return last.error


def job_key_hash(job_key: str) -> str:
    """sha256 of the job id: the only identifier sent to an aggregator (docs/03 §1.4)."""
    return hashlib.sha256(job_key.encode()).hexdigest()


def _bucket(job_key: str) -> float:
    """Deterministic number in [0, 1) for traffic splits (same job, same arm)."""
    digest = hashlib.sha256(f"experiment:{job_key}".encode()).digest()
    return int.from_bytes(digest[:8], "big") / 2**64


class Router:
    def __init__(
        self,
        config: RouterConfig,
        resolve: AdapterResolver,
        *,
        clock: Callable[[], datetime] = now_utc,
        sleep: Callable[[float], None] = time.sleep,
        free_quota: FreeQuota | None = None,
    ) -> None:
        self.config = config
        self._resolve = resolve
        self._clock = clock
        self._sleep = sleep
        self._free_quota = free_quota if free_quota is not None else FREE_QUOTA

    @property
    def version(self) -> str:
        return self.config.version

    def routes(self, capability: str) -> tuple[Route, ...]:
        routes = self.config.routing.capabilities.get(capability)
        if routes is None:
            raise KeyError(f"unknown capability {capability}")
        return routes

    def _ordered(self, capability: str, job_key: str) -> tuple[list[Route], str | None]:
        routes = list(self.routes(capability))
        exp = self.config.active_experiment(capability, self._clock())
        if exp is None:
            return routes, None
        point, acc = _bucket(job_key), 0.0
        for arm, weight in sorted(exp.split.items()):
            acc += weight
            index = int(arm.removeprefix("route_"))
            if point < acc and index < len(routes):
                routes.insert(0, routes.pop(index))
                return routes, f"{capability}:{arm}"
        return routes, None

    def _blocked(self, route: Route, personal_images: bool) -> str | None:
        if route.provider != "local":
            configured = self.config.providers.get(route.provider)
            if configured is not None and not configured.enabled:
                return SKIP_PROVIDER_DISABLED
        if personal_images and route.provider != "local":
            provider = self.config.providers.get(route.provider)
            # Emergency switch (ADR 0011): checked for the first route and every fallback.
            if provider is None or not provider.allows_personal_images:
                return SKIP_PERSONAL_IMAGES
        if self._resolve(route) is None:
            return SKIP_NO_ADAPTER
        if self._free_quota.paused(route.provider, self._clock()):
            return "ACCOUNT_LIMIT"
        if is_free(route) and self._free_quota.exhausted(route.provider, self._clock()):
            return SKIP_FREE_QUOTA
        return None

    def _attempt(
        self, index: int, route: Route, req: RequestFor, evaluate: Evaluate | None
    ) -> Attempt:
        adapter = self._resolve(route)
        if adapter is None:  # checked by _blocked; kept for run_route
            return Attempt(
                index, route, "none", error=ErrorKind.PROVIDER_ERROR, error_detail=SKIP_NO_ADAPTER
            )
        attempt = Attempt(index, route, adapter.name)
        started = time.monotonic()
        if hasattr(adapter, "last_account_id"):
            adapter.last_account_id = None
        try:
            request = req if isinstance(req, GenerationRequest) else req(route)
            attempt.result = adapter.run(request, route)
            if evaluate is not None:
                attempt.evaluation = evaluate(attempt.result, route)
                if attempt.evaluation.hard_fail:
                    attempt.error = ErrorKind.QC_HARD_FAIL
            # ADR 0084: whatever QC says, another vendor's model did not do this job. The QC scores
            # stay in the trace, so the rule itself can be checked later.
            if set(route.reject_signers) & set(attempt.result.signers):
                attempt.error = ErrorKind.MODEL_SUBSTITUTED
        except AdapterError as err:
            attempt.error = err.kind
            attempt.error_detail = err.detail
            attempt.result = None
            attempt.evaluation = None
            attempt.retry_after = err.retry_after
        account = getattr(adapter, "last_account_id", None)
        attempt.account_id = account if isinstance(account, str) else None
        attempt.run_ms = round((time.monotonic() - started) * 1000)
        return attempt

    def run(
        self,
        capability: str,
        req: RequestFor,
        *,
        personal_images: bool,
        job_key: str,
        evaluate: Evaluate | None = None,
    ) -> RouterOutcome:
        """Tries the routes in order. Falls back only on fallback_policy.on, at most
        max_total_attempts calls. With personal_images, routes of a provider whose
        allows_personal_images is false are never called (ADR 0011)."""
        policy = self.config.routing.fallback_policy
        routes, experiment_key = self._ordered(capability, job_key)
        outcome = RouterOutcome(capability, self.version, experiment_key=experiment_key)
        usable: list[Route] = []
        for route in routes:
            reason = self._blocked(route, personal_images)
            if reason:
                outcome.skipped.append((route, reason))
            else:
                usable.append(route)

        queue = list(usable)
        retried_rate_limit: set[str] = set()
        # Each try-on layer gets one primary and at most one different fallback.
        tryon = capability == "consumer_tryon"
        limit = min(2, policy.max_total_attempts) if tryon else policy.max_total_attempts
        while queue and len(outcome.attempts) < limit:
            route = queue.pop(0)
            # A minute limit, malformed JSON, or outage never authorises a paid text call.
            # Check here, after the preceding free attempt may have set the quota flag.
            if (
                route.provider == "apinex"
                and route.protocol == "openai_chat"
                and not is_free(route)
                and any(is_free(r) and r.provider == route.provider for r in routes)
                and not self._free_quota.exhausted(route.provider, self._clock())
            ):
                outcome.skipped.append((route, "FREE_QUOTA_NOT_EXHAUSTED"))
                continue
            attempt = self._attempt(len(outcome.attempts) + 1, route, req, evaluate)
            outcome.attempts.append(attempt)
            if attempt.ok:
                break
            if tryon and (
                attempt.error is ErrorKind.CONTENT_REFUSED
                or getattr(attempt.evaluation, "content_blocked", False)
            ):
                # A safety refusal is terminal, even if a different provider is available.
                break
            if tryon and route.provider == "apinex":
                # Once the body has left us a lost response may still be billable.
                if attempt.error_detail in (
                    "ReadTimeout",
                    "WriteTimeout",
                    "ReadError",
                    "WriteError",
                    "RemoteProtocolError",
                ):
                    break
                # A retired model rejected the edit before generation. Only switch
                # to another configured APINEX image model within the attempt cap.
                if (
                    attempt.error is ErrorKind.PROVIDER_ERROR
                    and attempt.error_detail == "MODEL_UNAVAILABLE"
                    and ErrorKind.PROVIDER_5XX in policy.on
                ):
                    queue = [r for r in queue if r.provider == "apinex"]
                    attempt.fallback_reason = attempt.error.value
                    continue
            if attempt.error is None or attempt.error not in policy.on:
                break
            attempt.fallback_reason = attempt.error.value
            if attempt.error_detail == FREE_QUOTA_EXHAUSTED and is_free(route):
                # The provider's free requests of the day are used up: its other free routes
                # would fail the same way, so they are skipped and do not use up attempts.
                self._free_quota.exhaust(route.provider, self._clock())
                for other in [r for r in queue if is_free(r) and r.provider == route.provider]:
                    queue.remove(other)
                    outcome.skipped.append((other, SKIP_FREE_QUOTA))
                continue
            if attempt.error_detail == "ACCOUNT_LIMIT":
                # All models share this minute budget. Don't spend attempts on aliases.
                self._free_quota.pause(route.provider, self._clock(), attempt.retry_after or 5)
                for other in [r for r in queue if r.provider == route.provider]:
                    queue.remove(other)
                    outcome.skipped.append((other, "ACCOUNT_LIMIT"))
                continue
            wait = attempt.retry_after
            if (
                not tryon
                and attempt.error is ErrorKind.RATE_LIMITED
                and wait is not None
                and wait <= policy.rate_limit_max_wait_s
                and route.key not in retried_rate_limit
            ):
                retried_rate_limit.add(route.key)
                self._sleep(wait)
                queue.insert(0, route)
        if outcome.attempts and not outcome.attempts[-1].ok:
            outcome.attempts[-1].fallback_reason = None
        return outcome

    def run_route(
        self,
        route: Route,
        req: RequestFor,
        evaluate: Evaluate | None = None,
        *,
        personal_images: bool = False,
    ) -> Attempt:
        """One route, no fallback, no experiment split (tools/benchmark). The emergency switch
        applies here too: a blocked route is not called (Decision Q111)."""
        reason = self._blocked(route, personal_images)
        if reason in (SKIP_PERSONAL_IMAGES, SKIP_PROVIDER_DISABLED):
            return Attempt(1, route, "none", error=ErrorKind.PROVIDER_ERROR, error_detail=reason)
        return self._attempt(1, route, req, evaluate)


def resolver(adapters: Mapping[tuple[str, str | None], Adapter]) -> AdapterResolver:
    """Resolver over a fixed {(provider, protocol): adapter} map (protocol None for local)."""

    def resolve(route: Route) -> Adapter | None:
        adapter = adapters.get((route.provider, route.protocol))
        available = getattr(adapter, "available", None)
        if adapter is not None and callable(available) and not available(route):
            return None
        return adapter

    return resolve
