# SPDX-License-Identifier: GPL-3.0-or-later
"""Speech to text with tinyasr, as a process of its own (ADR 0086).

    python server.py <directory with libtinyasr and the model files>

stdin:  4 bytes little-endian length, then that many bytes of 16 kHz mono PCM16.
stdout: one JSON line per recording: {"text": ..., "language": "fa" | "en" | null}; the first line
        is {"ready": true}. An empty text means no speech was heard.

Standard library only. Nothing is written to disk or logged.
"""

import array
import ctypes as c
import gzip
import json
import sys
from pathlib import Path
from typing import Any, BinaryIO

ERR = 512
RATE = 16_000
# Persian has a model of its own, clearly better on shopping queries than the shared one.
MODELS = {"fa": "fa.tzf.gz", "en": "en-fa.tzf.gz"}
# Persian unless English holds this share of the two: on the test set Persian speech gave at most
# 0.83 and English at least 0.93 (ADR 0086).
ENGLISH_MIN_SHARE = 0.9
# Words shoppers say, given to the Persian model as context (measured: ADR 0086). A longer list or
# a higher score makes it hear these words where they were not said.
CONTEXT_FA = (
    "شلوار شلوارک تیشرت هودی سویشرت مانتو شومیز پالتو دامن پیراهن بلوز بافت کاپشن شال روسری کت"
    " تاپ لباس ست"
)
CONTEXT_SCORE = 3.0
# Silence around the speech, so the first and last words are not cut.
LEAD, TAIL = 4800, 8000


def bind(lib: Any) -> Any:
    p, s, n = c.c_void_p, c.c_char_p, c.c_size_t
    for name, res, args in (
        ("tinyasr_load", p, [s, n, s, n, s, n]),
        ("tinyasr_file_new", p, [p, s, c.c_uint32, s, n]),
        ("tinyasr_file_set_context", None, [p, s, s, s, c.c_float]),
        ("tinyasr_file_push", None, [p, p, n]),
        ("tinyasr_file_finish", None, [p]),
        ("tinyasr_file_next", s, [p]),
        ("tinyasr_file_free", None, [p]),
        ("tinylid_load", p, [s, n]),
        ("tinylid_set_vad", c.c_int32, [p, s, n]),
        ("tinylid_num_languages", c.c_uint32, [p]),
        ("tinylid_language", s, [p, c.c_uint32]),
        ("tinylid_speech", c.c_int64, [p, p, n, p]),
        ("tinylid_predict", c.c_int32, [p, p, n, c.c_uint32, c.c_int32, p]),
    ):
        f = getattr(lib, name)
        f.restype, f.argtypes = res, args
    return lib


class Recognizer:
    def __init__(self, directory: Path) -> None:
        name = "libtinyasr.dylib" if sys.platform == "darwin" else "libtinyasr.so"
        self.lib = bind(c.CDLL(str(directory / name)))
        read = lambda f: gzip.decompress((directory / f).read_bytes())  # noqa: E731
        vad = read("silero_vad.onnx.gz")
        self.models: dict[str, int] = {}
        for lang, file in MODELS.items():
            err = c.create_string_buffer(ERR)
            raw = read(file)
            handle = self.lib.tinyasr_load(raw, len(raw), vad, len(vad), err, ERR)
            if not handle:
                raise RuntimeError(f"{file}: {err.value.decode(errors='replace')}")
            self.models[lang] = handle
        raw = read("tinylid.bin.gz")
        self.lid = self.lib.tinylid_load(raw, len(raw))
        if not self.lid or self.lib.tinylid_set_vad(self.lid, vad, len(vad)) != 0:
            raise RuntimeError("tinylid could not be loaded")
        count = self.lib.tinylid_num_languages(self.lid)
        self.languages = [self.lib.tinylid_language(self.lid, i) for i in range(count)]

    def language(self, audio: Any, n: int) -> str | None:
        """None: no speech in the recording."""
        speech = (c.c_float * n)()
        heard = self.lib.tinylid_speech(self.lid, audio, n, speech)
        if heard <= 0:
            return None
        probs = (c.c_float * len(self.languages))()
        if self.lib.tinylid_predict(self.lid, speech, heard, RATE, 0, probs) != 0:
            return "fa"
        en, fa = (probs[self.languages.index(x)] for x in (b"en", b"fa"))
        return "en" if en > 0 and en / (en + fa) >= ENGLISH_MIN_SHARE else "fa"

    def recognize(self, pcm: bytes) -> dict[str, str | None]:
        samples = array.array("h", pcm)
        if sys.byteorder == "big":
            samples.byteswap()
        n = LEAD + len(samples) + TAIL
        audio = (c.c_float * n)()
        audio[LEAD : LEAD + len(samples)] = [x / 32768 for x in samples]
        lang = self.language(audio, n)
        if lang is None:
            return {"text": "", "language": None}
        err = c.create_string_buffer(ERR)
        f = self.lib.tinyasr_file_new(self.models[lang], lang.encode(), 0, err, ERR)
        if not f:
            raise RuntimeError(err.value.decode(errors="replace"))
        try:
            if lang == "fa":
                context = CONTEXT_FA.encode()
                self.lib.tinyasr_file_set_context(f, context, None, None, CONTEXT_SCORE)
            self.lib.tinyasr_file_push(f, audio, n)
            self.lib.tinyasr_file_finish(f)
            words: list[str] = []
            while (piece := self.lib.tinyasr_file_next(f)) is not None:
                words += [w["text"].strip() for w in json.loads(piece)]
        finally:
            self.lib.tinyasr_file_free(f)
        return {"text": " ".join(w for w in words if w), "language": lang}


def read_exactly(stream: BinaryIO, n: int) -> bytes | None:
    data = stream.read(n)
    return data if len(data) == n else None


def main() -> int:
    recognizer = Recognizer(Path(sys.argv[1]))
    out = sys.stdout

    def answer(value: dict[str, Any]) -> None:
        out.write(json.dumps(value) + "\n")
        out.flush()

    answer({"ready": True})
    while (head := read_exactly(sys.stdin.buffer, 4)) is not None:
        pcm = read_exactly(sys.stdin.buffer, int.from_bytes(head, "little"))
        if pcm is None:
            break
        answer(recognizer.recognize(pcm))
    return 0


if __name__ == "__main__":
    sys.exit(main())
