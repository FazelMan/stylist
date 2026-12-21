"""Provider account keys over the private local socket of the API (ADR 0075).

Never through a proxy, never logged. GET /select answers the key as the body and the account id in
X-Account-Id; 404 means the provider has no accounts (the caller keeps its env key), 402 that none
is usable now. POST /report tells the API about a definite refusal or a success.
"""

import os
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

import httpx

Outcome = Literal["ok", "payment", "auth", "rate", "free_quota"]
_ACCOUNT_ID = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")


class PoolUnavailableError(Exception):
    """The socket did not answer, or answered something unexpected."""


class NoPoolError(PoolUnavailableError):
    """The provider has no accounts in the console: use the env key."""


class PoolExhaustedError(PoolUnavailableError):
    """Accounts exist but none is usable now (or all were excluded)."""


@dataclass(frozen=True)
class Selected:
    key: str
    # None from a pre-ADR 0075 API (no X-Account-Id header).
    account_id: str | None


def _client() -> httpx.Client:
    transport = httpx.HTTPTransport(uds=os.environ["APINEX_SOCKET"], trust_env=False)
    return httpx.Client(transport=transport, trust_env=False, timeout=9)


def _valid_id(value: str | None) -> str | None:
    if value and len(value) <= 64 and set(value) <= _ACCOUNT_ID:
        return value
    return None


def select_account(
    cents: int,
    *,
    provider: str = "apinex",
    tier: Literal["free", "paid"] = "paid",
    exclude: Iterable[str] = (),
) -> Selected:
    params: dict[str, str | int] = {"provider": provider, "cents": cents, "tier": tier}
    skipped = ",".join(exclude)
    if skipped:
        params["exclude"] = skipped
    try:
        with _client() as client:
            response = client.get("http://localhost/select", params=params)
    except httpx.HTTPError:
        raise PoolUnavailableError from None
    if response.status_code == 404:
        raise NoPoolError
    if response.status_code == 402:
        raise PoolExhaustedError
    if response.status_code == 200:
        token = response.text
        if 16 <= len(token) <= 512 and all("!" <= c <= "~" for c in token):
            return Selected(token, _valid_id(response.headers.get("x-account-id")))
    raise PoolUnavailableError


def select_key(cents: int) -> str:
    """One paid-tier APInex key (the private beta pins it for a whole job)."""
    return select_account(cents).key


def report(account_id: str, outcome: Outcome) -> None:
    """Best effort: a lost report only delays the cooldown until the next balance check."""
    try:
        with _client() as client:
            client.post(
                "http://localhost/report", json={"accountId": account_id, "outcome": outcome}
            )
    except (httpx.HTTPError, KeyError):
        pass
