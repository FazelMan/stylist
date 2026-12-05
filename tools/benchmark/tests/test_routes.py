"""--routes: all, an explicit list, unknown routes, research routes only with --research."""

import pytest
from ai_worker.router import load_router_config

from benchmark.routes import ResearchNotAllowed, RouteError, resolve_routes

CONFIG = load_router_config()


def test_all_is_the_routing_yaml_list() -> None:
    routes = resolve_routes("all", "garment_on_model", CONFIG, research=False)
    assert routes == list(CONFIG.routing.capabilities["garment_on_model"])


def test_explicit_route_takes_options_from_routing_yaml() -> None:
    [route] = resolve_routes(
        "openrouter:openai/gpt-image-2.6", "garment_on_model", CONFIG, research=False
    )
    assert route.protocol == "openrouter_images" and route.use_markup_mask


def test_explicit_route_outside_routing_yaml_gets_a_protocol() -> None:
    routes = resolve_routes(
        "openrouter:bytedance/seedream-x, apinex:claude-sonnet-5.5",
        "garment_on_model",
        CONFIG,
        research=False,
    )
    assert [(r.provider, r.protocol, r.model) for r in routes] == [
        ("openrouter", "openrouter_images", "bytedance/seedream-x"),
        ("apinex", "openai_chat", "claude-sonnet-5.5"),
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
