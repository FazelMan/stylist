"""Voice search in the worker (ADR 0086).

The API stores a short recording in `voice_searches` (an unlogged platform table: no shop, no
person, not in the WAL) and waits for its text. A thread of its own answers, so a shopper never
waits behind an image job. The audio is cleared in the statement that claims the row, before the
model runs. No audio and no text is ever logged.
"""

import io
import json
import threading
import time
import wave
from dataclasses import dataclass
from typing import Protocol

import psycopg

from ai_worker.log import log
from ai_worker.router.speech import SAMPLE_RATE, Recognizer, Transcript

CHANNEL = "voice_search"
# settings key: model of the running recognizer, or null (voice search off); read by the API.
MODEL_SETTING = "voice.model"
# Without a notification the table is read this often (a lost one costs at most this much).
WAIT_SECONDS = 1.0
RECONNECT_SECONDS = 2.0


@dataclass(frozen=True)
class VoiceQuery:
    id: str
    audio: bytes


class VoiceRepo(Protocol):
    def claim(self) -> VoiceQuery | None: ...
    def finish(self, query_id: str, result: Transcript) -> None: ...
    def fail(self, query_id: str, code: str) -> None: ...
    def delete_expired(self) -> None: ...


def pcm_of(wav: bytes) -> bytes | None:
    """The samples of a 16 kHz mono PCM16 WAV file; None for anything else."""
    try:
        with wave.open(io.BytesIO(wav)) as w:
            if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, SAMPLE_RATE):
                return None
            return w.readframes(w.getnframes())
    except (wave.Error, EOFError):
        return None


def handle_voice(q: VoiceQuery, repo: VoiceRepo, recognizer: Recognizer) -> str:
    pcm = pcm_of(q.audio)
    if pcm is None:
        repo.fail(q.id, "VOICE_AUDIO_INVALID")
        return "invalid"
    try:
        result = recognizer.transcribe(pcm)
    except Exception as err:
        log("voice search error", voiceId=q.id, error=type(err).__name__)
        repo.fail(q.id, "VOICE_SEARCH_FAILED")
        return "error"
    if not result.text:
        repo.fail(q.id, "VOICE_NO_SPEECH")
        return "no_speech"
    repo.finish(q.id, result)
    return "done"


def drain(repo: VoiceRepo, recognizer: Recognizer) -> None:
    """Answers every waiting recording."""
    repo.delete_expired()
    while (q := repo.claim()) is not None:
        started = time.monotonic()
        outcome = handle_voice(q, repo, recognizer)
        ms = round((time.monotonic() - started) * 1000)
        log("voice search done", voiceId=q.id, outcome=outcome, bytes=len(q.audio), ms=ms)


# RETURNING gives the new row, so the audio is read from the locked one.
_CLAIM = """
WITH next AS (
  SELECT id, audio FROM voice_searches
  WHERE status = 'QUEUED' AND audio IS NOT NULL AND "expiresAt" > now()
  ORDER BY "createdAt"
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE voice_searches v SET status = 'RUNNING', audio = NULL
FROM next WHERE v.id = next.id
RETURNING next.id, next.audio
"""


class PgVoiceRepo:
    def __init__(self, conn: psycopg.Connection) -> None:
        self._conn = conn

    def claim(self) -> VoiceQuery | None:
        row = self._conn.execute(_CLAIM).fetchone()
        return VoiceQuery(row[0], bytes(row[1])) if row else None

    def finish(self, query_id: str, result: Transcript) -> None:
        self._conn.execute(
            "UPDATE voice_searches SET status = 'DONE', text = %s, language = %s WHERE id = %s",
            (result.text, result.language, query_id),
        )

    def fail(self, query_id: str, code: str) -> None:
        self._conn.execute(
            """UPDATE voice_searches SET status = 'FAILED', "errorCode" = %s WHERE id = %s""",
            (code, query_id),
        )

    def delete_expired(self) -> None:
        self._conn.execute('DELETE FROM voice_searches WHERE "expiresAt" <= now()')


def publish_model(conn: psycopg.Connection, model: str | None) -> None:
    conn.execute(
        """INSERT INTO settings (key, value) VALUES (%s, %s::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value""",
        (MODEL_SETTING, json.dumps(model)),
    )


def _serve(dsn: str, recognizer: Recognizer, stop: threading.Event) -> None:
    while not stop.is_set():
        try:
            with psycopg.connect(dsn, autocommit=True) as conn:
                conn.execute(f"LISTEN {CHANNEL}")
                repo = PgVoiceRepo(conn)
                while not stop.is_set():
                    drain(repo, recognizer)
                    for _ in conn.notifies(timeout=WAIT_SECONDS, stop_after=1):
                        pass
        except psycopg.Error as err:
            log("voice search database error", error=type(err).__name__)
            stop.wait(RECONNECT_SECONDS)
    recognizer.close()


def start_voice_thread(dsn: str, recognizer: Recognizer, stop: threading.Event) -> None:
    threading.Thread(
        target=_serve, args=(dsn, recognizer, stop), name="voice-search", daemon=True
    ).start()
