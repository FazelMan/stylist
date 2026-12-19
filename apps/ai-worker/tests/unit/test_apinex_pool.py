import httpx
import pytest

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

    def choose(cents: int) -> str:
        calls.append(cents)
        return "selected"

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
        monkeypatch.setattr(base, "select_key", choose)
        adapter._post(path, {}, route, adapter._headers())
    assert calls == [cost]
