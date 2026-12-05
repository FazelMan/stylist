"""Report summaries: per route (acceptance, refusals on person photos, cost) and per tag."""

from decimal import Decimal

from ai_worker.router import Route

from benchmark.report import RESEARCH_LABEL, by_tag, summarise, write_html
from benchmark.runner import ResultRow

ROUTE = Route(provider="openrouter", protocol="openrouter_images", model="m/one")


def row(
    case: str,
    status: str = "OK",
    verdict: str | None = "PASS",
    *,
    person: bool = False,
    tags: list[str] | None = None,
    cost: str | None = "0.04",
    research: bool = False,
    route: Route = ROUTE,
) -> ResultRow:
    return ResultRow(
        case_id=case,
        tags=tags or [],
        has_person=person,
        capability="garment_on_model",
        route=route,
        adapter="a",
        research=research,
        seed=1,
        status=status,
        router_config_version="r",
        qc_config_version="q",
        qc_verdict=verdict if status == "OK" else None,
        cost=Decimal(cost) if cost and status == "OK" else None,
        cost_unit="usd" if cost and status == "OK" else None,
        run_ms=100,
    )


def test_route_summary() -> None:
    rows = [
        row("a", person=True),
        row("b", "CONTENT_REFUSED", person=True),
        row("c", "CONTENT_REFUSED"),
        row("d", verdict="BORDERLINE"),
        row("e", verdict="FAIL"),
        row("f", "INPUT_QUALITY_LOW", person=True),
    ]
    [s] = summarise(rows)
    assert s.rows == 6 and s.ok == 3
    assert s.accepted.endswith("(1/6)")
    assert (s.borderline, s.qc_fail) == (1, 1)
    assert s.errors == {"CONTENT_REFUSED": 2, "INPUT_QUALITY_LOW": 1}
    # Refusals among calls with a real person's photo: b of a, b (f never reached a provider).
    assert s.refused_on_person == "50٪ (1/2)"
    assert s.cost == "0.12 usd" and s.mean_run_ms == "100"


def test_tag_table() -> None:
    rows = [row("a", tags=["WIDE_LEG"]), row("b", verdict="FAIL", tags=["WIDE_LEG", "BLACK"])]
    tags, routes, cells = by_tag(rows)
    assert tags == ["BLACK", "WIDE_LEG"]
    assert cells[("WIDE_LEG", routes[0])] == "50٪ (1/2)"
    assert cells[("BLACK", routes[0])] == "0٪ (0/1)"


def test_research_rows_are_labelled(tmp_path) -> None:  # type: ignore[no-untyped-def]
    research = Route(provider="research", model="catvton")
    path = tmp_path / "report.html"
    write_html(
        [row("a", research=True, route=research)],
        path,
        {
            "capability": "garment_on_model",
            "cases": 1,
            "seeds": 1,
            "fake": True,
            "router_version": "r",
            "qc_version": "q",
            "started": "t",
        },
    )
    html = path.read_text(encoding="utf-8")
    assert RESEARCH_LABEL in html and 'class="research"' in html
