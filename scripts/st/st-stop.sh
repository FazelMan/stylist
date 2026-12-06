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
  obs)
    st_log "stopping prometheus + grafana (data volumes are kept)"
    st_compose --profile observability stop prometheus grafana
    ;;
  deps)
    st_log "stopping postgres + redis + minio (data volumes are kept)"
    st_compose stop postgres redis minio
    ;;
  all)
    for s in "${ST_SERVICES[@]}"; do st_stop_service "$s"; done
    st_log "stopping postgres + redis + minio + prometheus + grafana (data volumes are kept)"
    st_compose --profile observability stop prometheus grafana postgres redis minio
    ;;
  *)
    echo "usage: st stop <api|worker|web|apps|deps|obs|all>" >&2
    exit 1
    ;;
esac
