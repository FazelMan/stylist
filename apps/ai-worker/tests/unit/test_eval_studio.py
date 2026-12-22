"""The studio EvalRun script never spends past the owner's cap, nor into a dead connection."""

import importlib.util
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[2] / "scripts" / "eval_studio.py"
_spec = importlib.util.spec_from_file_location("eval_studio", SCRIPT)
assert _spec and _spec.loader
eval_studio = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(eval_studio)


def ledger(tmp_path: Path, cap: int):  # type: ignore[no-untyped-def]
    path = tmp_path / "budget"
    path.write_text("2026-12-20T00:00:00Z\told\tnano-banana-3\t177\tearlier spending\n")
    return eval_studio.Ledger(path, cap)


def test_the_worst_case_is_written_before_the_call_and_the_cap_holds(tmp_path: Path) -> None:
    book = ledger(tmp_path, 183)
    for _ in range(2):
        book.reserve("d1", "nano-banana-3")
        book.answered()
    assert book.spent() == 183
    with pytest.raises(eval_studio.StopRunError, match="CAP_REACHED"):
        book.reserve("d2", "nano-banana-3")
    assert book.spent() == 183


def test_two_unanswered_requests_stop_the_run(tmp_path: Path) -> None:
    book = ledger(tmp_path, 249)
    book.reserve("d1", "nano-banana-3")
    book.reserve("d1", "nano-banana-3")
    with pytest.raises(eval_studio.StopRunError, match="PROVIDER_OUTAGE"):
        book.reserve("d1", "gpt-image-2.6-flare")
    assert book.spent() == 183


def test_an_unpriced_model_is_never_called(tmp_path: Path) -> None:
    with pytest.raises(KeyError):
        ledger(tmp_path, 249).reserve("d1", "some-new-model")
