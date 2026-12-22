"""The three real adapters against mocked HTTP (respx; ADR 0014 owner condition 1): success,
timeout, 5xx, rate limit, content refusal, malformed output and other 4xx, for each adapter and
for both providers of OpenAIChatAdapter. No test reaches the network."""

import base64
import dataclasses
import email.parser
import email.policy
import json
from collections.abc import Callable
from dataclasses import replace
from decimal import Decimal

import httpx
import pytest
import respx

from ai_worker.router.adapters.anthropic_messages import AnthropicMessagesAdapter
from ai_worker.router.adapters.base import HttpAdapter
from ai_worker.router.adapters.openai_chat import OpenAIChatAdapter
from ai_worker.router.adapters.openai_images import OpenAIImagesAdapter
from ai_worker.router.adapters.openrouter_images import OpenRouterImagesAdapter
from ai_worker.router.config import ProviderConfig
from ai_worker.router.types import AdapterError, ErrorKind, GenerationRequest, RefImage, Route

PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)
B64 = base64.b64encode(PNG).decode()
OPENROUTER = ProviderConfig(
    base_url="https://openrouter.test/api/v1",
    api_key_env="OPENROUTER_API_KEY",
    protocols=("openai_chat", "openrouter_images"),
    extra_headers={"HTTP-Referer": "https://app.test", "X-Title": "stylist"},
)
APINEX = ProviderConfig(
    base_url="https://apinex.test/v1",
    api_key_env="APINEX_API_KEY",
    protocols=("openai_chat", "anthropic_messages", "openai_images"),
)
REFS = (
    RefImage(b"person-bytes", "image/jpeg", "PERSON"),
    RefImage(b"garment-bytes", "image/png", "GARMENT"),
    RefImage(b"detail-bytes", "image/jpeg", "DETAIL"),
)
USER_REF = "a" * 64


def image_req(**kw: object) -> GenerationRequest:
    return GenerationRequest(prompt="Image 1 is the person", images=REFS, user_ref=USER_REF, **kw)  # type: ignore[arg-type]


# ---------- per-adapter cases ----------


class Case:
    """One adapter under test: how to build it, its endpoint and response bodies."""

    def __init__(
        self,
        name: str,
        make: Callable[[httpx.Client], HttpAdapter],
        url: str,
        route: Route,
        req: GenerationRequest,
        ok_body: dict[str, object],
        refusal_body: dict[str, object],
        refusal_status: int,
        malformed_bodies: list[object],
    ) -> None:
        self.name = name
        self.make = make
        self.url = url
        self.route = route
        self.req = req
        self.ok_body = ok_body
        self.refusal_body = refusal_body
        self.refusal_status = refusal_status
        self.malformed_bodies = malformed_bodies

    def __repr__(self) -> str:
        return self.name


IMAGES_ROUTE = Route(
    provider="openrouter",
    protocol="openrouter_images",
    model="google/gemini-3.1-flash-image",
    timeout_s=5,
    candidates=2,
    use_markup_mask=True,
)
CHAT_IMAGE_ROUTE = Route(provider="openrouter", protocol="openai_chat", model="m/img", timeout_s=5)
CHAT_JSON_OR = Route(
    provider="openrouter",
    protocol="openai_chat",
    model="anthropic/claude-sonnet-5.5",
    timeout_s=5,
    response_format="json_schema",
)
CHAT_TEXT_APINEX = Route(provider="apinex", protocol="openai_chat", model="cheap", timeout_s=5)
ANTHROPIC_ROUTE = Route(
    provider="apinex", protocol="anthropic_messages", model="claude-sonnet-5.5", timeout_s=5
)
APINEX_IMAGES_ROUTE = Route(
    provider="apinex",
    protocol="openai_images",
    model="grok-imagine-2",
    timeout_s=5,
    candidates=2,
    use_markup_mask=True,
)
SCHEMA = {"type": "object", "properties": {"ok": {"type": "boolean"}}, "required": ["ok"]}

CASES = [
    Case(
        "openrouter_images",
        lambda c: OpenRouterImagesAdapter("openrouter", OPENROUTER, "or-key", c),
        "https://openrouter.test/api/v1/images",
        IMAGES_ROUTE,
        image_req(mask=b"mask-bytes"),
        {"data": [{"b64_json": B64}, {"b64_json": B64}], "usage": {"cost": 0.039}, "model": "g"},
        {"error": {"code": "content_policy_violation", "message": "no"}},
        400,
        [{"data": [{"b64_json": "%%%not-base64%%%"}]}, {"images": []}, ["x"]],
    ),
    Case(
        "openai_chat_image@openrouter",
        lambda c: OpenAIChatAdapter("openrouter", OPENROUTER, "or-key", c),
        "https://openrouter.test/api/v1/chat/completions",
        CHAT_IMAGE_ROUTE,
        image_req(),
        {
            "choices": [
                {
                    "message": {
                        "content": "",
                        "images": [{"image_url": {"url": f"data:image/png;base64,{B64}"}}],
                    },
                    "finish_reason": "stop",
                }
            ],
            "usage": {"prompt_tokens": 10, "completion_tokens": 20, "cost": 0.01},
        },
        {"choices": [{"message": {"content": None}, "finish_reason": "content_filter"}]},
        200,
        [{"choices": "nope"}, {"choices": []}],
    ),
    Case(
        "openai_chat_json@openrouter",
        lambda c: OpenAIChatAdapter("openrouter", OPENROUTER, "or-key", c),
        "https://openrouter.test/api/v1/chat/completions",
        CHAT_JSON_OR,
        GenerationRequest(
            prompt="extract", images=REFS[1:2], output="json", json_schema=SCHEMA, user_ref=USER_REF
        ),
        {
            "choices": [{"message": {"content": '{"ok": true}'}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 5, "completion_tokens": 3, "cost": 0.002},
        },
        {
            "choices": [
                {"message": {"content": None, "refusal": "I can't"}, "finish_reason": "stop"}
            ]
        },
        200,
        [{"choices": [{"message": {"content": "not json {"}}]}, {"choices": [{"message": {}}]}],
    ),
    Case(
        "openai_chat_text@apinex",
        lambda c: OpenAIChatAdapter("apinex", APINEX, "ax-key", c),
        "https://apinex.test/v1/chat/completions",
        CHAT_TEXT_APINEX,
        GenerationRequest(prompt="hello", system="be brief", output="text", user_ref=USER_REF),
        {
            "choices": [{"message": {"content": "سلام"}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 7, "completion_tokens": 2},
        },
        {"error": {"code": "content_filter"}},
        403,
        [{"choices": [{"message": {"content": "   "}}]}, {"foo": 1}],
    ),
    Case(
        "anthropic_messages@apinex",
        lambda c: AnthropicMessagesAdapter("apinex", APINEX, "ax-key", c),
        "https://apinex.test/v1/messages",
        ANTHROPIC_ROUTE,
        GenerationRequest(
            prompt="judge",
            images=REFS[1:2],
            output="json",
            json_schema=SCHEMA,
            cacheable_prefix="Constant instructions",
            user_ref=USER_REF,
        ),
        {
            "content": [{"type": "text", "text": '{"ok": false}'}],
            "stop_reason": "end_turn",
            "usage": {"input_tokens": 100, "output_tokens": 9, "cache_read_input_tokens": 50},
        },
        {"content": [], "stop_reason": "refusal"},
        200,
        [{"content": [{"type": "text", "text": "plain words"}]}, {"content": "x"}],
    ),
    Case(
        "openai_images@apinex",
        lambda c: OpenAIImagesAdapter("apinex", APINEX, "ax-key", c),
        "https://apinex.test/v1/images/edits",
        APINEX_IMAGES_ROUTE,
        image_req(mask=b"mask-bytes"),
        {"created": 1, "data": [{"b64_json": B64}, {"b64_json": B64}]},
        {"error": {"code": "content_policy_violation", "message": "no"}},
        400,
        [{"data": [{"b64_json": "%%%not-base64%%%"}]}, {"images": []}, ["x"]],
    ),
]


@pytest.fixture
def client() -> httpx.Client:
    return httpx.Client()


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_success(case: Case, client: httpx.Client) -> None:
    with respx.mock(assert_all_called=True) as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        result = case.make(client).run(case.req, case.route)
    if case.req.output == "image":
        assert result.images and all(img == PNG for img in result.images)
    elif case.req.output == "json":
        assert isinstance(result.json, dict)
    else:
        assert result.text == "سلام"
    assert result.cost is not None and result.cost_unit in ("usd", "tokens", "images")
    assert result.provider_ms is not None


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_timeout(case: Case, client: httpx.Client) -> None:
    with respx.mock() as mock:
        mock.post(case.url).mock(side_effect=httpx.ReadTimeout("slow"))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.TIMEOUT


@pytest.mark.parametrize("status", [500, 502, 503])
@pytest.mark.parametrize("case", CASES, ids=repr)
def test_server_error(case: Case, status: int, client: httpx.Client) -> None:
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(status, text="upstream down"))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.PROVIDER_5XX


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_connection_error_is_transient(case: Case, client: httpx.Client) -> None:
    with respx.mock() as mock:
        mock.post(case.url).mock(side_effect=httpx.ConnectError("reset"))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.PROVIDER_5XX


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_rate_limited_with_retry_after(case: Case, client: httpx.Client) -> None:
    with respx.mock() as mock:
        mock.post(case.url).mock(
            return_value=httpx.Response(429, headers={"Retry-After": "3"}, json={"error": {}})
        )
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.RATE_LIMITED
    assert err.value.retry_after == 3


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_content_refusal(case: Case, client: httpx.Client) -> None:
    with respx.mock() as mock:
        mock.post(case.url).mock(
            return_value=httpx.Response(case.refusal_status, json=case.refusal_body)
        )
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.CONTENT_REFUSED


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_malformed_output(case: Case, client: httpx.Client) -> None:
    for body in case.malformed_bodies:
        with respx.mock() as mock:
            mock.post(case.url).mock(return_value=httpx.Response(200, json=body))
            with pytest.raises(AdapterError) as err:
                case.make(client).run(case.req, case.route)
        assert err.value.kind is ErrorKind.MALFORMED_OUTPUT, body
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, text="<html>oops</html>"))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.MALFORMED_OUTPUT


@pytest.mark.parametrize("status", [400, 401, 404, 422])
@pytest.mark.parametrize("case", CASES, ids=repr)
def test_other_client_error_is_provider_error(
    case: Case, status: int, client: httpx.Client
) -> None:
    with respx.mock() as mock:
        mock.post(case.url).mock(
            return_value=httpx.Response(status, json={"error": {"code": "invalid_request"}})
        )
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.PROVIDER_ERROR


# ---------- request bodies ----------


def _sent(mock: respx.MockRouter) -> tuple[dict[str, object], httpx.Headers]:
    request = mock.calls.last.request
    return json.loads(request.content), request.headers


def test_images_request_body(client: httpx.Client) -> None:
    case = CASES[0]
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        result = case.make(client).run(case.req, case.route)
        body, headers = _sent(mock)
    assert body["model"] == "google/gemini-3.1-flash-image"
    assert body["n"] == 2 and body["aspect_ratio"] == "2:3"
    images = body["images"]
    assert isinstance(images, list) and len(images) == 3
    # Fixed role order of docs/03 §3.1: person, garment, detail.
    assert [base64.b64decode(str(u).split(",", 1)[1]) for u in images] == [
        b"person-bytes",
        b"garment-bytes",
        b"detail-bytes",
    ]
    assert str(images[1]).startswith("data:image/png;base64,")
    assert "mask" in body  # use_markup_mask + mask
    assert body["user"] == USER_REF
    assert headers["authorization"] == "Bearer or-key"
    assert headers["http-referer"] == "https://app.test"
    assert headers["x-title"] == "stylist"
    assert result.cost == Decimal("0.039") and result.cost_unit == "usd"


def test_images_request_without_mask_option(client: httpx.Client) -> None:
    case = CASES[0]
    route = IMAGES_ROUTE.model_copy(update={"use_markup_mask": False})
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        case.make(client).run(case.req, route)
        body, _ = _sent(mock)
    assert "mask" not in body


def test_images_without_any_image_is_a_refusal(client: httpx.Client) -> None:
    case = CASES[0]
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json={"data": []}))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.CONTENT_REFUSED


def test_chat_image_without_image_is_a_refusal(client: httpx.Client) -> None:
    case = CASES[1]
    body = {"choices": [{"message": {"content": "I would rather not"}, "finish_reason": "stop"}]}
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=body))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.CONTENT_REFUSED


def test_chat_json_request_body(client: httpx.Client) -> None:
    case = CASES[2]
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        result = case.make(client).run(case.req, case.route)
        body, _ = _sent(mock)
    fmt = body["response_format"]
    assert isinstance(fmt, dict) and fmt["type"] == "json_schema"
    assert fmt["json_schema"]["schema"] == SCHEMA
    assert "modalities" not in body
    assert result.json == {"ok": True}
    assert result.cost == Decimal("0.002") and result.cost_unit == "usd"


def test_chat_json_object_mode_puts_the_schema_in_the_system_message(
    client: httpx.Client,
) -> None:
    """M1.8: json_object routes send the schema as an instruction, not as strict decoding."""
    case = CASES[2]
    route = CHAT_JSON_OR.model_copy(update={"response_format": "json_object"})
    req = replace(case.req, system="Be careful.")
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        result = case.make(client).run(req, route)
        body, _ = _sent(mock)
    assert body["response_format"] == {"type": "json_object"}
    system = body["messages"][0]
    assert system["role"] == "system" and system["content"].startswith("Be careful.\n")
    assert json.dumps(SCHEMA, ensure_ascii=False, separators=(",", ":")) in system["content"]
    assert result.json == {"ok": True}


@pytest.mark.parametrize(
    "content",
    ['```json\n{"ok": true}\n```', '  ```JSON{"ok": true}```\n', '```\n{"ok": true}\n```'],
)
def test_chat_json_accepts_one_markdown_fence(client: httpx.Client, content: str) -> None:
    """Free APInex chat routes sometimes fence the JSON object despite json_object mode."""
    case = CASES[2]
    body = {"choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=body))
        result = case.make(client).run(case.req, case.route)
    assert result.json == {"ok": True}


@pytest.mark.parametrize(
    "content",
    [
        '```json\n{"ok": true}\n``` and more',
        'Here: ```json\n{"ok": true}\n```',
        '```json\n{"ok": true}\n```\n```json\n{"ok": false}\n```',
    ],
)
def test_chat_json_rejects_text_around_a_fence(client: httpx.Client, content: str) -> None:
    case = CASES[2]
    body = {"choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=body))
        with pytest.raises(AdapterError) as err:
            case.make(client).run(case.req, case.route)
    assert err.value.kind is ErrorKind.MALFORMED_OUTPUT


def test_chat_image_request_asks_for_image_modality(client: httpx.Client) -> None:
    case = CASES[1]
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        case.make(client).run(case.req, case.route)
        body, _ = _sent(mock)
    assert body["modalities"] == ["image", "text"]
    messages = body["messages"]
    assert isinstance(messages, list)
    parts = messages[-1]["content"]
    assert [p["type"] for p in parts] == ["text", "image_url", "image_url", "image_url"]


def test_apinex_chat_counts_tokens_when_no_cost(client: httpx.Client) -> None:
    case = CASES[3]
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        result = case.make(client).run(case.req, case.route)
        body, headers = _sent(mock)
    assert result.cost == Decimal(9) and result.cost_unit == "tokens"
    assert body["messages"][0] == {"role": "system", "content": "be brief"}
    assert headers["authorization"] == "Bearer ax-key"


def test_anthropic_request_body(client: httpx.Client) -> None:
    case = CASES[4]
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        result = case.make(client).run(case.req, case.route)
        body, headers = _sent(mock)
    assert headers["x-api-key"] == "ax-key"
    assert headers["anthropic-version"] == "2023-06-01"
    assert "authorization" not in headers
    system = body["system"]
    assert isinstance(system, list)
    assert system[0] == {
        "type": "text",
        "text": "Constant instructions",
        "cache_control": {"type": "ephemeral"},
    }
    content = body["messages"][0]["content"]
    assert content[0]["type"] == "image" and content[0]["source"]["media_type"] == "image/png"
    assert content[-1] == {"type": "text", "text": "judge"}
    assert body["metadata"] == {"user_id": USER_REF}
    assert result.json == {"ok": False}
    assert result.cost == Decimal(159) and result.cost_unit == "tokens"


def _multipart(request: httpx.Request) -> tuple[dict[str, str], list[tuple[str, str, bytes]]]:
    """Form fields and (field, content type, bytes) file parts of a multipart request."""
    raw = b"Content-Type: " + request.headers["content-type"].encode() + b"\r\n\r\n"
    msg = email.parser.BytesParser(policy=email.policy.HTTP).parsebytes(raw + request.content)
    fields: dict[str, str] = {}
    files: list[tuple[str, str, bytes]] = []
    for part in msg.iter_parts():
        name = str(part.get_param("name", header="content-disposition"))
        payload = part.get_payload(decode=True)
        assert isinstance(payload, bytes)
        if part.get_filename():
            files.append((name, part.get_content_type(), payload))
        else:
            fields[name] = payload.decode()
    return fields, files


def test_openai_images_edit_is_multipart(client: httpx.Client) -> None:
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/edits").mock(
            return_value=httpx.Response(200, json={"data": [{"b64_json": B64}]})
        )
        result = OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(
            image_req(mask=b"mask-bytes"), APINEX_IMAGES_ROUTE
        )
        request = mock.calls.last.request
        calls = mock.calls.call_count
    assert request.headers["content-type"].startswith("multipart/form-data; boundary=")
    assert request.headers["authorization"] == "Bearer ax-key"
    fields, files = _multipart(request)
    assert fields["model"] == "grok-imagine-2"
    # APInex refuses n > 1: two candidates are two requests of one image each.
    assert calls == 2
    assert fields["n"] == "1" and fields["aspect_ratio"] == "2:3"
    assert fields["size"] == "1024x1536"  # a native portrait answer (ADR 0063)
    assert fields["response_format"] == "b64_json" and fields["user"] == USER_REF
    # One `image` part per reference, in the fixed role order of docs/03 §3.1, then the mask.
    assert files == [
        ("image", "image/jpeg", b"person-bytes"),
        ("image", "image/png", b"garment-bytes"),
        ("image", "image/jpeg", b"detail-bytes"),
        ("mask", "image/png", b"mask-bytes"),
    ]
    # No usage field in this API: the cost is the image count, never a guessed price.
    assert result.cost == Decimal(2) and result.cost_unit == "images"
    assert result.provider_model == "grok-imagine-2"


def test_openai_images_mask_only_with_the_route_option(client: httpx.Client) -> None:
    route = APINEX_IMAGES_ROUTE.model_copy(update={"use_markup_mask": False})
    req = GenerationRequest(prompt="p", images=REFS[1:2], user_ref=USER_REF, mask=b"m")
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/edits").mock(
            return_value=httpx.Response(200, json={"data": [{"b64_json": B64}]})
        )
        OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(req, route)
        _, files = _multipart(mock.calls.last.request)
    assert files == [("image", "image/png", b"garment-bytes")]


def test_openai_images_without_references_generates(client: httpx.Client) -> None:
    req = GenerationRequest(prompt="a studio backdrop", user_ref=USER_REF, mask=b"m")
    with respx.mock() as mock:
        gen = mock.post("https://apinex.test/v1/images/generations").mock(
            return_value=httpx.Response(200, json={"data": [{"b64_json": B64}]})
        )
        result = OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(
            req, APINEX_IMAGES_ROUTE
        )
        body, _ = _sent(mock)
    assert gen.called
    assert "image" not in body and "mask" not in body
    assert result.images == (PNG, PNG)  # candidates=2


def test_openai_images_candidates_vary_the_seed(client: httpx.Client) -> None:
    req = GenerationRequest(prompt="p", user_ref=USER_REF, seed=40)
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/generations").mock(
            return_value=httpx.Response(200, json={"data": [{"b64_json": B64}]})
        )
        OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(req, APINEX_IMAGES_ROUTE)
        seeds = [json.loads(c.request.content)["seed"] for c in mock.calls]
    assert sorted(seeds) == [40, 41]  # sent at the same time


def test_openai_images_keeps_the_candidates_that_came_back(client: httpx.Client) -> None:
    req = GenerationRequest(prompt="p", user_ref=USER_REF)
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/generations").mock(
            side_effect=[
                httpx.Response(200, json={"data": [{"b64_json": B64}]}),
                httpx.Response(502, text="Error code: 502"),
            ]
        )
        result = OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(
            req, APINEX_IMAGES_ROUTE
        )
    assert result.images == (PNG,) and result.cost == Decimal(1)


def test_openai_images_first_failure_is_raised(client: httpx.Client) -> None:
    req = GenerationRequest(prompt="p", user_ref=USER_REF)
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/generations").mock(
            return_value=httpx.Response(502, text="Error code: 502")
        )
        with pytest.raises(AdapterError) as err:
            OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(req, APINEX_IMAGES_ROUTE)
        calls = mock.calls.call_count
    assert err.value.kind is ErrorKind.PROVIDER_5XX
    assert calls == 2  # both candidates were asked, none came back


def test_openai_images_rejects_text_output(client: httpx.Client) -> None:
    req = GenerationRequest(prompt="p", output="text", user_ref=USER_REF)
    with pytest.raises(AdapterError) as err:
        OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(req, APINEX_IMAGES_ROUTE)
    assert err.value.kind is ErrorKind.PROVIDER_ERROR


@pytest.mark.parametrize("case", CASES, ids=repr)
def test_no_shop_or_user_identifier_is_sent(case: Case, client: httpx.Client) -> None:
    """docs/03 §1.4: only the hashed job id leaves the platform."""
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        case.make(client).run(case.req, case.route)
        raw = mock.calls.last.request.content.decode()
    for forbidden in ("shopId", "shop_id", "userId", "phone"):
        assert forbidden not in raw
    assert USER_REF in raw


# ---------- seed (tools/benchmark, Decision Q109) ----------


@pytest.mark.parametrize("index", [0, 1], ids=["images", "chat"])
def test_seed_is_sent_only_when_set(index: int, client: httpx.Client) -> None:
    case = CASES[index]
    seeded = dataclasses.replace(case.req, seed=42)
    with respx.mock() as mock:
        mock.post(case.url).mock(return_value=httpx.Response(200, json=case.ok_body))
        case.make(client).run(seeded, case.route)
        with_seed, _ = _sent(mock)
        case.make(client).run(case.req, case.route)
        without, _ = _sent(mock)
    assert with_seed["seed"] == 42
    assert "seed" not in without


def test_openai_images_names_the_c2pa_signer(client: httpx.Client) -> None:
    # APInex answered some grok-imagine-2 requests with OpenAI images (Holiday run, 2026-12-13).
    signed = PNG + b"c2pa.claim.v2 OpenAI Media Service API"
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/generations").mock(
            return_value=httpx.Response(
                200, json={"data": [{"b64_json": base64.b64encode(signed).decode()}]}
            )
        )
        result = OpenAIImagesAdapter("apinex", APINEX, "ax-key", client).run(
            GenerationRequest(prompt="p", user_ref=USER_REF), APINEX_IMAGES_ROUTE
        )
    assert result.provider_model.endswith(" [c2pa:openai]")


def test_c2pa_signer() -> None:
    from ai_worker.router.adapters.openai_images import c2pa_signer

    assert c2pa_signer(PNG) is None
    assert c2pa_signer(b"..c2pa..Google LLC..") == "google"
    assert c2pa_signer(b"..c2pa..") == "unknown"


def test_openai_images_json_image_is_a_data_uri_in_the_body(client: httpx.Client) -> None:
    """ADR 0084: with `json_image` the one composed photo goes inside the JSON body."""
    route = Route(
        provider="apinex",
        protocol="openai_images",
        model="flare",
        compose_refs=True,
        json_image=True,
    )
    with respx.mock() as mock:
        mock.post("https://apinex.test/v1/images/edits").mock(
            return_value=httpx.Response(200, json={"data": [{"b64_json": B64}]})
        )
        adapter = OpenAIImagesAdapter("apinex", APINEX, "ax-key", client)
        result = adapter.run(GenerationRequest(prompt="p", images=REFS[1:2]), route)
        request = mock.calls.last.request
        assert request.headers["content-type"] == "application/json"
        body = json.loads(request.content)
        # Several images do not fit the documented single field: multipart as before.
        adapter.run(GenerationRequest(prompt="p", images=REFS[:2]), route)
        second = mock.calls.last.request
    assert body["image"] == "data:image/png;base64," + base64.b64encode(b"garment-bytes").decode()
    assert body["model"] == "flare" and body["size"] == "1024x1536"
    assert result.signers == ()
    assert second.headers["content-type"].startswith("multipart/form-data")
    with pytest.raises(ValueError, match="json_image needs compose_refs"):
        Route(provider="apinex", protocol="openai_images", model="flare", json_image=True)
