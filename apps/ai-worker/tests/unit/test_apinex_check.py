import httpx
import pytest

from ai_worker.apinex_check import check


@pytest.mark.parametrize(
    ("code", "value", "status"),
    [
        (200, "1.5", "ok"),
        (200, 0, "no_balance"),
        (200, "NaN", "invalid_response"),
        (200, None, "invalid_response"),
        (401, 2, "http_401"),
        (429, 2, "http_429"),
        (302, 2, "http_302"),
    ],
)
def test_account_probe(code: int, value: object, status: str) -> None:
    def respond(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url == "https://api.apinex.bond/v1/balance"
        assert request.headers["authorization"] == "Bearer test"
        return httpx.Response(
            code, json={"balance_usd": value}, headers={"location": "https://other.invalid"}
        )

    with httpx.Client(transport=httpx.MockTransport(respond), follow_redirects=True) as client:
        assert check(client, "") == "missing_key"
        assert check(client, "test") == status
