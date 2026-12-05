#!/usr/bin/env bash
# st-stop.sh — stop local Stylist services started by `st run`.
set -euo pipefail
# shellcheck source=lib/common.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib/common.sh"
st_init_dirs

case "${1:-}" in
  api | worker | web) st_stop_service "$1" ;;
  apps)
    for s in "${ST_SERVICES[@]}"; do st_stop_service "$s"; done
    ;;
  deps)
    st_log "stopping postgres + redis + minio (data volumes are kept)"
    st_compose stop postgres redis minio
    ;;
  all)
    for s in "${ST_SERVICES[@]}"; do st_stop_service "$s"; done
    st_log "stopping postgres + redis + minio (data volumes are kept)"
    st_compose stop postgres redis minio
    ;;
  *)
    echo "usage: st stop <api|worker|web|apps|deps|all>" >&2
    exit 1
    ;;
esac
