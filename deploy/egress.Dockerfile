# syntax=docker/dockerfile:1
# Egress service (ADR 0075): runs the proxies of the console's «اتصال» page with sing-box, checks
# them and switches between them. The app keeps HTTPS_PROXY=http://egress:8888 (worker, private
# beta, API probes). sing-box is GPL-3.0 and only executed here, never linked.
#   docker build -f deploy/egress.Dockerfile -t stylist-egress .
FROM ghcr.io/sagernet/sing-box:v1.14.2@sha256:afbffd294c5eb3519cc7b4587299ef189bb0a2ca2f667cb6301fdb6b9bce9558 AS singbox
FROM ghcr.io/astral-sh/uv:0.10.4@sha256:4cac394b6b72846f8a85a7a0e577c6d61d4e17fe2ccee65d9451a8b3c9efb4ac AS uv

FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c
COPY --from=uv /uv /usr/local/bin/uv
COPY --from=singbox /usr/local/bin/sing-box /usr/local/bin/sing-box
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never \
    UV_PROJECT_ENVIRONMENT=/opt/venv PATH=/opt/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY apps/egress/pyproject.toml apps/egress/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project
COPY apps/egress/src ./src
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev \
    && rm /usr/local/bin/uv \
    && useradd --system --uid 10002 egress \
    && sing-box version
USER egress
EXPOSE 8888
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD ["python", "-c", "import socket; socket.create_connection(('127.0.0.1', 8888), 2)"]
CMD ["python", "-m", "stylist_egress"]
