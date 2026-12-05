#!/usr/bin/env bash
# st-status.sh — what is running, and checks of the local tools (st status | st doctor).
set -uo pipefail
# shellcheck source=lib/common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"
set +e

ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
bad() { printf '  \033[31m✗\033[0m %s\n' "$*"; }

echo "services:"
for s in "${ST_SERVICES[@]}"; do
  port="$(st_port_of "$s")"
  if st_is_running "$s"; then
    ok "$s (pid $(tr -d ' \n' <"$(st_pid_file "$s")"))${port:+ :$port}"
  elif [ -n "$port" ] && [ -n "$(st_port_pids "$port")" ]; then
    ok "$s :$port (started outside st)"
  else
    bad "$s"
  fi
done

echo "deps:"
for spec in postgres:5432 redis:6379 minio:9000; do
  name="${spec%%:*}"
  port="${spec##*:}"
  if [ -n "$(st_port_pids "$port")" ]; then ok "$name :$port"; else bad "$name :$port"; fi
done

[[ "${1:-}" == doctor ]] || exit 0

echo "tools:"
for tool in node pnpm uv docker lsof; do
  if command -v "$tool" >/dev/null 2>&1; then ok "$tool"; else bad "$tool not on PATH"; fi
done
if docker info >/dev/null 2>&1; then ok "container engine answers"; else bad "container engine not running (Kiri)"; fi
if [ -f "$ST_REPO_ROOT/.env" ]; then ok ".env present"; else bad ".env missing (cp .env.example .env)"; fi
[ -d "$ST_REPO_ROOT/node_modules" ] && ok "node_modules" || bad "node_modules missing (pnpm install)"
