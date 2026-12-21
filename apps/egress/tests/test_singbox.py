"""ADR 0075: sing-box config of the egress service (made-up members, no server is dialled)."""

from stylist_egress.singbox import DIRECT, Member, probe_port, render

SOCKS = Member(
    "a1",
    "one",
    1,
    True,
    "outbound",
    {"type": "socks", "server": "proxy.example.com", "server_port": 1080, "version": "5"},
)
WG = Member(
    "w2",
    "two",
    3,
    False,
    "endpoint",
    {"type": "wireguard", "address": ["10.8.0.2/32"], "private_key": "k", "peers": []},
)


def test_every_member_has_a_probe_inbound_and_joins_the_selector() -> None:
    config = render([SOCKS, WG], selected="w2", dns_servers=[], clash_secret="s")
    inbounds = {i["tag"]: i for i in config["inbounds"]}
    assert inbounds["in"]["listen_port"] == 8888
    assert inbounds["probe-0"] == {
        "type": "mixed",
        "tag": "probe-0",
        "listen": "127.0.0.1",
        "listen_port": probe_port(0),
    }
    selector = config["outbounds"][0]
    assert selector["outbounds"] == [DIRECT, "p-a1", "p-w2"]
    assert selector["default"] == "p-w2"
    assert config["endpoints"] == [{**WG.config, "tag": "p-w2"}]
    assert {"inbound": ["probe-1"], "outbound": "p-w2"} in config["route"]["rules"]
    assert config["route"]["final"] == "auto"
    assert config["experimental"]["clash_api"]["external_controller"] == "127.0.0.1:9090"
    assert "dns" not in config


def test_unknown_selection_falls_back_to_direct_and_dns_is_rendered() -> None:
    config = render(
        [SOCKS], selected="gone", dns_servers=["1.1.1.1", "9.9.9.9:5353"], clash_secret="s"
    )
    assert config["outbounds"][0]["default"] == DIRECT
    assert config["dns"]["servers"][1] == {
        "type": "udp",
        "tag": "dns-1",
        "server": "9.9.9.9",
        "server_port": 5353,
    }
    assert config["route"]["default_domain_resolver"] == "dns-0"
    assert "endpoints" not in config


def test_sing_box_complaints_lose_colour_and_level() -> None:
    from stylist_egress.runner import _NOISE

    line = "\x1b[31mFATAL\x1b[0m[0000] initialize outbound[2]: unknown method: x"
    assert _NOISE.sub("", _NOISE.sub("", line)) == "initialize outbound[2]: unknown method: x"
