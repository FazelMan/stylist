"""ADR 0075: what counts as an open target (mock HTTP, no network)."""

import httpx
import pytest

from stylist_egress.check import _once


def ask(key: str, status: int) -> bool:
    transport = httpx.MockTransport(lambda _: httpx.Response(status))
    with httpx.Client(transport=transport) as client:
        return _once(client, key, "https://site.test/").ok


def test_apinex_refusing_a_request_without_a_key_is_open() -> None:
    assert ask("apinex", 403)


@pytest.mark.parametrize("status", [502, 504])
def test_apinex_behind_a_dead_upstream_is_not_open(status: int) -> None:
    assert not ask("apinex", status)


@pytest.mark.parametrize("key", ["openrouter", "huggingface", "gstatic"])
def test_a_403_elsewhere_is_still_a_block(key: str) -> None:
    assert not ask(key, 403)


def test_a_connection_error_is_not_open() -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    with httpx.Client(transport=httpx.MockTransport(refuse)) as client:
        assert not _once(client, "apinex", "https://site.test/").ok
