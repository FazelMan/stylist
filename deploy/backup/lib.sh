#!/usr/bin/env bash
# Shared helpers of backup.sh and restore-test.sh (M1.12 task 3). Sourced, not run.

MC_IMAGE='pgsty/mc@sha256:b532278b7a3747dbab6fe45eebb40a653efa704e6758e24e9d9ec54fc96c1800'

die() { printf 'error: %s\n' "$*" >&2; exit 1; }
say() { printf '[%s] %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

# Moves the password out of DATABASE_URL into PGPASSWORD, so pg_dump, pg_restore and psql never
# carry it on their command line (visible in `ps`). A password with URL escapes (%xx) belongs in
# PGPASSWORD or ~/.pgpass directly instead.
pg_env() {
  local re='^(postgres(ql)?://[^:/@]+):([^@]*)@(.*)$'
  if [[ "$DATABASE_URL" =~ $re ]]; then
    export PGPASSWORD="${BASH_REMATCH[3]}"
    DATABASE_URL="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
  fi
}

require_env() {
  local name
  for name in "$@"; do
    [ -n "${!name:-}" ] || die "$name is not set"
  done
}

# Runs MinIO's `mc` with an alias `src` for S3_ENDPOINT. Uses a local mc when present, otherwise
# the pinned image (localhost is rewritten to the Docker host). Credentials go through the
# MC_HOST_src variable, never on a command line.
mc_run() {
  local endpoint="$S3_ENDPOINT" scheme host
  scheme="${endpoint%%://*}"
  host="${endpoint#*://}"
  if command -v mc >/dev/null 2>&1; then
    MC_HOST_src="${scheme}://${S3_ACCESS_KEY}:${S3_SECRET_KEY}@${host}" mc "$@"
  else
    host="${host/localhost/host.docker.internal}"
    host="${host/127.0.0.1/host.docker.internal}"
    MC_HOST_src="${scheme}://${S3_ACCESS_KEY}:${S3_SECRET_KEY}@${host}" docker run --rm -i \
      --add-host host.docker.internal:host-gateway -e MC_HOST_src \
      -v "${MC_WORKDIR:?}:/work" -w /work "$MC_IMAGE" "$@"
  fi
}

# Exact row count of every table in the public schema, one "table count" line each, sorted.
# Tables whose data pg_dump leaves out do not exist; every table has a COPY block, even empty.
row_counts() {
  local url="$1"
  psql "$url" -Atq -v ON_ERROR_STOP=1 <<'SQL'
SELECT format('SELECT %L || '' '' || count(*) FROM ONLY public.%I;', c.relname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'  -- partitions counted alone, not their parent
ORDER BY c.relname
\gexec
SQL
}

# Row count of every table inside a custom-format dump: the counts of the dump's own snapshot, so
# writes during or after the backup never make the restore test fail. "table count" lines, sorted.
dump_row_counts() {
  pg_restore --data-only --file=- "$1" | awk '
    /^COPY / { t = $2; sub(/^public\./, "", t); gsub(/"/, "", t); n = 0; inside = 1; next }
    inside && /^\\\.$/ { print t " " n; inside = 0; next }
    inside { n++ }
  ' | LC_ALL=C sort
}
