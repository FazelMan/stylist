# syntax=docker/dockerfile:1
# AI and image worker (M1.12 deploy). The only service that reaches outside APIs (CLAUDE.md 9).
#   docker build -f deploy/worker.Dockerfile -t stylist-worker .
FROM ghcr.io/astral-sh/uv:0.10.4@sha256:4cac394b6b72846f8a85a7a0e577c6d61d4e17fe2ccee65d9451a8b3c9efb4ac AS uv

# Voice search (ADR 0086): the tinyasr library from its pinned commit. GPL-3.0-or-later, used only
# by a process of its own (apps/ai-worker/tinyasr); this image is not distributed.
FROM rust:1.91.1-slim-bookworm@sha256:8514999d4786ef12efe89239e86b3d0a021b94b9d35108c8efe6c79ca7dc1a65 AS tinyasr
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY apps/ai-worker/tinyasr/build.sh /build.sh
RUN /build.sh /out

FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv PATH=/opt/venv/bin:$PATH \
    AI_CONFIG_DIR=/app/config
WORKDIR /app
COPY apps/ai-worker/pyproject.toml apps/ai-worker/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project
# Visual search (M2.2, ADR 0021): SigLIP from its pinned revision, sha256-checked at build time,
# so the running worker needs no download. EMBEDDING_BACKEND=siglip refuses to start without it.
# Before the source: a code change reuses this layer instead of downloading the models again.
COPY apps/ai-worker/scripts/fetch_models.py ./scripts/fetch_models.py
COPY apps/ai-worker/config/local_models.yaml ./config/local_models.yaml
ENV LOCAL_MODELS_DIR=/opt/models EMBEDDING_BACKEND=siglip SPEECH_BACKEND=tinyasr
RUN python scripts/fetch_models.py
COPY --from=tinyasr /out/libtinyasr.so /opt/models/tinyasr/libtinyasr.so
COPY apps/ai-worker/tinyasr ./tinyasr
COPY apps/ai-worker/src ./src
COPY apps/ai-worker/config ./config
# models-sync (docs/03 §1.5): only the worker's own dependencies; run daily from host cron.
COPY tools/models-sync/src/models_sync ./tools/models_sync
ENV PYTHONPATH=/app/tools
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev \
    && useradd --system --uid 10001 worker
USER worker
CMD ["python", "-m", "ai_worker"]
