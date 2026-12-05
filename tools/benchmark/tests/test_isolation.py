"""Research adapters never reach ai-worker (docs/03 §5): no reference in its code or config, and
ai-worker never imports this tool."""

import re
from pathlib import Path

WORKER = Path(__file__).resolve().parents[3] / "apps" / "ai-worker"


def test_worker_has_no_research_adapter() -> None:
    pattern = re.compile(
        r"catvton|idm-vton|ootdiffusion|stableviton|\bresearch\b|(import|from) benchmark\b", re.I
    )
    offenders = []
    for path in [*(WORKER / "src").rglob("*.py"), *(WORKER / "config").rglob("*")]:
        if path.is_file() and pattern.search(path.read_text(encoding="utf-8", errors="ignore")):
            offenders.append(str(path.relative_to(WORKER)))
    assert offenders == []


def test_worker_does_not_depend_on_the_tool() -> None:
    pyproject = (WORKER / "pyproject.toml").read_text(encoding="utf-8")
    assert "benchmark" not in pyproject
