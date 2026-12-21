#!/usr/bin/env bash
# Local end-to-end test bed: Stylist on this Mac + the Holiday staging copy of holiday-tricot.com.
#   tools/holiday-local/up.sh stylist   api + worker (real APINEX, production scope) + web (next start)
#   tools/holiday-local/up.sh wp        staging WordPress + TLS gateway + bridge + plugin
#   tools/holiday-local/up.sh worker    restarts only the worker (same env; an API sync keeps running)
#   tools/holiday-local/up.sh web       rebuilds and restarts only the web
#   tools/holiday-local/up.sh down      stops both (data stays: Postgres volume, ~/holiday-wp-staging)
# Nothing is published beyond 127.0.0.1; WordPress still has no internet (only the gateway).
# Panel login (owner rule 2026-12-20): on this bed the agent logs in by itself as the owner,
# 09122132389, without asking; no SMS is sent (SMS_PROVIDER=fake). The code is in
# ~/.stylist-run/logs/api.log, the line with context FakeSms (field devCode). Local bed only,
# never the production server.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
holiday_repo="${HOLIDAY_REPO:-$HOME/Documents/repos/other/holiday}"
staging="${STAGING_DIR:-$HOME/holiday-wp-staging}"
certs="${BRIDGE_CERTS:-$HOME/.stylist-local/holiday-bridge/certs}"
run_dir="$HOME/.stylist-run"
cache="${BRIDGE_CACHE:-$HOME/.stylist-local/holiday-bridge/uploads-cache}"
export PATH="$HOME/.nvm/versions/node/v24.13.1/bin:$PATH"

log() { printf '[holiday-local] %s\n' "$*"; }
die() { printf '[holiday-local] %s\n' "$*" >&2; exit 1; }

make_certs() {
  mkdir -p "$certs"
  chmod 700 "$certs"
  [ -f "$certs/server.crt" ] && return 0
  log "making a local CA and a certificate for stylist-gw"
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=Stylist local bridge CA" \
    -keyout "$certs/ca.key" -out "$certs/ca.pem" >/dev/null 2>&1
  openssl req -newkey rsa:2048 -nodes -subj "/CN=stylist-gw" \
    -keyout "$certs/server.key" -out "$certs/server.csr" >/dev/null 2>&1
  printf 'subjectAltName=DNS:stylist-gw\nextendedKeyUsage=serverAuth\n' >"$certs/ext.cnf"
  openssl x509 -req -in "$certs/server.csr" -CA "$certs/ca.pem" -CAkey "$certs/ca.key" -CAcreateserial \
    -days 365 -extfile "$certs/ext.cnf" -out "$certs/server.crt" >/dev/null 2>&1
  chmod 644 "$certs/server.crt" "$certs/server.key" "$certs/ca.pem"
}

wp_compose() {
  BRIDGE_DIR="$here" BRIDGE_CERTS="$certs" BRIDGE_CACHE="$cache" STAGING_DIR="$staging" docker compose -p holiday-wp-staging \
    -f "$holiday_repo/deploy/wp-staging/compose.yml" -f "$here/compose.bridge.yml" "$@"
}

wp_up() {
  [ -d "$staging/site/wp-content" ] || { echo "no staging copy in $staging" >&2; exit 1; }
  make_certs
  mkdir -p "$cache"
  local mu="$staging/site/wp-content/mu-plugins"
  mkdir -p "$mu/faic-local-bridge"
  cp "$here/faic-local-bridge.php" "$mu/faic-local-bridge.php"
  cp "$certs/ca.pem" "$mu/faic-local-bridge/ca.pem"
  log "copying the plugin (apps/wp-plugin/fashion-ai-connector, without tests)"
  rsync -a --delete --exclude tests --exclude phpunit.xml.dist \
    "$repo/apps/wp-plugin/fashion-ai-connector/" "$staging/site/wp-content/plugins/fashion-ai-connector/"
  wp_compose up -d
  log "WordPress: http://localhost:8090  (platform address for the plugin: https://stylist-gw)"
}

start_bg() {
  local name="$1"
  shift
  mkdir -p "$run_dir/logs"
  if [ -f "$run_dir/$name.pid" ]; then
    kill -- -"$(cat "$run_dir/$name.pid")" 2>/dev/null || kill "$(cat "$run_dir/$name.pid")" 2>/dev/null || true
  fi
  : >"$run_dir/logs/$name.log"
  set -m
  (cd "$repo" && exec "$@") >>"$run_dir/logs/$name.log" 2>&1 </dev/null &
  echo $! >"$run_dir/$name.pid"
  set +m
  disown 2>/dev/null || true
  log "started $name (pid $(cat "$run_dir/$name.pid")) → $run_dir/logs/$name.log"
}

stylist_env() {
  # Secrets (APINEX key and the rest) from the local vault, as `st run` does.
  # shellcheck source=/dev/null
  source "$repo/scripts/st/lib/common.sh"
  # shellcheck source=/dev/null
  source "$repo/scripts/st/lib/vault.sh"
  st_vault_up >/dev/null
  st_secrets_export
  # Production behaviour where it matters: real provider, the production worker scope with the
  # studio dress route, features.v2 defaults. Development only where this bed needs it: OTP in
  # the API log (FakeSmsProvider) and http to the staging copy on 127.0.0.1.
  export FAKE_PROVIDER=false WORKER_SCOPE=media_stylist WORKER_STUDIO_DRESS=true WORKER_STUDIO_RESTYLE=true \
    SMS_PROVIDER=fake WOO_ALLOW_HTTP=true PUBLIC_API_URL=https://stylist-gw \
    PAYMENT_GATEWAY=fake   # as on the server today (no Zarinpal): wallet credits count
  # The worker image on the server carries the ADR 0043 QC models. Without them the worker still
  # runs, but the colour check falls back to the image centre (a trouser job is then compared with
  # the shirt) and face_preservation/safety are skipped: not a production test. Refuse instead.
  # ADR 0075 as on the server: AI accounts and proxy members in the local Vault (KV prefix
  # «stylist», beside the dev env at stylist/dev) with a token of the API policy only; the worker
  # asks the API for an account key on a unix socket and keeps APINEX_API_KEY as the fallback.
  mkdir -p "$run_dir"
  chmod 700 "$run_dir"
  st_vault_cli policy write stylist-api "$repo/deploy/vault/policies/stylist-api.hcl" >/dev/null
  st_vault_cli policy write stylist-egress "$repo/deploy/vault/policies/stylist-egress.hcl" >/dev/null
  if ! ST_VAULT_TOKEN="$(cat "$run_dir/vault-api-token" 2>/dev/null)" st_vault_cli token lookup >/dev/null 2>&1; then
    (umask 077 && st_vault_cli token create -policy=stylist-api -period=768h -orphan -field=token \
      >"$run_dir/vault-api-token")
  fi
  export VAULT_ADDR="$ST_VAULT_ADDR" VAULT_TOKEN_FILE="$run_dir/vault-api-token" \
    APINEX_SOCKET="$run_dir/apinex.sock"
  local models="${LOCAL_MODELS_DIR:-$repo/apps/ai-worker/models}" m
  for m in face_yunet/face_detection_yunet_2023mar.onnx face_sface/face_recognition_sface_2021dec.onnx \
    nsfw_vit_224/model_int8.onnx; do
    [ -f "$models/$m" ] || die "QC model $m missing: (cd apps/ai-worker && uv run python scripts/fetch_models.py)"
  done
}

stylist_up() {
  stylist_env
  # Built output as on the server (node dist/main.js), not tsx watch: decorator metadata and file
  # responses behave as in production, and an edit does not restart the API mid-sync.
  (cd "$repo" && pnpm -s exec turbo run build --output-logs=errors-only \
    --filter='@stylist/api' --filter='@stylist/web')
  # .env as `pnpm dev` reads it; variables already set above win (node --env-file never overrides).
  start_bg api bash -c 'cd apps/api && exec node --env-file-if-exists=../../.env dist/main.js'
  start_bg worker pnpm --filter @stylist/ai-worker dev
  start_bg web pnpm --filter @stylist/web start
  log "web http://localhost:3000  api http://localhost:4000/v1/health"
}

case "${1:-}" in
  wp) wp_up ;;
  stylist) stylist_up ;;
  worker) stylist_env && start_bg worker pnpm --filter @stylist/ai-worker dev ;;
  web)
    (cd "$repo" && pnpm -s exec turbo run build --output-logs=errors-only --filter='@stylist/web')
    start_bg web pnpm --filter @stylist/web start
    ;;
  down)
    wp_compose down
    for n in api worker web; do
      [ -f "$run_dir/$n.pid" ] && { kill -- -"$(cat "$run_dir/$n.pid")" 2>/dev/null || true; }
    done
    ;;
  *) sed -n 2,8p "$0" >&2; exit 1 ;;
esac
