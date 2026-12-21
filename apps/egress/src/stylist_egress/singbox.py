"""sing-box config of the egress service (ADR 0075).

One process runs every member: the shared mixed inbound (HTTPS_PROXY of the app) goes to the
`auto` selector; each member also has its own loopback probe inbound, so it can be checked while
another one carries the traffic. The selector is switched through the Clash API on loopback.
"""

from dataclasses import dataclass
from typing import Any, Literal

PROBE_BASE_PORT = 21000
CLASH_ADDR = "127.0.0.1:9090"
DIRECT = "direct"
SELECTOR = "auto"


@dataclass(frozen=True)
class Member:
    id: str
    name: str
    revision: int
    auto_enabled: bool
    kind: Literal["outbound", "endpoint"]
    config: dict[str, Any]

    @property
    def tag(self) -> str:
        return f"p-{self.id}"


def tag_of(proxy_id: str | None) -> str:
    return DIRECT if proxy_id is None else f"p-{proxy_id}"


def probe_port(index: int) -> int:
    return PROBE_BASE_PORT + index


def _dns(servers: list[str]) -> dict[str, Any] | None:
    if not servers:
        return None
    entries = []
    for i, server in enumerate(servers):
        host, _, port = server.partition(":")
        entries.append(
            {"type": "udp", "tag": f"dns-{i}", "server": host, "server_port": int(port or 53)}
        )
    return {"servers": entries, "final": "dns-0", "strategy": "prefer_ipv4"}


def render(
    members: list[Member],
    *,
    selected: str | None,
    dns_servers: list[str],
    clash_secret: str,
    listen_port: int = 8888,
) -> dict[str, Any]:
    """The whole config. `selected` is a member id (None = direct) and becomes the default."""
    tags = [m.tag for m in members]
    default = tag_of(selected) if selected is None or tag_of(selected) in tags else DIRECT
    outbounds: list[dict[str, Any]] = [
        {
            "type": "selector",
            "tag": SELECTOR,
            "outbounds": [DIRECT, *tags],
            "default": default,
            "interrupt_exist_connections": True,
        },
        {"type": "direct", "tag": DIRECT},
    ]
    endpoints: list[dict[str, Any]] = []
    inbounds: list[dict[str, Any]] = [
        {"type": "mixed", "tag": "in", "listen": "0.0.0.0", "listen_port": listen_port}  # noqa: S104
    ]
    rules: list[dict[str, Any]] = []
    for i, m in enumerate(members):
        item = {**m.config, "tag": m.tag}
        (endpoints if m.kind == "endpoint" else outbounds).append(item)
        probe = f"probe-{i}"
        inbounds.append(
            {"type": "mixed", "tag": probe, "listen": "127.0.0.1", "listen_port": probe_port(i)}
        )
        rules.append({"inbound": [probe], "outbound": m.tag})
    route: dict[str, Any] = {"rules": rules, "final": SELECTOR}
    config: dict[str, Any] = {
        "log": {"level": "warn", "timestamp": True},
        "inbounds": inbounds,
        "outbounds": outbounds,
        "route": route,
        "experimental": {"clash_api": {"external_controller": CLASH_ADDR, "secret": clash_secret}},
    }
    if endpoints:
        config["endpoints"] = endpoints
    dns = _dns(dns_servers)
    if dns:
        config["dns"] = dns
        route["default_domain_resolver"] = "dns-0"
    return config
