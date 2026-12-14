# vault.sh — local Vault helpers for `st` (ADR 0016). Sourced after common.sh.
#
# Secrets live in KV v2 at secret/stylist/dev (one key per env variable name). The unseal key and
# the root token of this local, development-only Vault live in the macOS Keychain under the
# service "stylist-vault". Secret values never go through argv, logs or files: `st secret set`
# reads them from the terminal and pipes them to `vault kv … NAME=-` on stdin.

ST_VAULT_ADDR="${ST_VAULT_ADDR:-http://127.0.0.1:8210}"
ST_VAULT_KEYCHAIN="stylist-vault"
ST_VAULT_PATH="stylist/dev"
ST_SECRET_NAME_RE='^[A-Z][A-Z0-9_]{1,63}$'

st_vault_cli() {
  command -v vault >/dev/null 2>&1 || st_die "vault CLI not found (brew install hashicorp/tap/vault)"
  VAULT_ADDR="$ST_VAULT_ADDR" VAULT_TOKEN="${ST_VAULT_TOKEN:-}" vault "$@"
}

st_keychain_get() {
  security find-generic-password -s "$ST_VAULT_KEYCHAIN" -a "$1" -w 2>/dev/null
}

# Reads the value from stdin and hands it to `security -i` (commands on stdin), so it never appears
# in argv or `ps`. Values here are a base64 unseal key and a Vault token: no quotes or spaces.
st_keychain_put() {
  local account="$1" value
  IFS= read -r value
  [[ "$value" =~ ^[A-Za-z0-9+/=._-]+$ ]] || st_die "unexpected characters in the $account value"
  printf 'add-generic-password -U -s %s -a %s -w %s\n' "$ST_VAULT_KEYCHAIN" "$account" "$value" |
    security -i >/dev/null
  value=""
}

st_vault_status_json() {
  st_vault_cli status -format=json 2>/dev/null || true
}

st_vault_field() {
  python3 -c 'import json,sys
try:
    print(str(json.load(sys.stdin).get(sys.argv[1], "")).lower())
except Exception:
    print("")' "$1"
}

# Starts the container; on the first start initialises Vault (1 key share), stores the unseal key
# and root token in the Keychain and enables KV v2 at secret/. Then unseals it.
st_vault_up() {
  st_compose up -d vault >/dev/null
  local i
  for ((i = 0; i < 60; i++)); do
    [ -n "$(st_vault_status_json)" ] && break
    sleep 0.5
  done
  local status initialized sealed
  status="$(st_vault_status_json)"
  [ -n "$status" ] || st_die "vault did not answer on $ST_VAULT_ADDR (st logs: docker compose logs vault)"
  initialized="$(printf %s "$status" | st_vault_field initialized)"
  if [[ "$initialized" != true ]]; then
    st_log "initialising the local vault (first start)"
    local init
    init="$(st_vault_cli operator init -key-shares=1 -key-threshold=1 -format=json)"
    printf %s "$init" | python3 -c 'import json,sys; print(json.load(sys.stdin)["unseal_keys_b64"][0])' |
      st_keychain_put unseal-key
    printf %s "$init" | python3 -c 'import json,sys; print(json.load(sys.stdin)["root_token"])' |
      st_keychain_put root-token
    init=""
    st_log "unseal key and root token stored in the Keychain (service $ST_VAULT_KEYCHAIN)"
  fi
  sealed="$(st_vault_status_json | st_vault_field sealed)"
  if [[ "$sealed" == true ]]; then
    local key
    key="$(st_keychain_get unseal-key)" || st_die "unseal key not in the Keychain ($ST_VAULT_KEYCHAIN/unseal-key)"
    # Through the HTTP API with the body on stdin: the key never appears in argv.
    printf '{"key":"%s"}' "$key" |
      curl -fsS -X PUT --data @- "$ST_VAULT_ADDR/v1/sys/unseal" >/dev/null ||
      st_die "unseal failed"
    key=""
  fi
  ST_VAULT_TOKEN="$(st_keychain_get root-token)" || st_die "root token not in the Keychain ($ST_VAULT_KEYCHAIN/root-token)"
  export ST_VAULT_TOKEN
  if ! st_vault_cli secrets list -format=json | python3 -c 'import json,sys; sys.exit(0 if "secret/" in json.load(sys.stdin) else 1)'; then
    st_vault_cli secrets enable -path=secret kv-v2 >/dev/null
  fi
}

# Names of the stored secrets (never values), one per line.
st_secret_names() {
  # An empty vault has no secret/stylist/dev yet: `kv get` exits 2, which is not an error here.
  { st_vault_cli kv get -mount=secret -format=json "$ST_VAULT_PATH" 2>/dev/null || true; } |
    python3 -c 'import json,sys
try:
    data = json.load(sys.stdin)["data"]["data"] or {}
except Exception:
    data = {}
for k in sorted(data):
    print(k)'
}

# Asks for the value on the terminal (hidden) and stores it.
st_secret_set() {
  local name="$1" value again
  [[ "$name" =~ $ST_SECRET_NAME_RE ]] || st_die "secret names look like APINEX_API_KEY"
  [ -r /dev/tty ] || st_die "st secret set needs a terminal"
  printf 'value for %s (hidden): ' "$name" >/dev/tty
  IFS= read -rs value </dev/tty
  printf '\nagain: ' >/dev/tty
  IFS= read -rs again </dev/tty
  printf '\n' >/dev/tty
  [ -n "$value" ] || st_die "empty value, nothing stored"
  [ "$value" == "$again" ] || st_die "the two values differ, nothing stored"
  again=""
  if [ -n "$(st_secret_names)" ]; then
    printf %s "$value" | st_vault_cli kv patch -mount=secret "$ST_VAULT_PATH" "$name=-" >/dev/null
  else
    printf %s "$value" | st_vault_cli kv put -mount=secret "$ST_VAULT_PATH" "$name=-" >/dev/null
  fi
  value=""
  st_log "$name stored in vault (secret/$ST_VAULT_PATH)"
}

# Stores a random value under NAME unless one is there (passwords of local services, M1.13). The
# value goes from openssl to vault on a pipe; it is never printed.
st_secret_ensure_random() {
  local name="$1"
  [[ "$name" =~ $ST_SECRET_NAME_RE ]] || st_die "secret names look like APINEX_API_KEY"
  local names
  names="$(st_secret_names)"
  if printf '%s\n' "$names" | grep -qx "$name"; then return 0; fi
  if [ -n "$names" ]; then
    openssl rand -hex 24 | tr -d '\n' | st_vault_cli kv patch -mount=secret "$ST_VAULT_PATH" "$name=-" >/dev/null
  else
    openssl rand -hex 24 | tr -d '\n' | st_vault_cli kv put -mount=secret "$ST_VAULT_PATH" "$name=-" >/dev/null
  fi
  st_log "$name generated and stored in vault"
}

# Stores the value read from stdin under NAME (create or patch). Never in argv.
st_secret_put_stdin() {
  local name="$1"
  [[ "$name" =~ $ST_SECRET_NAME_RE ]] || st_die "secret names look like APINEX_API_KEY"
  if [ -n "$(st_secret_names)" ]; then
    st_vault_cli kv patch -mount=secret "$ST_VAULT_PATH" "$name=-" >/dev/null
  else
    st_vault_cli kv put -mount=secret "$ST_VAULT_PATH" "$name=-" >/dev/null
  fi
}

# Prints one value to the terminal only (/dev/tty), never to stdout or a pipe.
st_secret_show() {
  local name="$1"
  [[ "$name" =~ $ST_SECRET_NAME_RE ]] || st_die "secret names look like APINEX_API_KEY"
  [ -w /dev/tty ] || st_die "st secret show needs a terminal"
  st_vault_cli kv get -mount=secret -field="$name" "$ST_VAULT_PATH" >/dev/tty 2>/dev/null ||
    st_die "$name is not in vault"
  printf '\n' >/dev/tty
}

# ADR 0054: one value from the Vault to the server's deploy/.env.prod, through a pipe only (never
# argv, a file or the terminal); deploy/shared-host/set-env.sh on the server writes it (mode 600).
st_secret_push() {
  local name="$1" host="$2"
  [[ "$name" =~ $ST_SECRET_NAME_RE ]] || st_die "secret names look like APINEX_API_KEY"
  [[ "$host" =~ ^[A-Za-z0-9._@-]+$ ]] || st_die "unexpected ssh host"
  st_secret_names | grep -qx "$name" || st_die "$name is not in vault (st secret set $name)"
  st_vault_cli kv get -mount=secret -field="$name" "$ST_VAULT_PATH" |
    ssh "$host" "/srv/stylist/deploy/shared-host/set-env.sh $name"
}

st_secret_rm() {
  local name="$1"
  [[ "$name" =~ $ST_SECRET_NAME_RE ]] || st_die "secret names look like APINEX_API_KEY"
  st_vault_cli kv get -mount=secret -format=json "$ST_VAULT_PATH" |
    python3 -c 'import json,sys
data = json.load(sys.stdin)["data"]["data"] or {}
data.pop(sys.argv[1], None)
print(json.dumps(data))' "$name" |
    st_vault_cli kv put -mount=secret "$ST_VAULT_PATH" - >/dev/null
  st_log "$name removed from vault"
}

# Exports every stored secret into this shell's environment (the env wins over .env for both
# `node --env-file` and `uv run --env-file`). Silent when the vault holds nothing.
st_secrets_export() {
  local name value
  while IFS= read -r -d '' name && IFS= read -r -d '' value; do
    [[ "$name" =~ $ST_SECRET_NAME_RE ]] || continue
    export "$name=$value"
  done < <({ st_vault_cli kv get -mount=secret -format=json "$ST_VAULT_PATH" 2>/dev/null || true; } |
    python3 -c 'import json,sys
try:
    data = json.load(sys.stdin)["data"]["data"] or {}
except Exception:
    data = {}
for k, v in data.items():
    sys.stdout.write(k + "\0" + str(v) + "\0")')
  value=""
}
