#!/usr/bin/env bash
# ADR 0075 end-to-end check of the egress service on this machine, with a real sing-box:
#   a local shadowsocks server (made-up password, NOT a production proxy) → egress container
#   (stylist-egress:dev) reading the local Postgres and the local Vault with a read-only token.
# It checks: the broken member is refused by `sing-box check`, the good one is checked through
# its probe inbound, manual mode switches the selector, and traffic on :8888 leaves through the
# shadowsocks server. Everything it adds (rows, Vault entries, containers) is removed at the end.
#   docker build -f deploy/egress.Dockerfile -t stylist-egress:dev . && tools/egress-e2e/run.sh
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
# shellcheck source=/dev/null
source "$repo/scripts/st/lib/common.sh"
# shellcheck source=/dev/null
source "$repo/scripts/st/lib/vault.sh"

SINGBOX_IMAGE='ghcr.io/sagernet/sing-box:v1.14.2@sha256:afbffd294c5eb3519cc7b4587299ef189bb0a2ca2f667cb6301fdb6b9bce9558'
net=egress-e2e
run="$(date +%s)"
good="e2e-good-$run"
bad="e2e-bad-$run"
work="$(mktemp -d)"
chmod 700 "$work"

st_vault_up >/dev/null
# Setup and checks run as the local superuser inside the dev Postgres container; the egress
# service itself gets its own least-privilege role (migration 20261231170000) with a password
# generated for this run and removed again at the end.
sql() { docker exec -i stylist-postgres-1 psql -U stylist -d stylist -v ON_ERROR_STOP=1 -qtAX -c "$1"; }
db_password="$(openssl rand -hex 24)"
sql "ALTER ROLE stylist_egress LOGIN PASSWORD '$db_password'" >/dev/null

# The whole runtime row (mode, selection, heartbeat, switch history) goes back as it was: the
# console's switch history must not keep rows that name this run's deleted proxies.
saved_runtime="$(sql "SELECT row_to_json(r)::text FROM egress_runtime r WHERE id = 1")"

cleanup() {
  set +e
  [ -n "${KEEP:-}" ] || docker rm -f egress-e2e egress-e2e-ss >/dev/null 2>&1
  docker network rm "$net" >/dev/null 2>&1
  for id in "$good" "$bad"; do
    st_vault_cli kv metadata delete -mount=secret "stylist/egress/$id" >/dev/null 2>&1
  done
  sql "DELETE FROM egress_proxies WHERE id IN ('$good', '$bad')" >/dev/null
  sql "ALTER ROLE stylist_egress NOLOGIN PASSWORD NULL" >/dev/null
  if [ -n "$saved_runtime" ]; then
    sql "UPDATE egress_runtime t SET mode = s.mode, \"selectedProxyId\" = s.\"selectedProxyId\",
      \"selectedAt\" = s.\"selectedAt\", \"selectedReason\" = s.\"selectedReason\",
      \"heartbeatAt\" = s.\"heartbeatAt\", \"checkRequestedAt\" = s.\"checkRequestedAt\",
      switches = s.switches, \"configErrors\" = s.\"configErrors\"
      FROM json_populate_record(NULL::egress_runtime, \$rt\$${saved_runtime}\$rt\$) s WHERE t.id = 1" >/dev/null
  else
    sql "DELETE FROM egress_runtime WHERE id = 1" >/dev/null
  fi
  rm -rf "$work"
}
trap cleanup EXIT

say() { printf '\n== %s\n' "$*"; }
fail() {
  printf 'FAIL: %s\n' "$*" >&2
  docker logs egress-e2e 2>&1 | grep -v 'HTTP Request' | tail -30 >&2 || true
  docker inspect -f 'egress container: {{.State.Status}} exit={{.State.ExitCode}}' egress-e2e >&2 || true
  exit 1
}

say "vault: egress policy and a 30-minute read-only token"
st_vault_cli policy write stylist-egress "$repo/deploy/vault/policies/stylist-egress.hcl" >/dev/null
st_vault_cli token create -policy=stylist-egress -ttl=30m -field=token >"$work/token"
chmod 644 "$work/token" # read by uid 10002 in the container; the directory stays 700

say "local shadowsocks server (test password, generated now)"
password="$(openssl rand -base64 32)"
cat >"$work/server.json" <<EOF
{"log":{"level":"info"},
 "inbounds":[{"type":"shadowsocks","listen":"0.0.0.0","listen_port":8388,
   "method":"2022-blake3-aes-256-gcm","password":"$password"}],
 "outbounds":[{"type":"direct"}]}
EOF
chmod 644 "$work/server.json"
docker network create "$net" >/dev/null
docker run -d --name egress-e2e-ss --network "$net" -v "$work/server.json:/etc/sb.json:ro" \
  "$SINGBOX_IMAGE" run -c /etc/sb.json >/dev/null

say "two proxies: one good, one sing-box must refuse"
sql "INSERT INTO egress_proxies (id, name, type, host, port, \"updatedAt\") VALUES
  ('$good', 'e2e ss $run', 'shadowsocks', 'egress-e2e-ss', 8388, now()),
  ('$bad', 'e2e bad $run', 'shadowsocks', 'egress-e2e-ss', 8388, now())" >/dev/null
python3 -c 'import json,sys; print(json.dumps({"type":"shadowsocks","server":"egress-e2e-ss","server_port":8388,"method":"2022-blake3-aes-256-gcm","password":sys.argv[1]}))' "$password" |
  st_vault_cli kv put -mount=secret "stylist/egress/$good" kind=outbound config=- >/dev/null
echo '{"type":"shadowsocks","server":"egress-e2e-ss","server_port":8388,"method":"no-such-cipher","password":"x"}' |
  st_vault_cli kv put -mount=secret "stylist/egress/$bad" kind=outbound config=- >/dev/null
sql "UPDATE egress_runtime SET mode = 'AUTO', \"selectedProxyId\" = NULL WHERE id = 1" >/dev/null

say "egress service"
{
  printf 'DATABASE_URL=postgresql://stylist_egress:%s@host.docker.internal:5432/stylist\n' "$db_password"
  printf 'VAULT_ADDR=http://host.docker.internal:8210\nVAULT_TOKEN_FILE=/run/vault/token\n'
} >"$work/env"
chmod 600 "$work/env"
docker run -d --name egress-e2e --network "$net" --add-host host.docker.internal:host-gateway \
  --env-file "$work/env" -v "$work/token:/run/vault/token:ro" --read-only --tmpfs /tmp \
  -p 127.0.0.1:18888:8888 stylist-egress:dev >/dev/null
rm -f "$work/env"

wait_for() { # $1 = SQL returning 't' when done, $2 = seconds
  local i
  for ((i = 0; i < $2; i++)); do
    [ "$(sql "$1")" = t ] && return 0
    sleep 1
  done
  return 1
}

wait_for "SELECT coalesce(bool_or(\"okCount\" >= 1), false) FROM egress_health WHERE \"proxyId\" = '$good'" 180 ||
  { docker logs egress-e2e | tail -20; fail "no health row for the good proxy"; }
sql "SELECT 'health: ' || \"okCount\" || '/' || \"targetCount\" || ' latency ' || coalesce(\"latencyMs\"::text, '-') || ' ms' FROM egress_health WHERE \"proxyId\" = '$good'"
sql "SELECT string_agg(t->>'target' || ' ' || coalesce(t->>'status', t->>'error'), ', ') FROM egress_health, jsonb_array_elements(targets) t WHERE \"proxyId\" = '$good'"
[ "$(sql "SELECT \"okCount\" >= 1 FROM egress_health WHERE \"proxyId\" = '$good'")" = t ] ||
  fail "the good proxy opened no target"
[ "$(sql "SELECT \"configErrors\" ? '$bad' AND NOT \"configErrors\" ? '$good' FROM egress_runtime WHERE id = 1")" = t ] ||
  fail "sing-box check did not single out the broken member"
echo "broken member refused: $(sql "SELECT \"configErrors\"->>'$bad' FROM egress_runtime WHERE id = 1" | cut -c1-80)"
[ "$(sql "SELECT count(*) = 0 FROM egress_health WHERE \"proxyId\" = '$bad'")" = t ] ||
  fail "the broken member was checked"
[ "$(sql "SELECT \"heartbeatAt\" > now() - interval '60 seconds' FROM egress_runtime WHERE id = 1")" = t ] ||
  fail "no heartbeat"

say "manual mode → the good proxy"
sql "UPDATE egress_proxies SET active = (id = '$good') WHERE id IN ('$good', '$bad')" >/dev/null
sql "UPDATE egress_runtime SET mode = 'MANUAL', \"checkRequestedAt\" = now() WHERE id = 1" >/dev/null
wait_for "SELECT \"selectedProxyId\" = '$good' AND \"selectedReason\" = 'MANUAL' FROM egress_runtime WHERE id = 1" 90 ||
  { docker logs egress-e2e | tail -20; fail "manual mode did not switch"; }
echo "switched: $(sql "SELECT switches->0->>'reason' FROM egress_runtime WHERE id = 1")"

say "traffic on :8888 leaves through the shadowsocks server"
before="$(docker logs egress-e2e-ss 2>&1 | grep -c 'gstatic' || true)"
code="$(curl -s -o /dev/null -w '%{http_code}' -x http://127.0.0.1:18888 https://www.gstatic.com/generate_204)"
[ "$code" = 204 ] || fail "through the egress: HTTP $code"
sleep 1
after="$(docker logs egress-e2e-ss 2>&1 | grep -c 'gstatic' || true)"
[ "$after" -gt "$before" ] || fail "the request did not pass the shadowsocks server"
echo "HTTP $code via egress → shadowsocks ($before → $after connections to gstatic)"

say "manual direct (no proxy)"
sql "UPDATE egress_proxies SET active = false WHERE id IN ('$good', '$bad')" >/dev/null
sql "UPDATE egress_runtime SET \"checkRequestedAt\" = now() WHERE id = 1" >/dev/null
wait_for "SELECT \"selectedProxyId\" IS NULL FROM egress_runtime WHERE id = 1" 90 || fail "manual direct did not switch"
before="$(docker logs egress-e2e-ss 2>&1 | grep -c 'gstatic' || true)"
curl -s -o /dev/null -x http://127.0.0.1:18888 https://www.gstatic.com/generate_204
sleep 1
after="$(docker logs egress-e2e-ss 2>&1 | grep -c 'gstatic' || true)"
# Health probes of the good member still pass the server, so only check the selector answer.
echo "direct selected (shadowsocks connections $before → $after, probes included)"

say "egress log (ids and codes only)"
docker logs egress-e2e 2>&1 | tail -8
say "PASS"
