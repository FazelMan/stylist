#!/usr/bin/env bash
# Nightly backup (M1.12 task 3, docs/04): one encrypted archive with
#   - db.dump: pg_dump of the whole database (custom format),
#   - s3/<bucket>/: a mirror of each kept bucket.
# The shopper photo bucket (S3_BUCKET_SHOPPER) is never backed up: shopper photos live at most
# 30 days and must not survive their deletion in a backup (CLAUDE.md rule 7).
# The archive is encrypted with GPG (AES-256, symmetric) using the passphrase in
# BACKUP_PASSPHRASE_FILE; keep that file off this server as well (password manager).
#
# Env: DATABASE_URL, S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET_PUBLIC,
#      S3_BUCKET_PRIVATE, BACKUP_DIR, BACKUP_PASSPHRASE_FILE, BACKUP_KEEP_DAYS (default 14).
# Cron example: 30 2 * * *  /srv/stylist/deploy/backup/backup.sh >> /var/log/stylist-backup.log 2>&1
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib.sh
source "$here/lib.sh"

require_env DATABASE_URL S3_ENDPOINT S3_ACCESS_KEY S3_SECRET_KEY S3_BUCKET_PUBLIC \
  S3_BUCKET_PRIVATE BACKUP_DIR BACKUP_PASSPHRASE_FILE
pg_env
[ -r "$BACKUP_PASSPHRASE_FILE" ] || die "BACKUP_PASSPHRASE_FILE is not readable"
keep_days="${BACKUP_KEEP_DAYS:-14}"
[[ "$keep_days" =~ ^[0-9]+$ ]] || die "BACKUP_KEEP_DAYS must be a number"
mkdir -p "$BACKUP_DIR"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
work="$(mktemp -d "${TMPDIR:-/tmp}/stylist-backup.XXXXXX")"
trap 'rm -rf -- "${work:?}"' EXIT
export MC_WORKDIR="$work"

say "database dump"
pg_dump --format=custom --no-owner --no-acl --file="$work/db.dump" "$DATABASE_URL"

for bucket in "$S3_BUCKET_PUBLIC" "$S3_BUCKET_PRIVATE"; do
  [ "$bucket" != "${S3_BUCKET_SHOPPER:-shopper-private}" ] || die "refusing to back up $bucket"
  say "mirror bucket $bucket"
  mkdir -p "$work/s3/$bucket"
  # "./s3/…": a bare "s3/…" would be mc's built-in AWS alias.
  (cd "$work" && mc_run mirror --quiet --overwrite "src/$bucket" "./s3/$bucket" >/dev/null)
  # mc mirror can exit 0 after a listing error: the copy must hold every object of the bucket.
  remote="$(cd "$work" && mc_run ls --recursive "src/$bucket" | wc -l | tr -d ' ')"
  local_n="$(find "$work/s3/$bucket" -type f | wc -l | tr -d ' ')"
  [ "$remote" = "$local_n" ] || die "bucket $bucket: $remote objects, $local_n copied"
done

say "counts for the restore test (from the dump's own snapshot)"
dump_row_counts "$work/db.dump" >"$work/row-counts.txt"
(cd "$work" && find s3 -type f | sed 's|^s3/||; s|/.*||' | sort | uniq -c \
  | awk '{print $2" "$1}') >"$work/object-counts.txt"

out="$BACKUP_DIR/stylist-$stamp.tar.gpg"
say "encrypt to $out"
tar -C "$work" -cf - db.dump s3 row-counts.txt object-counts.txt \
  | gpg --batch --yes --quiet --pinentry-mode loopback --symmetric --cipher-algo AES256 \
      --passphrase-file "$BACKUP_PASSPHRASE_FILE" --output "$out"
chmod 600 "$out"

say "remove archives older than $keep_days days"
find "${BACKUP_DIR:?}" -maxdepth 1 -type f -name 'stylist-*.tar.gpg' -mtime "+$keep_days" -delete

say "done: $(du -h "$out" | cut -f1) $out"
