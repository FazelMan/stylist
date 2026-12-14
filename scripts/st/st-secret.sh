#!/usr/bin/env bash
# st-secret.sh — the local Vault and the secrets in it (ADR 0016).
#
#   st vault up | status             start + unseal (first start: init, keys to the Keychain)
#   st secret set <NAME>             ask for the value on the terminal (hidden), store it
#   st secret list                   names only, never values
#   st secret rm <NAME>
#   st secret show <NAME>            print one value to the terminal only (e.g. Grafana login)
#   st secret push <NAME> <ssh-host> copy one value to the server's deploy/.env.prod (ADR 0054)
set -euo pipefail
_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$_dir/lib/common.sh"
# shellcheck source=lib/vault.sh
source "$_dir/lib/vault.sh"

usage() {
  cat >&2 <<'EOF2'
usage:
  st vault up | status
  st secret set <NAME>      e.g. st secret set APINEX_API_KEY
  st secret list
  st secret rm <NAME>
  st secret show <NAME>     terminal only, e.g. GRAFANA_ADMIN_PASSWORD
  st secret push <NAME> <ssh-host>   e.g. st secret push KAVENEGAR_API_KEY holiday
EOF2
  exit 1
}

case "${1:-} ${2:-}" in
  "vault up") st_vault_up && st_log "vault ready on $ST_VAULT_ADDR (unsealed)" ;;
  "vault status")
    status="$(st_vault_status_json)"
    if [ -z "$status" ]; then echo "vault: not running (st vault up)"; exit 0; fi
    echo "vault: $ST_VAULT_ADDR  initialized=$(printf %s "$status" | st_vault_field initialized)  sealed=$(printf %s "$status" | st_vault_field sealed)"
    ;;
  "secret set")
    [ -n "${3:-}" ] || usage
    st_vault_up
    st_secret_set "$3"
    ;;
  "secret list")
    st_vault_up
    names="$(st_secret_names)"
    if [ -n "$names" ]; then printf '%s\n' "$names"; else echo "(no secrets yet)"; fi
    ;;
  "secret rm")
    [ -n "${3:-}" ] || usage
    st_vault_up
    st_secret_rm "$3"
    ;;
  "secret show")
    [ -n "${3:-}" ] || usage
    st_vault_up
    st_secret_show "$3"
    ;;
  "secret push")
    [ -n "${3:-}" ] && [ -n "${4:-}" ] || usage
    st_vault_up
    st_secret_push "$3" "$4"
    ;;
  *) usage ;;
esac
