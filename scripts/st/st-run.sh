#!/usr/bin/env bash
# st-run.sh — start local Stylist services.
# A single app target runs in the foreground (Ctrl+C stops it) unless --bg.
# Groups (all, apps) run in the background under ~/.stylist-run/ (logs: st logs <service>).
set -euo pipefail
# shellcheck source=lib/common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"
st_init_dirs

TARGET="${1:-}"
shift || true
FORCE_BG=0
while [ $# -gt 0 ]; do
  case "$1" in
    --bg) FORCE_BG=1 ;;
    *) st_die "unknown option '$1'" ;;
  esac
  shift
done

usage() {
  cat >&2 <<'EOF'
usage: st run <target> [--bg]

  deps      postgres + redis + minio (+ buckets), then prisma migrate deploy
  api       NestJS API, tsx watch (:4000)
  worker    Python ai-worker (FAKE_PROVIDER from .env)
  web       Next.js panel + storefront (:3000)
  apps      api + worker + web (background)
  all       deps + api + worker + web (background)

Single app targets run in the foreground unless --bg.
EOF
  exit 1
}

[ -n "$TARGET" ] || usage

start_bg() {
  local name="$1"
  shift
  local lf pf
  lf="$(st_log_file "$name")"
  pf="$(st_pid_file "$name")"
  st_stop_service "$name" >/dev/null 2>&1 || true
  : >"$lf"
  # Job control gives the background job its own process group, so `st stop` ends all of it.
  set -m
  (
    cd "$ST_REPO_ROOT"
    exec "$@"
  ) >>"$lf" 2>&1 </dev/null &
  echo $! >"$pf"
  set +m
  disown 2>/dev/null || true
  st_log "started $name (pid $(cat "$pf")) → $lf"
}

run_or_bg() {
  local name="$1"
  shift
  if [[ $FORCE_BG -eq 1 ]]; then
    start_bg "$name" "$@"
  else
    st_stop_service "$name" >/dev/null 2>&1 || true
    st_log "running $name in foreground (Ctrl+C to stop)"
    cd "$ST_REPO_ROOT"
    exec "$@"
  fi
}

deps_up() {
  st_log "starting postgres + redis + minio"
  st_compose up -d --wait postgres redis minio
  st_compose run --rm createbuckets >/dev/null
  st_log "applying migrations"
  (cd "$ST_REPO_ROOT" && pnpm -s db:migrate)
  st_log "postgres :5432  redis :6379  minio :9000 (console :9001)"
}

# Workspace packages the apps import (contracts, i18n, ui, db) must be built first.
build_libs() {
  st_log "building workspace packages…"
  (cd "$ST_REPO_ROOT" && pnpm -s exec turbo run build --output-logs=errors-only \
    --filter='@stylist/api^...' --filter='@stylist/web^...')
}

API_CMD=(pnpm --filter @stylist/api dev)
WORKER_CMD=(pnpm --filter @stylist/ai-worker dev)
WEB_CMD=(pnpm --filter @stylist/web dev)

case "$TARGET" in
  deps) deps_up ;;
  api)
    st_require_env_file
    build_libs
    run_or_bg api "${API_CMD[@]}"
    ;;
  worker)
    st_require_env_file
    run_or_bg worker "${WORKER_CMD[@]}"
    ;;
  web)
    build_libs
    run_or_bg web "${WEB_CMD[@]}"
    ;;
  apps | all)
    st_require_env_file
    [[ "$TARGET" == all ]] && deps_up
    build_libs
    start_bg api "${API_CMD[@]}"
    start_bg worker "${WORKER_CMD[@]}"
    start_bg web "${WEB_CMD[@]}"
    st_log "waiting for the API and web…"
    st_wait_port "$ST_API_PORT" 90 || st_log "API not listening yet — st logs api"
    st_wait_port "$ST_WEB_PORT" 90 || st_log "web not listening yet — st logs web"
    st_log "web → http://localhost:$ST_WEB_PORT   API → http://localhost:$ST_API_PORT/v1/health"
    st_log "stop: st stop $TARGET   logs: st logs -f api|worker|web"
    ;;
  *) usage ;;
esac
