# Stylist on a server shared with another production system (ADR 0042)

The stack runs fully in Docker Compose, isolated from the neighbour:

- **Slice:** dockerd and all containers live in `stylist.slice` (`CPUWeight=30`,
  `MemoryHigh=3G`, `MemoryMax=5G`), so the neighbour's systemd services win CPU and memory under
  contention. Raise the memory values after a server upgrade.
- **Network:** every published port is on `127.0.0.1` (`"ip": "127.0.0.1"` in `daemon.json`, and
  each `ports:` entry). The host firewall and reverse proxy stay as they are.
- **Ports:** `POSTGRES_HOST_PORT`, `WEB_HOST_PORT` and `MINIO_HOST_PORT` move ours off ports the
  neighbour already uses.
- **Caps:** `docker-compose.shared-host.yml` gives each service `mem_limit` and `cpus`.
- **Logs:** json-file with rotation (20 MB × 5 per container).

## Install (Ubuntu, as root)

```sh
apt-get install -y docker.io docker-compose-v2
install -m 644 deploy/shared-host/stylist.slice /etc/systemd/system/stylist.slice
install -D -m 644 deploy/shared-host/docker-slice.conf /etc/systemd/system/docker.service.d/slice.conf
install -m 644 deploy/shared-host/docker-daemon.json /etc/docker/daemon.json
systemctl daemon-reload && systemctl restart docker
```

## Run

```sh
cd /srv/stylist
docker compose -f deploy/docker-compose.prod.yml -f deploy/docker-compose.shared-host.yml \
  --env-file deploy/.env.prod --profile storage --profile search up -d --build
```

Then append `Caddyfile.snippet` (with the real domain) to the host Caddyfile, validate it with
`caddy validate --config /etc/caddy/Caddyfile`, and reload or restart Caddy.

## Outbound tunnel for AI (when the provider is filtered)

The worker reaches the AI provider through `egress` (profile `egress`): one SSH local forward to
an HTTP proxy (tinyproxy, `Listen 127.0.0.1`, `ConnectPort 443`) on a server abroad. On the far
end the key may do nothing but that forward:

```
restrict,port-forwarding,permitopen="127.0.0.1:8888" ssh-ed25519 AAAA… stylist-egress
```

On this host: `ssh-keygen -t ed25519 -N '' -f deploy/egress/id_ed25519`, put the far end's host key
in `deploy/egress/known_hosts`, `chown -R 10002 deploy/egress`, `chmod 600 deploy/egress/*`, and in
`.env.prod` set `EGRESS_SSH_TARGET`, `HTTPS_PROXY=http://egress:8888` and
`NO_PROXY=minio,postgres,redis,opensearch,api,localhost`. Only the worker's HTTP client follows
`HTTPS_PROXY`; the host's own traffic is untouched.
