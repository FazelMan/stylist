#!/usr/bin/env bash
# Restore test (M1.12 task 3): decrypts a backup archive (the newest in BACKUP_DIR unless one is
# given), restores the database into a throwaway database on the same server and compares every
# table's row count with the counts taken at backup time; the bucket mirror is checked the same
# way. The live database and buckets are only read. Exits non-zero on any difference.
#
# Env: DATABASE_URL (server to restore on; its database is never written), BACKUP_DIR,
#      BACKUP_PASSPHRASE_FILE. Usage: restore-test.sh [archive.tar.gpg]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
source "$here/lib.sh"

require_env DATABASE_URL BACKUP_DIR BACKUP_PASSPHRASE_FILE
pg_env
archive="${1:-$(find "${BACKUP_DIR:?}" -maxdepth 1 -type f -name 'stylist-*.tar.gpg' | sort | tail -n 1)}"
[ -n "$archive" ] && [ -f "$archive" ] || die "no backup archive found"

work="$(mktemp -d "${TMPDIR:-/tmp}/stylist-restore.XXXXXX")"
scratch_db="stylist_restore_test_$(date -u +%s)"
admin_url="${DATABASE_URL%/*}/postgres"
scratch_url="${DATABASE_URL%/*}/$scratch_db"
cleanup() {
  psql "$admin_url" -q -c "DROP DATABASE IF EXISTS \"$scratch_db\" WITH (FORCE)" >/dev/null 2>&1 || true
  rm -rf -- "${work:?}"
}
trap cleanup EXIT

say "decrypt $(basename "$archive")"
gpg --batch --quiet --pinentry-mode loopback --decrypt \
  --passphrase-file "$BACKUP_PASSPHRASE_FILE" "$archive" | tar -C "$work" -xf -

say "restore into $scratch_db"
psql "$admin_url" -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$scratch_db\""
pg_restore --no-owner --no-acl --exit-on-error --dbname="$scratch_url" "$work/db.dump"

say "compare row counts"
row_counts "$scratch_url" | LC_ALL=C sort >"$work/restored-counts.txt"
if ! diff -u "$work/row-counts.txt" "$work/restored-counts.txt"; then
  die "restored row counts differ from the backup"
fi
tables="$(wc -l <"$work/row-counts.txt" | tr -d ' ')"
rows="$(awk '{s+=$2} END {print s+0}' "$work/row-counts.txt")"

say "compare bucket objects"
(cd "$work" && { [ -d s3 ] && find s3 -type f | sed 's|^s3/||; s|/.*||' | sort | uniq -c \
  | awk '{print $2" "$1}'; } || true) >"$work/restored-objects.txt"
diff -u "$work/object-counts.txt" "$work/restored-objects.txt" \
  || die "bucket objects in the archive differ from the backup listing"
objects="$(awk '{s+=$2} END {print s+0}' "$work/object-counts.txt")"

say "OK: $tables tables, $rows rows, $objects objects restored from $(basename "$archive")"
