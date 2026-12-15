"""--routes (docs/05 §4): `all` (the capability's routes in routing.yaml) or a comma list of
`provider:model`. A route also in routing.yaml keeps its protocol and options; any other gets the
provider's first image protocol (image capabilities) or openai_chat (text ones). `research:<name>`
routes run only with --research and never exist in ai-worker (docs/03 §5)."""

from ai_worker.router import Route, RouterConfig

from benchmark.research import RESEARCH_ADAPTERS

RESEARCH = "research"
# Capabilities whose output is text or JSON (docs/03 §1.2); the others make images.
TEXT_CAPABILITIES = frozenset({"attribute_extraction", "realism_vlm_judge", "qc_vlm_judge"})
_IMAGE_PROTOCOLS = ("openrouter_images", "openai_images", "openai_chat")


class RouteError(Exception):
    pass


class ResearchNotAllowed(RouteError):  # noqa: N818 - mirrors the --research flag
    pass


def _protocol(config: RouterConfig, provider: str, capability: str) -> str:
    protocols = config.providers[provider].protocols
    wanted = ("openai_chat",) if capability in TEXT_CAPABILITIES else _IMAGE_PROTOCOLS
    for protocol in wanted:
        if protocol in protocols:
            return protocol
    raise RouteError(f"{provider} has no protocol for {capability}")


def resolve_routes(
    spec: str,
    capability: str,
    config: RouterConfig,
    *,
    research: bool,
    compose_refs: bool = False,
) -> list[Route]:
    """`compose_refs` (--compose-refs) sends the references as one collage on the routes that are
    not in routing.yaml (a route in routing.yaml keeps its own options): P0.3 candidates on APInex,
    whose models see only the first image."""
    configured = config.routing.capabilities.get(capability)
    if configured is None:
        raise RouteError(f"unknown capability {capability}")
    if spec.strip() == "all":
        # A route listed twice (another round, ADR 0063) is measured and paid for once.
        first: dict[str, Route] = {}
        for route in configured:
            first.setdefault(route.key, route)
        return list(first.values())
    items = [s.strip() for s in spec.split(",") if s.strip()]
    if not items:
        raise RouteError("no route given")
    routes: list[Route] = []
    for item in items:
        provider, _, model = item.partition(":")
        if not provider or not model:
            raise RouteError(f"route {item!r} is not provider:model")
        if provider == RESEARCH:
            if not research:
                raise ResearchNotAllowed(f"{item} needs --research")
            if model not in RESEARCH_ADAPTERS:
                raise RouteError(f"unknown research adapter {model}")
            routes.append(Route(provider=RESEARCH, model=model, timeout_s=600))
            continue
        if provider not in config.providers:
            raise RouteError(f"unknown provider {provider}")
        known = next((r for r in configured if r.provider == provider and r.model == model), None)
        routes.append(
            known
            or Route(
                provider=provider,
                protocol=_protocol(config, provider, capability),
                model=model,
                compose_refs=compose_refs and capability not in TEXT_CAPABILITIES,
            )
        )
    return routes
