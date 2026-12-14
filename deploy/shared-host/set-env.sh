#!/usr/bin/env bash
# set-env.sh NAME — sets NAME=<one line read on stdin> in deploy/.env.prod (mode 600), replacing an
# earlier line of that name. The value never appears in argv, `ps`, the shell history or a log.
# ADR 0054: fed by `st secret push NAME holiday` from the local Vault (ADR 0016).
set -euo pipefail
name="${1:-}"
if [[ ! "$name" =~ ^[A-Z][A-Z0-9_]{1,63}$ ]]; then
  echo "usage: set-env.sh NAME   (the value on stdin)" >&2
  exit 2
fi
file="$(cd "$(dirname "$0")/.." && pwd)/.env.prod"
[ -f "$file" ] || { echo "$file is missing" >&2; exit 1; }
value=""
IFS= read -r value || true
# Docker Compose reads the file as is: no quotes, spaces or `$` (interpolation) in a value.
if [[ ! "$value" =~ ^[A-Za-z0-9+/=._-]+$ ]]; then
  value=""
  echo "empty value or unexpected characters; nothing changed" >&2
  exit 1
fi
tmp="$(mktemp "$file.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
chmod 600 "$tmp"
chown --reference="$file" "$tmp"
grep -v "^${name}=" "$file" >"$tmp" || true
printf '%s=%s\n' "$name" "$value" >>"$tmp"
value=""
mv "$tmp" "$file"
trap - EXIT
echo "$name set in deploy/.env.prod; restart the services that read it (stylist up -d api)"
