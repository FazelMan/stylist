# common.sh — paths and helpers for the `st` local CLI (sourced by bash scripts).
set -euo pipefail

ST_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ST_REPO_ROOT="$(cd "$ST_SCRIPT_DIR/../.." && pwd)"
ST_RUN_DIR="${ST_RUN_DIR:-$HOME/.stylist-run}"
ST_LOG_DIR="${ST_LOG_DIR:-$ST_RUN_DIR/logs}"
ST_COMPOSE_FILE="$ST_REPO_ROOT/infra/docker-compose.yml"

# Ports of the local services (README, .env.example).
ST_API_PORT="${API_PORT:-4000}"
ST_WEB_PORT=3000

# Every service `st` knows, in start order.
ST_SERVICES=(api worker web)

st_init_dirs() { mkdir -p "$ST_RUN_DIR" "$ST_LOG_DIR"; }

# A shell that lazy-loads nvm has `node` and `pnpm` only as zsh functions, which these bash scripts
# don't see. Without pnpm on PATH, load nvm and use the repo's .nvmrc (or nvm's default).
st_ensure_node() {
  command -v pnpm >/dev/null 2>&1 && return 0
  local nvm_sh="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if [ -s "$nvm_sh" ]; then
    set +eu
    # shellcheck disable=SC1090
    . "$nvm_sh" --no-use
    local version
    version="$(cat "$ST_REPO_ROOT/.nvmrc" 2>/dev/null || true)"
    nvm use --silent "${version:-default}" >/dev/null 2>&1 || nvm use --silent default >/dev/null 2>&1
    set -eu
  fi
  command -v pnpm >/dev/null 2>&1 || st_die "pnpm not found (install Node via nvm, then: corepack enable pnpm)"
}

st_log() { echo "==> [st] $*" >&2; }
st_die() {
  echo "st: $*" >&2
  exit 1
}

st_pid_file() { printf '%s/%s.pid\n' "$ST_RUN_DIR" "$1"; }
st_log_file() { printf '%s/%s.log\n' "$ST_LOG_DIR" "$1"; }

st_port_of() {
  case "$1" in
    api) echo "$ST_API_PORT" ;;
    web) echo "$ST_WEB_PORT" ;;
    *) echo "" ;;
  esac
}

st_port_pids() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null || true; }

st_stop_port() {
  local pids
  pids="$(st_port_pids "$1")"
  [ -n "$pids" ] || return 0
  # shellcheck disable=SC2086
  kill $pids 2>/dev/null || true
  sleep 0.5
  pids="$(st_port_pids "$1")"
  [ -n "$pids" ] || return 0
  # shellcheck disable=SC2086
  kill -9 $pids 2>/dev/null || true
}

st_is_running() {
  local pf pid
  pf="$(st_pid_file "$1")"
  [ -f "$pf" ] || return 1
  pid="$(tr -d ' \n' <"$pf")"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

# Background services run in their own process group (pgid = pid), so pnpm, tsx watch, next and
# uv are all stopped together.
st_stop_service() {
  local name="$1" pf pid port
  pf="$(st_pid_file "$name")"
  if [ -f "$pf" ]; then
    pid="$(tr -d ' \n' <"$pf")"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      st_log "stopping $name (pid $pid)"
      kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
      local i
      for ((i = 0; i < 20; i++)); do
        kill -0 "$pid" 2>/dev/null || break
        sleep 0.25
      done
      kill -KILL -- "-$pid" 2>/dev/null || true
    fi
    rm -f "$pf"
  fi
  port="$(st_port_of "$name")"
  [ -z "$port" ] || st_stop_port "$port"
}

st_compose() {
  command -v docker >/dev/null 2>&1 || st_die "docker CLI not found (Kiri: ~/.kiri/bin)"
  docker compose -f "$ST_COMPOSE_FILE" "$@"
}

st_require_env_file() {
  [ -f "$ST_REPO_ROOT/.env" ] || st_die ".env missing: cp .env.example .env (in $ST_REPO_ROOT)"
}

# Waits until a TCP port listens (or the timeout in seconds passes).
st_wait_port() {
  local port="$1" timeout="${2:-90}" i
  for ((i = 0; i < timeout * 2; i++)); do
    [ -n "$(st_port_pids "$port")" ] && return 0
    sleep 0.5
  done
  return 1
}

st_ensure_node
