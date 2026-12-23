"""Entry point: `uv run python -m ai_worker [--drain]`.

Claims jobs from the shared Postgres queue (docs/01 §4): MEDIA_PROCESS (Decision Q60), the AI
job types (M1.5) and ENRICH_ATTRIBUTES (M1.8). Each job runs in its own thread while the main
thread keeps the lock alive (heartbeat) and handles SIGTERM/SIGINT: no new claims, the running
job gets WORKER_SHUTDOWN_GRACE_SECONDS, then goes back to the queue uncounted (Decision Q97).
`--drain` exits when the queue is empty (tests)."""

import argparse
import signal
import sys
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx
import psycopg
from psycopg.rows import dict_row

from ai_worker import metrics, tracing
from ai_worker.ai.enrich import handle_enrich_job
from ai_worker.ai.job import AiDeps, handle_ai_job
from ai_worker.ai.photo_check import handle_photo_check
from ai_worker.ai.photoshoot import (
    handle_identity_pack,
    handle_model_create,
    handle_photoshoot_shot,
)
from ai_worker.ai.readiness import (
    assert_production_ready,
    assert_studio_ready,
    assert_stylist_ready,
)
from ai_worker.ai.repo import PgAiJobRepo
from ai_worker.ai.stylist_parse import handle_stylist_parse
from ai_worker.fx import start_rate_job
from ai_worker.log import log
from ai_worker.media.job import PgMediaRepo, handle_media_process
from ai_worker.prompts import Prompts
from ai_worker.qc import QualityControl, load_qc_config
from ai_worker.qc.backends import load_qc_backends
from ai_worker.queue import (
    AI_JOB_TYPES,
    MEDIA_JOB_TYPES,
    STYLIST_JOB_TYPES,
    Job,
    claim,
    heartbeat,
    queue_depth,
    release,
    sweep_expired,
)
from ai_worker.radar_thumbs import PgRadarThumbRepo, process_thumbs
from ai_worker.router import ConfigError, Router, build_router, config_dir, load_router_config
from ai_worker.router.embedding import (
    DEFAULT_MODELS_DIR,
    EmbedderMissingError,
    embedder_from,
    load_labels,
)
from ai_worker.router.speech import SpeechError, SpeechMissingError, recognizer_from
from ai_worker.settings import Settings, load_settings
from ai_worker.storage import S3Storage
from ai_worker.visual import PgVisualRepo, embed_products, handle_query, sweep
from ai_worker.voice import PgVoiceRepo, publish_model, start_voice_thread
from ai_worker.voice import drain as drain_voice

JOB_TYPES = MEDIA_JOB_TYPES + AI_JOB_TYPES


# ADR 0061: the routing file of the stylist expert, read alone by a media_stylist worker.
STYLIST_ROUTING = "routing.stylist.yaml"
# ADR 0074, ADR 0082: the studio routes a media_stylist worker reads alone for the studio job
# types turned on by their own switch (WORKER_STUDIO_DRESS, _RESTYLE, _RACK, WORKER_PHOTOSHOOT).
STUDIO_ROUTING = "routing.studio.yaml"
STUDIO_JOB_TYPES = [
    "STUDIO_DRESS",
    "STUDIO_RESTYLE",
    "STUDIO_RACK",
    "IDENTITY_PACK_CREATE",
    "PHOTOSHOOT_SHOT",
]


def studio_job_types(
    dress: bool, restyle: bool, rack: bool = False, photoshoot: bool = False
) -> list[str]:
    """The switched studio job types, in claim order (ADR 0074, ADR 0082, ADR 0084). A photoshoot
    needs its brand model, so one switch covers the shots and the pack."""
    on = {
        "STUDIO_DRESS": dress,
        "STUDIO_RESTYLE": restyle,
        "STUDIO_RACK": rack,
        "IDENTITY_PACK_CREATE": photoshoot,
        "PHOTOSHOOT_SHOT": photoshoot,
    }
    return [t for t in STUDIO_JOB_TYPES if on[t]]


def job_types(scope: str, studio: Sequence[str] = ()) -> list[str]:
    """Job types a worker of this scope claims (ADR 0045, ADR 0061, ADR 0074, ADR 0082)."""
    if scope == "media":
        return list(MEDIA_JOB_TYPES)
    if scope == "media_stylist":
        switched = [t for t in STUDIO_JOB_TYPES if t in studio]
        return list(STYLIST_JOB_TYPES) + switched + list(MEDIA_JOB_TYPES)
    return list(JOB_TYPES)


EXIT_CONFIG = 3

# An unexpected error (storage, database): the lock is expired at once, so the job is claimed
# again if it has attempts left; otherwise the sweeper ends it the same way as a lost worker,
# per type (MEDIA_PROCESS: image REJECTED; AI: WORKER_LOST, Decision Q95).
_EXPIRE_LOCK = """
UPDATE jobs SET "lockedUntil" = now() - interval '1 millisecond'
WHERE id = %(id)s AND attempts = %(attempts)s AND status = 'RUNNING'
"""


def _dsn(url: str) -> str:
    # Prisma URLs may carry ?schema=...; libpq does not know it.
    parts = urlsplit(url)
    return urlunsplit(parts._replace(query=""))


def load_overrides(conn: psycopg.Connection) -> dict[str, Any]:
    """Admin overrides from `settings` (Decision Q92), read for every job so the emergency
    switch acts at once."""
    with conn.transaction(), conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            "SELECT key, value FROM settings WHERE key IN "
            "('ai.providers.overrides', 'ai.routing.overrides', 'ai.personal_images.domestic_only')"
        )
        rows = {r["key"]: r["value"] for r in cur.fetchall()}
    return {
        "providers_override": rows.get("ai.providers.overrides") or None,
        "routing_override": rows.get("ai.routing.overrides") or None,
        "personal_images_domestic_only": rows.get("ai.personal_images.domestic_only") is True,
    }


class _FatalError(Exception):
    pass


def run_one(
    job: Job,
    handler: Callable[[Job], str],
    hb_conn: psycopg.Connection,
    settings: Settings,
    stop: threading.Event,
) -> str:
    """Runs `handler` in a thread with heartbeats; returns its outcome, or "released"."""
    result: dict[str, Any] = {}

    def target() -> None:
        try:
            result["outcome"] = handler(job)
        except ConfigError as err:
            result["fatal"] = err
        except Exception as err:  # transient (storage, database): retried
            result["error"] = err

    worker = threading.Thread(target=target, name=f"job-{job.id}", daemon=True)
    worker.start()
    next_beat = time.monotonic() + settings.heartbeat_seconds
    deadline: float | None = None
    while worker.is_alive():
        worker.join(timeout=0.1)
        now = time.monotonic()
        if worker.is_alive() and now >= next_beat:
            if not heartbeat(hb_conn, job, settings.lock_seconds):
                log("job lock lost", jobId=job.id, shopId=job.shop_id)
            next_beat = now + settings.heartbeat_seconds
        if stop.is_set() and worker.is_alive():
            deadline = deadline or now + settings.shutdown_grace_seconds
            if now >= deadline:
                release(hb_conn, job)
                log("job released on shutdown", jobId=job.id, shopId=job.shop_id)
                return "released"
    if "fatal" in result:
        release(hb_conn, job)
        raise _FatalError(str(result["fatal"]))
    if "error" in result:
        log("job error", jobId=job.id, shopId=job.shop_id, error=type(result["error"]).__name__)
        with hb_conn.transaction():
            hb_conn.execute(_EXPIRE_LOCK, {"id": job.id, "attempts": job.attempts})
        return "retry"
    return str(result["outcome"])


# [پیکربندی] Radar thumbnails made per idle turn (ADR 0051): a job waiting is never held long.
RADAR_THUMBS_PER_TURN = 20


def _thumbs_some(repo: PgRadarThumbRepo, storage: S3Storage) -> bool:
    """Radar thumbnails while the queue is idle; True when there was work."""
    try:
        return process_thumbs(repo, storage, RADAR_THUMBS_PER_TURN) > 0
    except Exception as err:  # storage or database: tried again on the next idle turn
        log("radar thumbnail error", error=type(err).__name__)
        return False


def _embed_some(
    visual: PgVisualRepo, storage: S3Storage, embedder: Any, settings: Settings
) -> bool:
    """Product vectors while the queue is idle; True when there was work."""
    try:
        return embed_products(visual, storage, embedder, settings.embedding_batch) > 0
    except Exception as err:  # storage or database: tried again on the next idle turn
        log("embedding error", error=type(err).__name__)
        return False


def run(settings: Settings, drain: bool) -> int:
    stop = threading.Event()

    def on_signal(*_: object) -> None:
        stop.set()

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    cfg_dir = config_dir(settings.ai_config_dir)
    models_dir = Path(settings.local_models_dir or DEFAULT_MODELS_DIR)
    # ADR 0043: licensed local models behind the hard QC checks (safety, face_preservation).
    qc = QualityControl(load_qc_config(cfg_dir), load_qc_backends(models_dir))
    prompts = Prompts(cfg_dir)
    storage = S3Storage(settings)
    dsn = _dsn(str(settings.database_url))
    with (
        psycopg.connect(dsn, autocommit=True) as conn,
        psycopg.connect(dsn, autocommit=True) as hb_conn,
        httpx.Client() as http,
    ):
        if settings.fx_refresh_on:
            start_rate_job(dsn, stop, settings.fx_interval_hours)
        media_only = settings.scope == "media"
        stylist_only = settings.scope == "media_stylist"
        studio_types = (
            studio_job_types(
                settings.studio_dress,
                settings.studio_restyle,
                settings.studio_rack,
                settings.photoshoot,
            )
            if stylist_only
            else []
        )
        types = job_types(settings.scope, studio_types)

        def stylist_config() -> Any:
            # Only the providers' switches apply; the console's routing overrides are for the
            # image routes of routing.yaml (ADR 0061).
            overrides = load_overrides(conn)
            return load_router_config(
                cfg_dir,
                providers_override=overrides["providers_override"],
                personal_images_domestic_only=overrides["personal_images_domestic_only"],
                routing_file=(
                    "routing.stylist-paid.yaml"
                    if settings.paid_fallback and not settings.demo_mode
                    else STYLIST_ROUTING
                ),
            )

        def studio_config() -> Any:
            overrides = load_overrides(conn)
            return load_router_config(
                cfg_dir,
                providers_override=overrides["providers_override"],
                personal_images_domestic_only=overrides["personal_images_domestic_only"],
                routing_file=STUDIO_ROUTING,
            )

        try:
            if stylist_only:
                assert_stylist_ready(settings.node_env, stylist_config(), settings.api_keys)
            if studio_types:
                assert_studio_ready(
                    settings.node_env, studio_config(), settings.api_keys, studio_types
                )
            else:
                startup = load_router_config(cfg_dir, **load_overrides(conn))
                if not media_only:  # ADR 0045: a media-only worker never calls a model
                    assert_production_ready(settings.node_env, startup, qc, settings.api_keys)
        except ConfigError as err:
            log("ai-worker refuses to start", code=err.code, detail=str(err))
            return EXIT_CONFIG
        try:
            # Local SigLIP on CPU in every scope, media too (ADR 0048): no provider call.
            embedder = embedder_from(models_dir, settings.embedding_backend, settings.fake_provider)
        except EmbedderMissingError as err:
            log("ai-worker refuses to start", code="EMBEDDING_MODEL_MISSING", detail=str(err))
            return EXIT_CONFIG
        try:
            # Local tinyasr on CPU in every scope, like the embedder (ADR 0086).
            speech = recognizer_from(models_dir, settings.speech_backend, settings.fake_provider)
        except (SpeechMissingError, SpeechError) as err:
            if settings.speech_backend == "tinyasr":
                log("ai-worker refuses to start", code="SPEECH_MODEL_MISSING", detail=str(err))
                return EXIT_CONFIG
            log("voice search off", detail=str(err))
            speech = None
        labels = load_labels()
        visual = PgVisualRepo(conn)
        radar_thumbs = PgRadarThumbRepo(conn)
        shopper_storage = S3Storage(settings, settings.s3_bucket_shopper)
        visual.publish_model(embedder.model_id if embedder else None)
        publish_model(conn, speech.model_id if speech else None)
        if speech is not None:
            if drain:
                drain_voice(PgVoiceRepo(conn), speech)
                speech.close()
            else:
                start_voice_thread(dsn, speech, stop)
        tracing.setup(settings.git_sha)
        metrics.serve(settings.metrics_port)

        def router_for() -> Router:
            if media_only:  # never reached: AI jobs are not claimed in this scope
                raise ConfigError("WORKER_SCOPE_MEDIA", "media-only worker has no router")
            if stylist_only:  # never reached: only STYLIST_PARSE, which uses stylist_router
                raise ConfigError("WORKER_SCOPE_MEDIA", "media_stylist worker has no image router")
            config = load_router_config(cfg_dir, **load_overrides(conn))
            assert_production_ready(settings.node_env, config, qc, settings.api_keys)
            return build_router(
                config, fake=settings.fake_provider, api_keys=settings.api_keys, client=http
            )

        ai = AiDeps(
            repo=PgAiJobRepo(conn),
            storage=storage,
            router_for=router_for,
            qc=qc,
            prompts=prompts,
            worker_version=settings.git_sha,
            fake=settings.fake_provider,
            shopper_storage=shopper_storage,
        )
        media_repo = PgMediaRepo(conn)

        def stylist_router() -> Router:
            """ADR 0061: the stylist expert's routes and nothing else, in every scope."""
            text_config = stylist_config()
            assert_stylist_ready(settings.node_env, text_config, settings.api_keys)
            return build_router(
                text_config, fake=settings.fake_provider, api_keys=settings.api_keys, client=http
            )

        stylist_ai = replace(ai, router_for=stylist_router)

        def studio_router() -> Router:
            """ADR 0074: the studio routes of routing.studio.yaml, read again for every job so the
            console's provider switches act at once."""
            config = studio_config()
            assert_studio_ready(settings.node_env, config, settings.api_keys, studio_types)
            return build_router(
                config, fake=settings.fake_provider, api_keys=settings.api_keys, client=http
            )

        studio_ai = replace(ai, router_for=studio_router)

        def handle(job: Job) -> str:
            with tracing.job_span(job.id, job.type, job.traceparent):
                if job.type in MEDIA_JOB_TYPES:
                    return handle_media_process(job, media_repo, storage)
                if job.type == "ENRICH_ATTRIBUTES":
                    return handle_enrich_job(job, ai)
                if job.type == "PHOTOSHOOT_SHOT":
                    return handle_photoshoot_shot(job, studio_ai if stylist_only else ai)
                if job.type == "IDENTITY_PACK_CREATE":
                    return handle_identity_pack(job, studio_ai if stylist_only else ai)
                if job.type == "STUDIO_MODEL_CREATE":
                    return handle_model_create(job, ai)
                if job.type == "SHOPPER_PHOTO_CHECK":
                    return handle_photo_check(job, ai)
                if job.type == "STYLIST_PARSE":
                    return handle_stylist_parse(job, stylist_ai)
                if job.type in studio_types:
                    return handle_ai_job(job, studio_ai)
                return handle_ai_job(job, ai)

        log(
            "ai-worker ready",
            env=settings.node_env,
            fake=settings.fake_provider,
            scope=settings.scope,
            types=types,
            embedding=embedder.model_id if embedder else None,
            speech=speech.model_id if speech else None,
        )
        while not stop.is_set():
            sweep_expired(conn)
            sweep(visual, shopper_storage)
            if settings.metrics_port:
                metrics.sample_queue(lambda: queue_depth(conn))
            # A buyer waits on the screen for a visual search: before any job (ADR 0021).
            query = visual.claim_query() if embedder else None
            if query is not None and embedder is not None:
                started = time.monotonic()
                outcome = handle_query(query, visual, shopper_storage, embedder, labels)
                log(
                    "visual search done",
                    searchId=query.id,
                    outcome=outcome,
                    ms=round((time.monotonic() - started) * 1000),
                )
                continue
            job = claim(conn, types, settings.lock_seconds)
            if job is None:
                if embedder is not None and _embed_some(visual, storage, embedder, settings):
                    continue
                if _thumbs_some(radar_thumbs, storage):
                    continue
                if drain:
                    break
                stop.wait(settings.poll_interval)
                continue
            metrics.job_claimed(job.type, job.queue_ms)
            started = time.monotonic()
            try:
                outcome = run_one(job, handle, hb_conn, settings, stop)
            except _FatalError as err:
                log("ai-worker stops: configuration not usable", detail=str(err))
                return EXIT_CONFIG
            elapsed = time.monotonic() - started
            metrics.job_finished(job.type, outcome, elapsed)
            log(
                "job done",
                jobId=job.id,
                shopId=job.shop_id,
                type=job.type,
                attempt=job.attempts,
                outcome=outcome,
                ms=round(elapsed * 1000),
            )
            if outcome == "released":
                break
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ai_worker")
    parser.add_argument("--drain", action="store_true", help="exit when the queue is empty")
    args = parser.parse_args(argv)
    return run(load_settings(), drain=args.drain)


if __name__ == "__main__":
    sys.exit(main())
