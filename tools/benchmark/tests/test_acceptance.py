"""P0.1 acceptance: a full run over 20 samples without error; the report opens offline."""

import csv
import re
from html.parser import HTMLParser
from pathlib import Path

from ai_worker.router import load_router_config

from benchmark.__main__ import EXIT_OK, main

ROUTES = load_router_config().routing.capabilities["garment_on_model"]
RUN_ERRORS = {"PROVIDER_ERROR", "TIMEOUT", "PROVIDER_5XX", "MALFORMED_OUTPUT", "RATE_LIMITED"}


class _Refs(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.refs: list[str] = []
        self.tags: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.tags.add(tag)
        for name, value in attrs:
            if name in ("src", "href", "srcset", "action", "poster", "data") and value:
                self.refs.append(value)


def test_full_run_over_20_samples(sample20: Path, tmp_path: Path) -> None:
    out = tmp_path / "run"
    code = main(
        [
            "run",
            "--manifest",
            str(sample20),
            "--capability",
            "garment_on_model",
            "--routes",
            "all",
            "--seeds",
            "1",
            "--out",
            str(out),
        ]
    )
    assert code == EXIT_OK

    with (out / "results.csv").open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) == 20 * len({r.key for r in ROUTES})
    assert len({r["case_id"] for r in rows}) == 20
    assert not [r for r in rows if r["status"] in RUN_ERRORS]
    assert all(r["status"] == "OK" for r in rows)
    for column in (
        "case_id",
        "route",
        "adapter",
        "seed",
        "run_ms",
        "cost",
        "cost_unit",
        "qc_verdict",
        "accepted",
        "prompt_version",
        "router_config_version",
        "qc_config_version",
        "qc_output_valid_verdict",
        "qc_color_delta_e_score",
    ):
        assert column in rows[0], column
    assert all(r["accepted"] in ("true", "false") for r in rows)
    for r in rows:
        assert (out / r["output"]).is_file()

    html = (out / "report.html").read_text(encoding="utf-8")
    parser = _Refs()
    parser.feed(html)
    assert "script" not in parser.tags and "link" not in parser.tags
    assert parser.refs, "report shows the images"
    for ref in parser.refs:
        assert not re.match(r"^([a-z][a-z0-9+.-]*:|//)", ref, re.I), ref
        assert (out / ref).is_file(), ref
    # No external resource anywhere (CSS url(), @import, fonts).
    assert not re.search(r"https?://|url\(\s*['\"]?//|@import", html)
