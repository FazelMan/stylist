#!/usr/bin/env bash
# One-time Vault setup on the server (ADR 0075), as root, after `--profile vault up -d vault`:
#   sudo deploy/vault/bootstrap.sh
# Initialises Vault with one key share, keeps the unseal key in /etc/stylist-vault/unseal/key
# (read only by the vault-unseal sidecar), enables KV v2 at secret/, writes the two policies,
# creates periodic tokens for the API (read/write) and the egress service (read-only), stores them
# in /etc/stylist-vault/{api,egress}/token and revokes the root token. Prints no secret.
# Re-running on an initialised Vault only refreshes the policies (needs VAULT_TOKEN in the env).
set -euo pipefail
cd "$(dirname "$0")/../.."
compose=(docker compose -f deploy/docker-compose.prod.yml -f deploy/docker-compose.shared-host.yml
  --env-file deploy/.env.prod --profile vault)
API_UID="${API_UID:-1000}"       # user `node` of deploy/node.Dockerfile
EGRESS_UID="${EGRESS_UID:-10002}" # user `egress` of deploy/egress.Dockerfile
dir=/etc/stylist-vault
vault() { "${compose[@]}" exec -T -e VAULT_ADDR=http://127.0.0.1:8200 -e VAULT_TOKEN vault vault "$@"; }

install -d -m 755 "$dir"
install -d -m 700 -o root -g root "$dir/unseal"
install -d -m 700 -o "$API_UID" "$dir/api"
install -d -m 700 -o "$EGRESS_UID" "$dir/egress"

if vault status -format=json 2>/dev/null | grep -q '"initialized": true'; then
  [ -n "${VAULT_TOKEN:-}" ] || { echo "Vault is initialised: export VAULT_TOKEN (an admin token) to refresh policies" >&2; exit 1; }
else
  init="$(vault operator init -key-shares=1 -key-threshold=1 -format=json)"
  umask 077
  printf %s "$init" | python3 -c 'import json,sys; print(json.load(sys.stdin)["unseal_keys_b64"][0])' >"$dir/unseal/key"
  VAULT_TOKEN="$(printf %s "$init" | python3 -c 'import json,sys; print(json.load(sys.stdin)["root_token"])')"
  export VAULT_TOKEN
  init=""
  vault write sys/unseal key=- <"$dir/unseal/key" >/dev/null # stdin: never in argv
  vault secrets enable -path=secret kv-v2 >/dev/null
  echo "vault initialised; unseal key in $dir/unseal/key"
fi

for p in stylist-api stylist-egress; do
  vault policy write "$p" - <"deploy/vault/policies/$p.hcl" >/dev/null
done
echo "policies written"

issue() { # $1 policy, $2 file, $3 uid
  [ -s "$2" ] && { echo "$2 exists, kept"; return; }
  umask 077
  vault token create -policy="$1" -period=768h -orphan -field=token >"$2"
  chown "$3" "$2"
  chmod 400 "$2"
  echo "token for $1 → $2"
}
issue stylist-api "$dir/api/token" "$API_UID"
issue stylist-egress "$dir/egress/token" "$EGRESS_UID"

if [ -z "${KEEP_ROOT:-}" ]; then
  # The token used here (the root token on the first run) is not needed by anything.
  vault token revoke -self >/dev/null && echo "setup token revoked (vault operator generate-root makes a new root)"
fi
