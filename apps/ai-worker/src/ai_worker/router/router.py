"""Model Router (docs/03 §1, ADR 0005): the only way to an AI model.

A library, independent of the job queue: no database, no object storage (ADR 0014, owner
condition 3). The worker and tools/benchmark both use it:
- `Router.run()` tries the routes of a capability in order with fallback (the worker).
- `Router.run_route()` runs one route without fallback (the benchmark).
"""

import hashlib
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from ai_worker.router.config import RouterConfig, now_utc
from ai_worker.router.types import (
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
    ) -> None:
        self.config = config
        self._resolve = resolve
        self._clock = clock
        self._sleep = sleep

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
        try:
            request = req if isinstance(req, GenerationRequest) else req(route)
            attempt.result = adapter.run(request, route)
            if evaluate is not None:
                attempt.evaluation = evaluate(attempt.result, route)
                if attempt.evaluation.hard_fail:
                    attempt.error = ErrorKind.QC_HARD_FAIL
        except AdapterError as err:
            attempt.error = err.kind
            attempt.error_detail = err.detail
            attempt.result = None
            attempt.evaluation = None
            attempt.retry_after = err.retry_after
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
        while queue and len(outcome.attempts) < policy.max_total_attempts:
            route = queue.pop(0)
            attempt = self._attempt(len(outcome.attempts) + 1, route, req, evaluate)
            outcome.attempts.append(attempt)
            if attempt.ok:
                break
            if attempt.error is None or attempt.error not in policy.on:
                break
            attempt.fallback_reason = attempt.error.value
            wait = attempt.retry_after
            if (
                attempt.error is ErrorKind.RATE_LIMITED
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
