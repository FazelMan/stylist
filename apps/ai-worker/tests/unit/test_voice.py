"""Voice search (ADR 0086): recordings are read once and never kept, and the recognizer process is
restarted after a failure. The real models are not needed: a small script stands in for them."""

import io
import json
import wave
from pathlib import Path

import pytest

from ai_worker.router.speech import (
    FakeRecognizer,
    SpeechError,
    SpeechMissingError,
    TinyAsrRecognizer,
    Transcript,
    clean,
    recognizer_from,
)
from ai_worker.voice import VoiceQuery, drain, handle_voice, pcm_of


def wav(pcm: bytes = b"\x01\x02" * 8000, rate: int = 16_000, channels: int = 1) -> bytes:
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return out.getvalue()


class Repo:
    def __init__(self, waiting: list[VoiceQuery] | None = None) -> None:
        self.waiting = waiting or []
        self.done: dict[str, Transcript] = {}
        self.failed: dict[str, str] = {}
        self.swept = 0

    def claim(self) -> VoiceQuery | None:
        return self.waiting.pop(0) if self.waiting else None

    def finish(self, query_id: str, result: Transcript) -> None:
        self.done[query_id] = result

    def fail(self, query_id: str, code: str) -> None:
        self.failed[query_id] = code

    def delete_expired(self) -> None:
        self.swept += 1


class Broken:
    model_id = "broken"

    def transcribe(self, pcm16: bytes) -> Transcript:
        raise SpeechError("no answer")

    def close(self) -> None: ...


def test_every_waiting_recording_gets_an_answer(capsys: pytest.CaptureFixture[str]) -> None:
    repo = Repo(
        [
            VoiceQuery("a", wav()),
            VoiceQuery("silent", wav(b"\0\0" * 8000)),
            VoiceQuery("junk", b"not a recording"),
            VoiceQuery("rate", wav(rate=44_100)),
            VoiceQuery("stereo", wav(channels=2)),
        ]
    )
    drain(repo, FakeRecognizer())
    assert repo.done == {"a": Transcript("مانتو", "fa")}
    assert repo.failed == {
        "silent": "VOICE_NO_SPEECH",
        "junk": "VOICE_AUDIO_INVALID",
        "rate": "VOICE_AUDIO_INVALID",
        "stereo": "VOICE_AUDIO_INVALID",
    }
    assert repo.swept == 1
    assert "مانتو" not in capsys.readouterr().out  # what was said is never logged


def test_a_failing_recognizer_fails_only_that_recording() -> None:
    repo = Repo()
    assert handle_voice(VoiceQuery("a", wav()), repo, Broken()) == "error"
    assert repo.failed == {"a": "VOICE_SEARCH_FAILED"}


def test_pcm_of_returns_the_samples() -> None:
    assert pcm_of(wav(b"\x01\x02\x03\x04")) == b"\x01\x02\x03\x04"


@pytest.mark.parametrize(
    ("heard", "query"),
    [
        ("Black oversized hoodie.", "Black oversized hoodie"),
        ("کاپشن بچگانه،", "کاپشن بچگانه"),
        ("سلام، مانتو؟!", "سلام مانتو"),
        ("t-shirt 1.5  size  L", "t-shirt 1.5 size L"),
        ("...", ""),
        ("x" * 300, "x" * 200),
    ],
)
def test_clean(heard: str, query: str) -> None:
    assert clean(heard) == query


SERVER = """
import json, sys
print(json.dumps({"ready": True}), flush=True)
while head := sys.stdin.buffer.read(4):
    pcm = sys.stdin.buffer.read(int.from_bytes(head, "little"))
    if pcm == b"die!":
        sys.exit(1)
    if pcm == b"bad!":
        print("{}", flush=True)
        continue
    print(json.dumps({"text": f"{len(pcm)} bytes.", "language": "en"}), flush=True)
"""


@pytest.mark.parametrize("breaks", [b"die!", b"bad!"])
def test_the_process_is_restarted_after_a_failure(tmp_path: Path, breaks: bytes) -> None:
    server = tmp_path / "server.py"
    server.write_text(SERVER)
    r = TinyAsrRecognizer(tmp_path, server)
    try:
        big = b"\x01" * 400_000  # more than a pipe holds at once
        assert r.transcribe(big) == Transcript("400000 bytes", "en")
        with pytest.raises(SpeechError):
            r.transcribe(breaks)
        assert r.transcribe(b"\x01" * 8) == Transcript("8 bytes", "en")
    finally:
        r.close()


def test_the_process_gets_none_of_the_workers_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("APINEX_API_KEY", "secret")
    server = tmp_path / "server.py"
    server.write_text(
        "import json, os, sys\n"
        'print(json.dumps({"ready": True}), flush=True)\n'
        "sys.stdin.buffer.read(5)\n"
        'print(json.dumps({"text": " ".join(os.environ), "language": None}), flush=True)\n'
    )
    r = TinyAsrRecognizer(tmp_path, server)
    try:
        assert "APINEX_API_KEY" not in r.transcribe(b"x").text
    finally:
        r.close()


def test_backends(tmp_path: Path) -> None:
    assert recognizer_from(tmp_path, "off", True) is None
    assert isinstance(recognizer_from(tmp_path, "fake", False), FakeRecognizer)
    assert isinstance(recognizer_from(tmp_path, "auto", True), FakeRecognizer)
    assert recognizer_from(tmp_path, "auto", False) is None
    with pytest.raises(SpeechMissingError):
        recognizer_from(tmp_path, "tinyasr", True)


def test_the_models_are_pinned_with_their_license() -> None:
    import yaml

    root = Path(__file__).resolve().parents[2]
    spec = yaml.safe_load((root / "config" / "local_models.yaml").read_text())["models"]["tinyasr"]
    assert spec["license"].startswith("GPL-3.0-or-later")
    assert f"REV={spec['revision']}" in (root / "tinyasr" / "build.sh").read_text()
    assert json.dumps(spec["files"]).count("sha256") == 4
