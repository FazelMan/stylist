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
  --env-file deploy/.env.prod --profile storage up -d --build
```

Then append `Caddyfile.snippet` (with the real domain) to the host Caddyfile, validate it with
`caddy validate --config /etc/caddy/Caddyfile`, and reload or restart Caddy.

## Secrets in Vault, AI accounts and the outbound proxy pool (ADR 0075)

Bootstrap secrets (database, Redis, JWT, TOTP key) stay in `.env.prod`. Operational secrets live in
Vault (profile `vault`): AI provider keys at `secret/stylist/ai-accounts/<id>` and proxy members at
`secret/stylist/egress/<id>`. They are entered only in the console (`/admin/ai-accounts`,
`/admin/connectivity`, SUPER_ADMIN with a step-up) and never shown again.

First time, as root in `/srv/stylist` (backup and `:before-*` tags first, as for every release):

1. `stylist --profile vault up -d vault vault-unseal`, then `sudo deploy/vault/bootstrap.sh`.
   It initialises Vault with one key share (`/etc/stylist-vault/unseal/key`, read only by the
   `vault-unseal` sidecar), enables KV v2, writes the policies `stylist-api` (read/write under
   `stylist/`) and `stylist-egress` (read only `stylist/egress/`), stores periodic tokens in
   `/etc/stylist-vault/{api,egress}/token` and revokes the root token. It prints no secret.
   `set-env.sh` refuses `:` in a value, so the two Vault lines (no secret) are appended directly.
   No buildx on this host and no ghcr.io: build the egress image with `docker compose build
   egress` after loading the two pinned base images (sing-box, uv) saved from a machine that
   reaches ghcr.io, through a Dockerfile copy whose two `FROM ghcr.io/...` lines name the loaded
   tags (kept outside the repo, e.g. in the rollback folder).
2. In `.env.prod`: `VAULT_ADDR=http://vault:8200`, `VAULT_TOKEN_FILE=/run/vault/token`,
   `EGRESS_DATABASE_URL` (role `stylist_egress`, created NOLOGIN by migration
   `20261231170000_egress_role`; give it a password with
   `ALTER ROLE stylist_egress LOGIN PASSWORD '…'` in psql, typed there, never in a command line,
   and `GRANT CONNECT ON DATABASE stylist TO stylist_egress` as `postgres`: `01-roles.sh` revokes
   CONNECT from PUBLIC and the migration user cannot grant it, so without this egress logs
   `permission denied for database`),
   `HTTPS_PROXY=http://egress:8888`, `NO_PROXY` as in `deploy/.env.prod.example`.
3. `stylist up -d api worker` and `stylist --profile egress up -d egress`.
4. Old keys: `stylist exec api node dist/cli.js ai-accounts:import-legacy --phone <SUPER_ADMIN>`
   moves the keys of the former APInex registry into Vault (prints masked keys only). Until an
   account exists, the worker keeps using `APINEX_API_KEY` from the env.
5. Proxy links: paste them in `/admin/connectivity`. The egress service (sing-box 1.14.2) checks
   every member with `sing-box check`, health-checks all of them every 2 minutes against four
   targets, and in AUTO picks the best route; MANUAL keeps the chosen one.

Unseal after a restart is automatic. Losing `/etc/stylist-vault/unseal/key` and the `vaultdata`
volume together loses the keys: back both up with the release backup (root only).

Local proof without a server: `tools/egress-e2e/run.sh` (a shadowsocks server and the egress
image on this machine, a read-only Vault token, the least-privilege DB role).

**Rollback to the SSH tunnel:** `deploy/egress-ssh.Dockerfile` is the former single SSH forward to
tinyproxy abroad (`EGRESS_SSH_TARGET`, key in `deploy/egress/`; the far end allows only
`restrict,port-forwarding,permitopen="127.0.0.1:8888"`). Point the `egress` service's `dockerfile`
at it and `stylist --profile egress up -d --build egress`; the worker's `HTTPS_PROXY` is unchanged.

## The current shared host (demo, since 2026-12-13)

`https://stylist.varzeshkar.com`, on a host whose other production system must always win under pressure.

| Item | Details |
|---|---|
| Isolation | dockerd and every container in `stylist.slice` (`CPUWeight=30`, `MemoryHigh=3G`, `MemoryMax=3584M`); each service also has its own memory and CPU cap |
| Network | every port on `127.0.0.1` only: web `3300`, MinIO `9100`, own Postgres `5433`. Docker networks `172.29.0.0/24` and `172.30.0.0/16` (clear of the host's VPN route `192.168.20.0/24`) |
| Caddy | only the line `import stylist.caddy` at the end of `/etc/caddy/Caddyfile` and the file `/etc/caddy/stylist.caddy`. Copy from before: `/etc/caddy/Caddyfile.before-stylist` |
| Commands | `stylist ps`, `stylist logs -f api`, `stylist up -d` (a `docker compose` wrapper in `/usr/local/sbin/stylist`). Code in `/srv/stylist`, secrets in `/srv/stylist/deploy/.env.prod` (600) |
| AI egress | only the worker and the API's provider checks, through `egress` (until ADR 0075 is deployed: the restricted SSH tunnel `stylist-tunnel@156.255.1.194`, down since 2026-12-20); the host's own traffic is untouched |
| Builds | build images with `nice 15` inside `stylist.slice`, then `stylist up -d`; prune the build cache afterwards (it reached ~10 GB) |
| cron | `/etc/cron.d/stylist-models-sync` at 03:15 |

**Remove completely:** `stylist down -v`; delete the `import stylist.caddy` line and `systemctl restart caddy` (run `caddy validate` first); `apt purge docker.io docker-compose-v2`; delete `/etc/systemd/system/stylist.slice`, `/etc/systemd/system/{docker,containerd}.service.d/slice.conf`, `/etc/docker`, `/etc/cron.d/stylist-models-sync`, `/etc/logrotate.d/stylist` and `/srv/stylist`.

### Server log

Stylist's own record of changes on the shared host (Holiday's ops journal never lists them).

| When (Tehran) | Change | Before → after |
|---|---|---|
| 1405/09/22 14:58–17:05 | First install: Docker in `stylist.slice`, Caddy import, egress tunnel | free RAM 3607 → 2301 MB; disk 27 → 41 GB; panel 0.16–0.26 → 0.18–0.54 s |
| 1405/09/22 17:10–17:38 | QC models in the worker image; worker stopped (PROVISIONAL); build cache pruned | disk 49 → 39 GB; Stylist memory 2.9 GB |
| 1405/09/22 21:55–22:22 | Text-only stylist (ADR 0044), image routes on `grok-imagine-2`; worker still stopped; cache pruned (4.1 GB) | disk 39 → 42 GB; available RAM 3275 → 3056 MB; panel 0.29–0.40 s |
| 1405/09/22 23:05–23:29 | QC `qc-2026-12-13.1`, worker started with `WORKER_SCOPE=media` (MEDIA_PROCESS only, ADR 0045); shop «هالیدی» from `feeds:import-file` (259 products, 812 photos fetched by GET from holiday-tricot.com, 257 ACTIVE); cache pruned (8.0 GB) | disk 42 → 43 GB; available RAM 2838 MB; load 1.05; holiday-tricot.com answered in 0.14–0.38 s during the import |
| 1405/09/23 00:00–00:20 | Holiday prices and stock from the 260 public product pages (one GET each, 1.5 s apart), `feeds:import-file` again: 258 updated, 225 ACTIVE, 34 DRAFT (out of stock on the site); no photo downloaded again | no build, no restart |
| 1405/09/23 | Stylist: the piece named in the text is in every outfit, NO_PRODUCTS when no shop has it, spoken gender words (f66aebc); api and web rebuilt; cache pruned (7.9 GB) | no change in RAM; worker untouched |
| 1405/09/23 | Stylist: Finglish, English and spoken text understood, the form no longer resends what was understood, nearest occasion or item-only budget instead of an empty answer (48dfeae, ADR 0046); api and web rebuilt, then api again for the family words | no change in RAM; worker untouched |
| 1405/09/24 03:18–03:48 | Market radar in the central console (fa7371b, ADR 0047, migration `20261230100000_market_radar`) and ideas in the stylist and search fields (c32693e); api and web rebuilt; cache pruned (14.2 GB). First radar run: 8 shops OK, 2039 items, 0 failed pages, one GET every 1.5 s per shop, 3 shops at a time | available RAM 2270 → 3112 MB; load 0.66 → 0.87; disk 40 GB; holiday-tricot.com 0.20–0.26 s during the run |
| 1405/09/24 03:49–03:58 | Photo search on (9ea6856, ADR 0048): worker rebuilt and restarted, still `WORKER_SCOPE=media`, now with the local SigLIP embedder; 812 product photos embedded in about 6 min; a test search found the same hoodie first, its photo deleted at once | worker memory 74 → 603 MB; available RAM 3112 → 2398 MB; load up to 1.97 while embedding; holiday-tricot.com 0.20–0.23 s |
| 1405/09/24 10:20 | SUPER_ADMIN role for the owner's phone (`admin:set-role --create-user`, audited) | no build, no restart |
| 1405/09/24 12:24–12:37 | Staff password login (6bf36f2, ADR 0049, migration `20261231100000_staff_password`); api and web rebuilt; worker stopped during the build to leave RAM for Holiday, then started | available RAM 1614 → 2757 MB (Holiday.Api had grown to 2.3 GB); load up to 4.4 while building; holiday-tricot.com 0.24 s during the build |
| 1405/09/24 12:40–12:51 | Radar items in the public search with the verified badge and the counted outbound link (024afea, ADR 0050, migration `20261231110000_radar_clicks`, search index v4 rebuilt at start); api and web rebuilt, worker stopped during the build | available RAM 2903 MB after; holiday-tricot.com 0.31 s right after the restart |
| 1405/09/24 13:03–13:30 | Radar thumbnails (f6dc003, ADR 0051, migration `20261231120000_radar_images`): product photos of radar shops fetched politely in the radar run, turned by the worker into our own 400 px WebP; api, web and worker rebuilt, worker stopped during the build. Manual run of one shop (Nillmary): 80 requests, 40 items, 38 photos READY, about 16 KB each; other shops get photos on their next scheduled run | available RAM 3463 MB after the build; holiday-tricot.com 0.2–0.3 s |
| 1405/09/24 13:48–13:57 | Radar counts in the public search (f2cdcfb, ADR 0052, migration `20261231130000_radar_stats`): first-page impressions reported once per logged search by the browser, clicks per item and search text; api and web rebuilt, worker stopped during the build. Checked with one real search (3 items counted, the repeat ignored), then those test rows deleted | available RAM 2545 → 2837 MB; holiday-tricot.com 0.20 s |
| 1405/09/24 13:59–14:09 | Brand report page of a radar shop in the console (c82b675, ADR 0053, no migration): `/admin/radar/[id]` and `GET /v1/admin/radar/sources/:id/report`; api and web rebuilt, worker stopped during the build. The route answers 401 without a console session | available RAM 3039 → 3076 MB; holiday-tricot.com 4.8 s on the first request after the restart, then 0.17–0.22 s |
| 1405/09/24 15:15–15:37 | Login with an SMS code or a password for every user, SMS through Kavenegar (c61cf6d, ADR 0054, no migration); api and web rebuilt, worker stopped during the build. Then `KAVENEGAR_API_KEY` from the local Vault through `st secret push` (pipe only) and `KAVENEGAR_OTP_TEMPLATE=varzeshkarRegisterOtp`, `SMS_PROVIDER=kavenegar` with `deploy/shared-host/set-env.sh`; api restarted. One code to the owner's phone: accepted by Kavenegar and received. Demo codes are no longer written to the API log; `DEMO_MODE` stays for the test payments | available RAM 2576 → 2612 MB; holiday-tricot.com 3.8 s on the first request after the restart, then 0.17 s |
| 1405/09/24 15:56–16:00 | Printable brand report (fe6874d, ADR 0055) and charts drawn with Apache ECharts 6.1.0 bundled in the web image (4e927d4, ADR 0056), no migration, no API change; only web rebuilt, worker stopped during the build. Pages answer 200; the ECharts chunk is in the served static files | available RAM 2619 → 2325 MB; holiday-tricot.com 0.18–0.21 s right after the restart |
| 1405/09/24 18:01 | SMS login code template changed to `stylistLogin` at the owner's request: `KAVENEGAR_OTP_TEMPLATE` set with `deploy/shared-host/set-env.sh`, api recreated (`stylist up -d api`) and healthy; the container reads `stylistLogin` with `SMS_PROVIDER=kavenegar`. No SMS sent | none |
| 1405/09/24 18:38–18:49 | Radar brands like shops on the public site (f72d862, ADR 0057, no migration): `/r/[id]` and `GET /v1/public/radar/items/:id`, the same card with «buy on the brand's site», shop diversity on the first search pages, radar shops read an hour before expiry; api and web rebuilt, worker stopped during the build. Checked: «شلوار» page 1 has 17 brand items from 4 shops, the item page answers 200 with `noindex, nofollow`, an unknown item 404. Found: the home row showed 12 items of one freshly read brand (fixed in the next deploy) | available RAM 2192 → 2842 MB; holiday-tricot.com 0.18–0.20 s right after the restart |
| 1405/09/24 18:55–19:06 | Radar brands in the stylist (2783f0e, ADR 0058, no migration): a radar piece may fill an outfit slot and is bought on the brand's site at its current price; the home row takes at most 4 items per shop; api and web rebuilt, worker stopped during the build | not measured separately (the next build started right after) |
| 1405/09/24 19:06–19:20 | Several named pieces and the shopper's word for each (00c91f2, ADR 0059, no migration); api and web rebuilt, worker stopped during the build. Checked with the owner's sentence «یه استایل جاگر و یه هودی خفن پسرونه میخوام»: understood MALE, trousers «جاگر» and sweatshirt «هودی»; outfits from پاتن جامه, بادی اسپینر, ال‌سی‌من and هالیدی. Found: a 26.8-million shoe in the balanced outfit and the same trousers in two outfits (fixed in ADR 0060) | available RAM 2278 → 2637 MB; holiday-tricot.com 3.7 s on the first request after the restart, then 0.19–0.24 s; disk 22 GB free |
| 1405/09/23 19:22–19:33 | Outfits from every shop, matching colours, one size per piece (f436ae7, ADR 0060, no migration); api and web rebuilt, worker stopped during the build. The owner's sentence gave outfits from پاتن جامه, ال‌سی‌من and هالیدی | available RAM about 2.7 GB; holiday-tricot.com 0.22–0.24 s |
| 1405/09/24 01:33–02:30 | Stylist expert (9eb4d1d and d6b3d95, ADR 0061, migration `20261231140000_stylist_expert`: job type `STYLIST_PARSE` and the DRAFT shop `platform`). A first build died with the ssh link (exit 255, nothing changed); rebuilt as the detached unit `stylist-build-0061` (log `/var/log/stylist-build-0061.log`): api, web and worker. `WORKER_SCOPE=media_stylist`; the worker is ready with STYLIST_PARSE and MEDIA_PROCESS. Turned on with `cli stylist:expert --on` (SUPER_ADMIN, audited; phone through the environment). The first live requests got 429 from all three free routes: «Daily free-model request limit reached (1000 of 1000)». The APInex key is shared with local development and today's EvalRuns; the server itself used 12. The stylist fell back to the rules (`expert: null`) with no error; the limit resets at 00:00 UTC (03:30 Tehran) | available RAM 3009 MB after; holiday-tricot.com 0.48 s |
| 1405/09/24 10:35–10:44 | Child requests by the rules, real color words, free-quota skip in the Router (358faef, ADR 0062, no migration); api and worker rebuilt as the detached unit `stylist-build-0062` (8 min), web untouched. Live: «برای پسر ۵ ساله‌ام لباس میخوام» → FOR_CHILD by the rules in 0.2 s, no expert job. The APInex free-model limit of the day was used up again by 10:40 (the server used a few dozen; the rest came from other users of the same key): the first expert job got the daily-limit 429, the next ones failed in 11–18 ms without a request, and the rules answered. Routing stays `routing-stylist-2026-12-14.1` (no paid model passed its EvalRun) | available RAM 3153 MB after; holiday-tricot.com 0.42 s |
| 1405/09/24 10:49–11:40 | Faster node images (deploy/node.Dockerfile, no service restarted): tested on the host in a throwaway context (`/tmp/stylist-dftest`, images `:dftest`, removed after) through `docker compose build` (the host has no buildx; `docker build` refuses BuildKit). Before: api and web each ran the whole build stage (install 48 s, api 58 s, web 73 s, twice), then a 48 s copy and a 111 s export. After: a code change rebuilds api in 47 s, an unchanged web in 6 s; first build with an empty cache 221 s (api) and 98 s (web); api image 1.99 GB (was 2.3 GB). Prisma CLI and the API module tree load in the new image | holiday-tricot.com 0.47–0.99 s during the builds |
| 1405/09/25 00:04–00:13 | Buyer stylist credits, style-room polls and weather (fa41e06, `STYLIST_AI_CREDITS` default 1), Zarinpal adapter (not on: `PAYMENT_GATEWAY` stays `fake` with `DEMO_MODE`), OpenSearch in the default stack, lint fixes (923b5b9); no migration. api, web and worker rebuilt as the detached unit `stylist-build-923b5b9`, worker stopped during the build, then `stylist up -d`. Checked: `/`, `/login`, `/search`, `/account`, `/v1/health` answer 200; the poll routes are mapped; worker ready with STYLIST_PARSE and MEDIA_PROCESS; build cache pruned (24.6 GB) | available RAM 2608 → 2433 MB; disk 20 → 48 GB free; holiday-tricot.com 4.4 s once during the build, 0.46 s after |
| 1405/09/28 14:55–15:04 | beta16-cb7af33e2ce4 (ADR 0071, no migration): safe reason codes for beta stops, bounded retry of the free review only, fenced JSON accepted by the chat adapter, refusing QC checks per attempt. Backup `/srv/rollback-beta16` (src.tgz, before.sha256) and image tags `:before-beta16`; built as the detached unit `stylist-build-beta16`, worker stopped during the build; api, web, worker and the private-beta profile recreated. Checked: source hashes in the containers, health, ai-status DISABLED, private routes 401 anonymous, APINEX probe ok, beta idle; build cache pruned (10.5 GB) | disk 77% → 67%; available RAM about 2.1 GB; holiday-tricot.com 3.7 s once after the restart, then 0.14–0.25 s |
| 1405/09/28 15:40–15:52 | beta17-b4d93b131f7d (ADR 0071 addenda, no migration): refused try-ons shown to the owner for labelling only (`review_only`, no save, no download), labels stored next to QC codes, Persian negation fix of the taste notebook. Backup `/srv/rollback-beta17` and tags `:before-beta17`; unit `stylist-build-beta17`; same checks plus the browser replay `tools/replay/private-beta.cjs` with `REVIEW_ONLY=1` against the live site (API intercepted); cache pruned (2.1 GB) | disk 71%; holiday-tricot.com 4.4 s once, then 0.15 s |
| 1405/09/30 | beta18-cd83d2fcff9b (ADR 0073, no migration): every beta attempt records the C2PA signer of the returned file (`signers`), stored with owner labels and shown on the owner page; no threshold, prompt or routing change. Backup `/srv/rollback-beta18` and tags `:before-beta18`; unit `stylist-build-beta18`; verified: health 200, ai-status DISABLED, private routes 401 anonymous, `private_beta.py` hash 613a8aa9c6fc in worker and beta containers, worker scope media_stylist, beta idle, browser replay with `REVIEW_ONLY=1` on 365 and 1366 px | holiday-tricot.com 200 |
| 1405/09/30 | beta19-eb1226fe360e (ADR 0074, no migration): feature switches (`features.v2`, `/admin/features`, edit limited to SUPER_ADMIN phones in `FEATURE_ADMIN_PHONES_SHA256`), studio dress claimed by the `media_stylist` worker with `WORKER_STUDIO_DRESS=true` (`routing.studio.yaml`). Two lines appended to `.env.prod` (backup `/srv/rollback-beta19/env.prod.bak`); backup `src.tgz`, `before.sha256` and tags `:before-beta19`; unit `stylist-build-beta19`, worker stopped during the build. Verified: health 200, ai-status DISABLED and `?type=STUDIO_DRESS` available, `/v1/admin/features` and private routes 401 anonymous, worker types STYLIST_PARSE, STUDIO_DRESS, MEDIA_PROCESS, beta idle, replay `tools/replay/admin-features.cjs` on 365 and 1366 px; cache pruned | disk 73%; holiday-tricot.com 200 (7 s once after restart) |
| 1405/09/30 | beta20-3767b26dad9d (api only, no migration): operator command `cli features:switch` with the same checks and audit record as `/admin/features`; backup `/srv/rollback-beta20` and tag `stylist-api:before-beta20`; unit `stylist-build-beta20` (migrate target builds the api image). Then, with the owner's approval, `studio.dress` ON for the holiday shop (audit SETTINGS_CHANGED via cli). Verified: health 200, ai-status DISABLED, `?type=STUDIO_DRESS` available, shop features route 401 anonymous, beta idle | no worker or web restart |
| 1405/09/30 11:28–11:50 | beta21-eed1e022f174 (84a9b7c, ADR 0075–0081): AI accounts and proxy pool code (Vault and the new egress NOT turned on), brand size charts, catalogue models, pose library, dress by model size, cost report and credit pricing, read-only impersonation, Jalali date pickers. Migrations `20261231160000_ai_accounts_egress`, `20261231170000_egress_role`, `20261231180000_product_size_chart`, `20261231190000_cost_pricing`. `egress_role` first failed (the migrate user has no CREATEROLE): `CREATE ROLE stylist_egress NOLOGIN` run once as `postgres` (the same statement as the migration), the migration marked rolled back with `prisma migrate resolve` and applied by `migrate deploy`. Prompts `garment_on_model@8` and `restyle@3` NOT shipped (no EvalRun; the server keeps @6 and @2); `model_create@5` and `identity_pack_create@3` shipped (EvalRuns model-set-v5, model-look-v4). Backup `/srv/rollback-beta21` (src.tgz, before.sha256, shipped-files.txt, env.prod.bak, db.dump; 700/600 root) and tags `stylist-{api,web,worker}:before-beta21`; unit `stylist-build-beta21`, worker stopped during the build (no RUNNING job; 257 QUEUED ENRICH_ATTRIBUTES not claimed by this scope). Verified: `/`, `/login`, `/search`, `/account`, `/v1/health` 200; ai-status DISABLED, `?type=STUDIO_DRESS` available; cost, pricing, impersonation and private-beta routes 401 anonymous; worker ready `media_stylist` with STYLIST_PARSE, STUDIO_DRESS, MEDIA_PROCESS; no API error logs. The bonbast rate job cannot reach bonbast.com (ConnectError through the down tunnel and directly): enter the dollar rate by hand in `/admin/costs` until egress works. Build cache pruned (2.0 GB) | disk 85% → 83%; available RAM 2289 → 2244 MB |
| 1405/09/30 14:00–14:20 | Vault and the sing-box egress turned on (ADR 0075, no code change): backup `/srv/rollback-vault1` (env.prod.bak, egress Dockerfile copy and build override), tag `stylist-egress:before-vault1` (the SSH-tunnel image; its far end times out). `hashicorp/vault:2.2.2` through the Arvan mirror, `--profile vault up -d vault vault-unseal`, `deploy/vault/bootstrap.sh` (tokens in `/etc/stylist-vault/{api,egress}/token`, setup token revoked), `VAULT_ADDR` and `VAULT_TOKEN_FILE` appended, api recreated. sing-box and uv base images loaded from a local `docker save` (digests checked against the pins), egress image built in unit `stylist-build-egress2`. `stylist_egress` given LOGIN with a random password (never printed) and `GRANT CONNECT ON DATABASE stylist`; `EGRESS_DATABASE_URL` written; egress recreated, healthy, `singbox_started`. Verified: health 200, `/admin/ai-accounts` saves keys. AI providers stay unreachable until proxy links are added in `/admin/connectivity` | disk 85% |
| 1405/09/30 14:28–14:40 | beta23-c819b67 (ADR 0082 code, ADR 0083; no migration; worker not rebuilt, so restyle stays off and `routing.studio.yaml` and the prompts were not shipped): 28 files, backup `/srv/rollback-beta23` (src.tgz, shipped-files.txt, env.prod.bak), tags `stylist-{api,web}:before-beta23`. The API image is built by the `migrate` service (`stylist build migrate web`, not `api`): the first build rebuilt only web, and the new console rejected the old API answer (no `totpRequired`) with «صفحه پیدا نشد» until the API image was rebuilt and recreated. Verified: `/`, `/login`, `/admin/login`, `/v1/health` 200; admin status 401 anonymous; `/admin/ai-accounts` check of the APInex account runs without step-up and reads the balance; egress switched to the owner's proxy (MORE_TARGETS) and the worker reaches api.apinex.bond again | disk 85% |

The rows dated 1405/09/24 from 10:20 to 19:20 above are 1405/09/23 (14 December 2026) by the calendar; the dates were one day ahead.
