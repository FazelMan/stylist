# Production deploy (M1.12)

One server, Docker Compose. Not run by CI; the owner deploys.

1. **Server:** Docker Engine with Compose v2, a reverse proxy with TLS (nginx or Caddy) forwarding
   the public domain to `127.0.0.1:3000`, and an S3-compatible object store with the buckets
   `public-media`, `shop-private`, `shopper-private` (`shopper-private`: lifecycle rule deleting
   objects after 30 days as a second line behind the API's own deletion).
2. **Secrets:** `cp deploy/.env.prod.example deploy/.env.prod && chmod 600 deploy/.env.prod`, fill in.
3. **Start:** from the repository root
   `docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d --build`.
   The `migrate` job applies migrations as the database owner `stylist` (not a superuser, no
   BYPASSRLS; roles created by `deploy/postgres/01-roles.sh` on the first start).
4. **First deploy only:** the seed (see the comment above the `migrate` service), then the first
   SUPER_ADMIN with the operator CLI (`node apps/api/dist/cli.js`, docs/07 §6) inside the api
   container.
5. **Observability:** add `--profile observability`. Grafana and Prometheus listen on 127.0.0.1;
   reach them over an SSH tunnel. Add an alert receiver in `infra/alertmanager/alertmanager.yml`.
6. **Backups:** `deploy/backup/backup.sh` nightly from cron on the host (needs `pg_dump` 16,
   `gpg`, and `mc` or Docker), and `deploy/backup/restore-test.sh` monthly (docs/04 §9).
   `DATABASE_URL=postgresql://stylist:<APP_DB_PASSWORD>@127.0.0.1:5432/stylist` (Postgres is
   published on the host loopback only); the scripts move the password into `PGPASSWORD`, so it is
   never on a command line. The restore test needs a role that may create a database: run it as
   `postgres` (superuser password) or on a separate restore server. Copy the archives off the
   server.
7. **Model list sync:** daily `models-sync` from host cron (command above the service in the
   compose file); a non-zero exit means a routed model was removed: check `/admin` and routing.
8. **Load test before launch:** `tools/load/README.md`.
9. **Storefront domains (M2.6, ADR 0025):** set `STOREFRONT_ROOT_DOMAIN`, point `*.<root>` (A or
   CNAME) at the server, and use `deploy/Caddyfile` (on-demand TLS whose `ask` hook is
   `GET /v1/public/domains?domain=`; the API must be reachable on `127.0.0.1:4000` for it, e.g.
   publish `127.0.0.1:4000:4000` on the `api` service). A shop's own domain is served only after
   its TXT record is verified in the panel.

Images: `deploy/node.Dockerfile` (targets `api` and `web`) and `deploy/worker.Dockerfile`. Base
images are pinned by digest; update them only by PR (supply-chain rule, docs/06 §11).
The node image installs dependencies from the `package.json` files and the lockfile alone (a code
change reuses that layer), then builds each target in its own stage: building `api` (or
`migrate`) never builds the web app. Turbo's cache lives in a BuildKit cache mount
(`turbo-node`, entries older than 7 days dropped), so unchanged packages are restored. Both need
BuildKit (`COPY --parents`, cache mounts), which `docker compose build` uses by default.
