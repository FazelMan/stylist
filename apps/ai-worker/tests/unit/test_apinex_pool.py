import httpx
import pytest

from ai_worker.apinex_pool import NoPoolError, PoolExhaustedError, Selected
from ai_worker.router.adapters import base
from ai_worker.router.config import ProviderConfig
from ai_worker.router.types import AdapterError, Route


@pytest.mark.parametrize(
    ("path", "model", "cost"),
    [
        ("/chat/completions", "free/chat", 0),
        ("/chat/completions", "chat", 1),
        ("/images/edits", "free/image", 5),
    ],
)
def test_pool_routing(monkeypatch: pytest.MonkeyPatch, path: str, model: str, cost: int) -> None:
    monkeypatch.setenv("APINEX_SOCKET", "/missing")
    monkeypatch.delenv("APINEX_PIN_JOB", raising=False)
    calls: list[int] = []

    def choose(cents: int, **_: object) -> Selected:
        calls.append(cents)
        return Selected("selected", None)

    def send(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer selected"
        return httpx.Response(200, json={})

    provider = ProviderConfig(
        base_url="https://api.apinex.bond/v1",
        api_key_env="APINEX_API_KEY",
        protocols=("openai_chat",),
    )
    route = Route(provider="apinex", model=model)
    with httpx.Client(transport=httpx.MockTransport(send)) as client:
        adapter = base.HttpAdapter("apinex", provider, "default", client)
        with pytest.raises(AdapterError, match="pool unavailable"):
            adapter._post(path, {}, route, adapter._headers())
        monkeypatch.setattr(base, "select_account", choose)
        adapter._post(path, {}, route, adapter._headers())
    assert calls == [cost]


def _adapter(send: object) -> tuple[base.HttpAdapter, httpx.Client]:
    provider = ProviderConfig(
        base_url="https://api.apinex.bond/v1",
        api_key_env="APINEX_API_KEY",
        protocols=("openai_chat",),
    )
    client = httpx.Client(transport=httpx.MockTransport(send))  # type: ignore[arg-type]
    return base.HttpAdapter("apinex", provider, "env-key", client), client


class _Pool:
    """Fake API socket (mock, not a provider run): accounts in order, reports recorded."""

    def __init__(self, accounts: list[tuple[str, str]], *, empty: bool = False) -> None:
        self.accounts = accounts
        self.empty = empty
        self.tiers: list[str] = []
        self.reports: list[tuple[str, str]] = []

    def select(
        self, cents: int, *, tier: str = "paid", exclude: object = (), **_: object
    ) -> Selected:
        self.tiers.append(tier)
        if self.empty:
            raise NoPoolError
        skipped = set(exclude)  # type: ignore[call-overload]
        for account_id, key in self.accounts:
            if account_id not in skipped:
                return Selected(key, account_id)
        raise PoolExhaustedError

    def report(self, account_id: str, outcome: str) -> None:
        self.reports.append((account_id, outcome))


def _install(monkeypatch: pytest.MonkeyPatch, pool: _Pool) -> None:
    monkeypatch.setenv("APINEX_SOCKET", "/missing")
    monkeypatch.delenv("APINEX_PIN_JOB", raising=False)
    monkeypatch.setattr(base, "select_account", pool.select)
    monkeypatch.setattr(base, "report", pool.report)


def test_definite_refusals_move_to_the_next_account(monkeypatch: pytest.MonkeyPatch) -> None:
    pool = _Pool([("acc-a", "key-a"), ("acc-b", "key-b"), ("acc-c", "key-c")])
    _install(monkeypatch, pool)
    answers = {"key-a": 402, "key-b": 401, "key-c": 200}
    seen: list[str] = []

    def send(request: httpx.Request) -> httpx.Response:
        key = request.headers["authorization"].removeprefix("Bearer ")
        seen.append(key)
        status = answers[key]
        return httpx.Response(status, json={} if status == 200 else {"error": {"code": "x"}})

    adapter, client = _adapter(send)
    with client:
        adapter._post(
            "/chat/completions", {}, Route(provider="apinex", model="m"), adapter._headers()
        )
    assert seen == ["key-a", "key-b", "key-c"]
    assert pool.reports == [("acc-a", "payment"), ("acc-b", "auth"), ("acc-c", "ok")]
    assert adapter.last_account_id == "acc-c"


def test_free_quota_and_rate_limits_fail_over_too(monkeypatch: pytest.MonkeyPatch) -> None:
    pool = _Pool([("acc-a", "key-a"), ("acc-b", "key-b")])
    _install(monkeypatch, pool)

    def send(request: httpx.Request) -> httpx.Response:
        if request.headers["authorization"].endswith("key-a"):
            return httpx.Response(429, text="Daily free-model request limit reached")
        return httpx.Response(200, json={})

    adapter, client = _adapter(send)
    with client:
        adapter._post(
            "/chat/completions", {}, Route(provider="apinex", model="free/m"), adapter._headers()
        )
    assert pool.tiers == ["free", "free"]
    assert pool.reports == [("acc-a", "free_quota"), ("acc-b", "ok")]


def test_ambiguous_failures_never_try_another_account(monkeypatch: pytest.MonkeyPatch) -> None:
    pool = _Pool([("acc-a", "key-a"), ("acc-b", "key-b")])
    _install(monkeypatch, pool)
    calls: list[str] = []

    def send(request: httpx.Request) -> httpx.Response:
        calls.append(request.headers["authorization"])
        raise httpx.ReadTimeout("slow", request=request)

    adapter, client = _adapter(send)
    with client, pytest.raises(AdapterError):
        adapter._post(
            "/images/edits", {}, Route(provider="apinex", model="free/img"), adapter._headers()
        )
    # A lost answer may still be billed: one account, one call, no report.
    assert len(calls) == 1
    assert pool.reports == []
    assert pool.tiers == ["paid"]  # free/ image aliases are billable


def test_all_accounts_refused_raises_the_last_refusal(monkeypatch: pytest.MonkeyPatch) -> None:
    pool = _Pool([("acc-a", "key-a"), ("acc-b", "key-b")])
    _install(monkeypatch, pool)
    adapter, client = _adapter(lambda r: httpx.Response(402, json={"error": {"code": "x"}}))
    with client, pytest.raises(AdapterError, match="402"):
        adapter._post(
            "/chat/completions", {}, Route(provider="apinex", model="m"), adapter._headers()
        )
    assert [o for _, o in pool.reports] == ["payment", "payment"]


def test_no_accounts_keeps_the_env_key(monkeypatch: pytest.MonkeyPatch) -> None:
    _install(monkeypatch, _Pool([], empty=True))

    def send(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer env-key"
        return httpx.Response(200, json={})

    adapter, client = _adapter(send)
    with client:
        adapter._post(
            "/chat/completions", {}, Route(provider="apinex", model="m"), adapter._headers()
        )
    assert adapter.last_account_id is None
