#!/usr/bin/env bash
# st-run.sh — start local Stylist services.
# A single app target runs in the foreground (Ctrl+C stops it) unless --bg.
# Groups (all, apps) run in the background under ~/.stylist-run/ (logs: st logs <service>).
set -euo pipefail
# shellcheck source=lib/common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"
# shellcheck source=lib/vault.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/vault.sh"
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
  all       everything: deps + prometheus/grafana + console admin + api + worker + web
  obs       prometheus + grafana only (passwords generated into vault); needs deps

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
# Secrets from the local Vault (ADR 0016) into this environment, so api and worker see them (the env
# wins over .env). Without the vault the apps fall back to .env as before.
load_secrets() {
  if ! command -v vault >/dev/null 2>&1; then
    st_log "vault CLI missing — secrets only from .env"
    return 0
  fi
  st_vault_up
  # The console TOTP key (M1.6): a .env made before it existed has none, and the console then
  # cannot set up two-step login. Generated once into vault; a key already in .env is kept.
  if ! grep -q '^TOTP_ENC_KEY=.' "$ST_REPO_ROOT/.env" 2>/dev/null; then
    st_secret_ensure_random TOTP_ENC_KEY
  fi
  st_secrets_export
  local n
  n="$(st_secret_names | grep -c . || true)"
  st_log "loaded $n secret(s) from vault"
}

build_libs() {
  st_log "building workspace packages…"
  (cd "$ST_REPO_ROOT" && pnpm -s exec turbo run build --output-logs=errors-only \
    --filter='@stylist/api^...' --filter='@stylist/web^...')
}

# Final table, like `varzeshkar run all`: what runs where, pids and logs.
print_summary() {
  local scope="$1" name pid lf
  local web="http://localhost:$ST_WEB_PORT" api="http://localhost:$ST_API_PORT"
  echo
  echo "✅ st run $scope — everything is running in the background."
  echo
  if [[ "$scope" == all ]]; then
    printf "  %-12s %s\n" "Postgres" "localhost:5432  (db: stylist)"
    printf "  %-12s %s\n" "Redis" "localhost:6379"
    printf "  %-12s %s\n" "MinIO" "http://localhost:9000  (console: http://localhost:9001)"
    printf "  %-12s %s\n" "Vault" "$ST_VAULT_ADDR  (secrets: st secret list)"
    printf "  %-12s %s\n" "Grafana" "http://localhost:3001  (admin / st secret show GRAFANA_ADMIN_PASSWORD)"
    printf "  %-12s %s\n" "Prometheus" "http://localhost:9090"
    echo
  fi
  for name in api worker web; do
    pid="$(tr -d ' \n' <"$(st_pid_file "$name")" 2>/dev/null || echo "?")"
    lf="$(st_log_file "$name")"
    case "$name" in
      api) printf "  %-12s %s  (pid %s)\n" "API" "$api/v1/health" "$pid" ;;
      worker) printf "  %-12s %s  (pid %s)\n" "AI worker" "queue poller, no port" "$pid" ;;
      web) printf "  %-12s %s  (pid %s)\n" "Web" "$web" "$pid" ;;
    esac
    printf "  %-12s log: %s\n" "" "$lf"
  done
  echo
  printf "  %-12s %s\n" "Login" "$web/login"
  printf "  %-12s %s\n" "Panel" "$web/dashboard"
  printf "  %-12s %s\n" "Storefront" "$web/s/<shop-slug>"
  printf "  %-12s %s\n" "Wallet" "$web/account/credits"
  printf "  %-12s %s\n" "Admin" "$web/admin  (sign in at /login with ADMIN_PHONE, then TOTP)"
  echo
  echo "  tail logs:  st logs -f <api|worker|web>"
  echo "  stop:       st stop $scope"
  echo
}

# Prometheus and Grafana (M1.13, Q162). Grafana reads Postgres as stylist_grafana_login, a login
# member of the NOLOGIN role stylist_grafana (SELECT on schema reporting only). Both passwords are
# random, kept in vault and passed to compose through the environment, never on a command line.
obs_up() {
  command -v vault >/dev/null 2>&1 || st_die "vault CLI not found (brew install hashicorp/tap/vault)"
  st_vault_up
  st_secret_ensure_random GRAFANA_DB_PASSWORD
  st_secret_ensure_random GRAFANA_ADMIN_PASSWORD
  st_secrets_export
  st_compose up -d --wait postgres >/dev/null
  # The SQL goes on stdin; the password is hex, so it needs no quoting.
  printf "DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stylist_grafana') THEN
    RAISE EXCEPTION 'run st migrate first (role stylist_grafana missing)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stylist_grafana_login') THEN
    ALTER ROLE stylist_grafana_login LOGIN PASSWORD '%s';
  ELSE
    CREATE ROLE stylist_grafana_login LOGIN PASSWORD '%s' IN ROLE stylist_grafana;
  END IF;
END \$\$;\n" "$GRAFANA_DB_PASSWORD" "$GRAFANA_DB_PASSWORD" |
    st_compose exec -T postgres psql -q -U stylist -d stylist -v ON_ERROR_STOP=1 >/dev/null
  st_compose --profile observability up -d prometheus grafana
  echo
  printf "  %-12s %s\n" "Grafana" "http://localhost:3001  (user admin, password: st secret show GRAFANA_ADMIN_PASSWORD)"
  printf "  %-12s %s\n" "Prometheus" "http://localhost:9090"
  printf "  %-12s %s\n" "Metrics" "API_METRICS_PORT=9464 and WORKER_METRICS_PORT=9465 in .env"
  echo
}

# The console admin (M1.11: SUPER_ADMIN only through the CLI). The phone is asked once on the
# terminal, kept in vault as ADMIN_PHONE, and given to the CLI through the environment; the CLI
# creates the user if needed and changes nothing when the role is already there.
ensure_admin() {
  if ! st_secret_names | grep -qx ADMIN_PHONE; then
    if [ ! -r /dev/tty ]; then
      st_log "no ADMIN_PHONE in vault and no terminal — console admin skipped"
      return 0
    fi
    local phone
    printf 'console admin phone (09xxxxxxxxx), kept in vault: ' >/dev/tty
    IFS= read -r phone </dev/tty
    phone="${phone//[[:space:]]/}"
    [[ "$phone" =~ ^09[0-9]{9}$ ]] || st_die "the phone looks like 09121234567"
    printf %s "$phone" | st_secret_put_stdin ADMIN_PHONE
    phone=""
    st_log "ADMIN_PHONE stored in vault"
    st_secrets_export
  fi
  (cd "$ST_REPO_ROOT" && pnpm -s --filter @stylist/api cli admin:set-role --role SUPER_ADMIN \
    --create-user) >/dev/null || st_die "could not give the console role (pnpm --filter @stylist/api cli …)"
  st_log "console admin ready (SUPER_ADMIN; first visit to /admin sets up TOTP)"
}

API_CMD=(pnpm --filter @stylist/api dev)
WORKER_CMD=(pnpm --filter @stylist/ai-worker dev)
WEB_CMD=(pnpm --filter @stylist/web dev)

case "$TARGET" in
  deps) deps_up ;;
  obs) obs_up ;;
  api)
    st_require_env_file
    load_secrets
    build_libs
    run_or_bg api "${API_CMD[@]}"
    ;;
  worker)
    st_require_env_file
    load_secrets
    run_or_bg worker "${WORKER_CMD[@]}"
    ;;
  web)
    build_libs
    run_or_bg web "${WEB_CMD[@]}"
    ;;
  apps | all)
    st_require_env_file
    [[ "$TARGET" == all ]] && deps_up
    load_secrets
    build_libs
    if [[ "$TARGET" == all ]]; then
      # Metrics ports for Prometheus (infra/prometheus/prometheus.yml); the env wins over .env.
      export API_METRICS_PORT="${API_METRICS_PORT:-9464}" WORKER_METRICS_PORT="${WORKER_METRICS_PORT:-9465}"
      ensure_admin
      obs_up >/dev/null
    fi
    start_bg api "${API_CMD[@]}"
    start_bg worker "${WORKER_CMD[@]}"
    start_bg web "${WEB_CMD[@]}"
    st_log "waiting for the API and web…"
    st_wait_port "$ST_API_PORT" 90 || st_log "API not listening yet — st logs api"
    st_wait_port "$ST_WEB_PORT" 90 || st_log "web not listening yet — st logs web"
    print_summary "$TARGET"
    ;;
  *) usage ;;
esac
