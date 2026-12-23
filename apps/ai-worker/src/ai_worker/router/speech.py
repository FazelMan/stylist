"""Speech to text for voice search (ADR 0086), Persian and English.

Every model call of the worker goes through `ai_worker.router` (CLAUDE.md rule 1). tinyasr runs on
CPU in a process of its own (`apps/ai-worker/tinyasr/server.py`, GPL-3.0-or-later): this module only
writes audio to its stdin and reads a line of JSON back. No provider, no network. Tests and
development without the files use `FakeRecognizer`.
"""

import json
import os
import re
import select
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Any, Literal, Protocol, cast

from pydantic import BaseModel, ValidationError

TINYASR_MODEL_ID = "tinyasr@39021c5"
FAKE_MODEL_ID = "fake-recognizer-1"
SAMPLE_RATE = 16_000
SERVER = Path(__file__).resolve().parents[3] / "tinyasr" / "server.py"
MODEL_FILES = ("fa.tzf.gz", "en-fa.tzf.gz", "tinylid.bin.gz", "silero_vad.onnx.gz")
# [پیکربندی] Loading takes about a second; one recording far less than its own length.
START_SECONDS = 60.0
ANSWER_SECONDS = 15.0
# Longest query of the search box (searchQuerySchema).
MAX_TEXT = 200


@dataclass(frozen=True)
class Transcript:
    text: str  # '' = no speech heard
    language: Literal["fa", "en"] | None


class SpeechError(Exception):
    """The recognizer did not answer; the next recording starts a new process."""


class SpeechMissingError(Exception):
    """SPEECH_BACKEND=tinyasr without its files."""


class Recognizer(Protocol):
    model_id: str

    def transcribe(self, pcm16: bytes) -> Transcript: ...
    def close(self) -> None: ...


def clean(text: str) -> str:
    """The text as a search query: one line, without the sentence marks the model adds. A mark
    inside a word or number (t-shirt, 1.5) stays."""
    text = re.sub(r"[.,،؛;:!?؟…]+(?=\s|$)", " ", text)
    return re.sub(r"\s+", " ", text).strip()[:MAX_TEXT].strip()


class FakeRecognizer:
    """Tests: any recording with a sound in it says «مانتو»; silence says nothing."""

    model_id = FAKE_MODEL_ID

    def transcribe(self, pcm16: bytes) -> Transcript:
        return Transcript("مانتو", "fa") if any(pcm16) else Transcript("", None)

    def close(self) -> None: ...


class _Answer(BaseModel):
    text: str
    language: Literal["fa", "en"] | None


class TinyAsrRecognizer:
    model_id = TINYASR_MODEL_ID

    def __init__(self, directory: Path, server: Path = SERVER) -> None:
        self._command = [sys.executable, "-I", str(server), str(directory)]
        self._proc: subprocess.Popen[bytes] | None = None
        self._start()

    def _start(self) -> subprocess.Popen[bytes]:
        # None of the worker's secrets reach this process.
        env = {k: os.environ[k] for k in ("PATH", "LANG", "TMPDIR") if k in os.environ}
        proc = subprocess.Popen(  # noqa: S603 - fixed interpreter and our own script
            self._command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env, bufsize=0
        )
        self._proc = proc
        if self._line(proc, START_SECONDS) != {"ready": True}:
            self.close()
            raise SpeechError("no ready line")
        return proc

    def _line(self, proc: subprocess.Popen[bytes], seconds: float) -> Any:
        out = cast(IO[bytes], proc.stdout)
        fd, data, deadline = out.fileno(), b"", time.monotonic() + seconds
        while not data.endswith(b"\n"):
            left = deadline - time.monotonic()
            chunk = b""
            if left > 0 and select.select([fd], [], [], left)[0]:
                chunk = os.read(fd, 65536)
            if not chunk:  # too slow, or the process ended
                self.close()
                raise SpeechError("no answer")
            data += chunk
        return json.loads(data)

    def transcribe(self, pcm16: bytes) -> Transcript:
        proc = self._proc
        if proc is None or proc.poll() is not None:
            proc = self._start()
        stdin = cast(IO[bytes], proc.stdin)
        try:
            stdin.write(len(pcm16).to_bytes(4, "little"))
            view = memoryview(pcm16)
            while view:
                view = view[stdin.write(view) or 0 :]
        except OSError as err:
            self.close()
            raise SpeechError("process ended") from err
        try:
            answer = _Answer.model_validate(self._line(proc, ANSWER_SECONDS))
        except (ValidationError, json.JSONDecodeError) as err:
            self.close()
            raise SpeechError("bad answer") from err
        return Transcript(clean(answer.text), answer.language)

    def close(self) -> None:
        proc, self._proc = self._proc, None
        if proc is None:
            return
        proc.kill()
        proc.wait()
        for pipe in (proc.stdin, proc.stdout):
            if pipe is not None:
                pipe.close()


def speech_files(models_dir: Path) -> list[Path]:
    library = "libtinyasr.dylib" if sys.platform == "darwin" else "libtinyasr.so"
    return [models_dir / "tinyasr" / f for f in (library, *MODEL_FILES)]


def recognizer_from(models_dir: Path, backend: str, fake_provider: bool) -> Recognizer | None:
    """The recognizer of SPEECH_BACKEND; None = voice search off."""
    if backend == "off":
        return None
    if backend == "fake":
        return FakeRecognizer()
    missing = [p for p in speech_files(models_dir) if not p.exists()]
    if not missing:
        return TinyAsrRecognizer(models_dir / "tinyasr")
    if backend == "tinyasr":
        raise SpeechMissingError(
            f"{missing[0]} is missing: run scripts/fetch_models.py and tinyasr/build.sh"
        )
    return FakeRecognizer() if fake_provider else None
