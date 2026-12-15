"""--routes: all, an explicit list, unknown routes, research routes only with --research."""

import pytest
from ai_worker.router import load_router_config

from benchmark.routes import ResearchNotAllowed, RouteError, resolve_routes

CONFIG = load_router_config()


def test_all_is_the_routing_yaml_list() -> None:
    routes = resolve_routes("all", "garment_on_model", CONFIG, research=False)
    listed = list(CONFIG.routing.capabilities["garment_on_model"])
    # The third round repeats the first route (ADR 0063): measured and paid for once.
    assert listed[2] == listed[0] and routes == listed[:2]


def test_explicit_route_takes_options_from_routing_yaml() -> None:
    [route] = resolve_routes(
        "apinex:free/grok-imagine-2", "garment_on_model", CONFIG, research=False
    )
    assert route.protocol == "openai_images" and route.compose_refs and route.timeout_s == 180


def test_compose_refs_applies_to_routes_outside_routing_yaml_only() -> None:
    routes = resolve_routes(
        "apinex:seedream-5, apinex:free/grok-imagine-2",
        "garment_on_model",
        CONFIG,
        research=False,
        compose_refs=True,
    )
    assert [(r.model, r.compose_refs) for r in routes] == [
        ("seedream-5", True),
        ("free/grok-imagine-2", True),
    ]
    [plain] = resolve_routes("apinex:seedream-5", "garment_on_model", CONFIG, research=False)
    assert not plain.compose_refs
    [text] = resolve_routes(
        "apinex:x", "attribute_extraction", CONFIG, research=False, compose_refs=True
    )
    assert not text.compose_refs


def test_explicit_route_outside_routing_yaml_gets_a_protocol() -> None:
    routes = resolve_routes(
        "openrouter:bytedance/seedream-x, apinex:grok-imagine-2",
        "garment_on_model",
        CONFIG,
        research=False,
    )
    assert [(r.provider, r.protocol, r.model) for r in routes] == [
        ("openrouter", "openrouter_images", "bytedance/seedream-x"),
        ("apinex", "openai_images", "grok-imagine-2"),
    ]


def test_text_capability_uses_chat() -> None:
    [route] = resolve_routes("openrouter:x/y", "attribute_extraction", CONFIG, research=False)
    assert route.protocol == "openai_chat"


@pytest.mark.parametrize("spec", ["nobody:x", "openrouter", "openrouter:", ""])
def test_bad_routes(spec: str) -> None:
    with pytest.raises(RouteError):
        resolve_routes(spec, "garment_on_model", CONFIG, research=False)


def test_unknown_capability() -> None:
    with pytest.raises(RouteError):
        resolve_routes("all", "nope", CONFIG, research=False)


def test_research_needs_the_flag() -> None:
    with pytest.raises(ResearchNotAllowed):
        resolve_routes("research:catvton", "garment_on_model", CONFIG, research=False)
    [route] = resolve_routes("research:catvton", "garment_on_model", CONFIG, research=True)
    assert route.provider == "research" and route.model == "catvton"


def test_unknown_research_adapter() -> None:
    with pytest.raises(RouteError):
        resolve_routes("research:nope", "garment_on_model", CONFIG, research=True)
