# Owner-only APINEX beta

The beta is separate from the public image feature. Use the existing shared-host Compose wrapper.
The public worker stays on `WORKER_SCOPE=media_stylist`. No database migration or buyer credit grant
is required. The private page is `/admin/private-beta`. Sign in with an enrolled super admin session
and complete step-up when asked. Opening the page first enables the link from `/stylist` in the same
tab. Only in-platform products with suitable photos can be imported. Confirm the category manually.

## Deployment

- Set `PRIVATE_BETA_OWNER_SHA256` in the server's private `deploy/.env.prod` to lowercase SHA-256
  hex of the exact verified account ID, UTF-8 without newline. Never use a phone number or a role
  as the ID. Leave the variable absent when disabled. The API requires a live console session or eligible remembered beta session and
  the owner digest on every operation. Use the existing APINEX key and HTTPS proxy.
- Create `/var/lib/stylist-beta` on the host as UID and GID 1000 with permissions 0700. This
  directory stores the SQLite budget ledger and rating metadata. Never reset it during upgrades.
- Build the worker, API (migrate image) and web as usual. Include the explicit profile when
  refreshing the private process, including after any worker image update.
  `stylist --profile private-beta up -d --no-build --no-deps private-beta`.
  Recreate API and web as needed. Verify the account probe with
  `stylist --profile private-beta exec -T private-beta python -m ai_worker.apinex_check`.
  A missing or stale worker state fails closed. Check public AI status remains disabled and
  unauthenticated requests to `/v1/admin/private-beta` return 401.
- To disable, stop and remove the private container, unset the owner digest and recreate the API.
  Stop both services before changing ownership to release the in-memory volume. A normal deployment
  without the explicit profile does not upgrade the running beta container.

## Remembering the beta on a personal device

When the configured owner signs in with a password, the API issues a 30-day fitting
credential. It has no console session record or administrative step-up. It grants only
the owner’s non-destructive fitting workflows and logout. The buyer login, current
role, IP and owner checks still apply. The last remembered browser replaces the
previous one. The owner can also opt in during a normal TOTP console login.
Logout, password reset, TOTP reset and demotion revoke the remembered grant.
Administrative changes and deletion still require the protected console flow.

## Cost and data

Daily estimates use Tehran time and reserve 30 US cents in total, with an additional 50-cent
balance floor. One review reserves a cent, each Nano image 3 cents, each Flare image 5 cents.
A two-piece outfit can take two calls per model. Compare only after the single-model check.
Review tries the free vision route first. Only explicit quota exhaustion allows paid fallback.
The ledger reserves before work, then releases unattempted steps on completion. A crash may
retain the reservation. These are estimates, not metered invoices or an account-wide cap.
Other uses of the same provider key are independent. Recheck rates before changing the limits.

The API and private worker share a tmpfs queue. Results expire after 20 minutes or on replacement.
Clear removes the local result. Deletion does not control provider retention. Do not copy pending
jobs, state files, session cookies or provider responses into logs. Human ratings are separate from
automated checks. Do not interpret the face score as a percentage of accepted outfits.

## Persistent private album

The owner can reach the album from the account, closet and stylist pages. The authenticated buyer
size endpoint supplies the owner's navigation flag and saved height. All photo reads still
require an owner console session or remembered beta device. Choosing a saved reference does not submit a generation.
Album deletion requires a fresh admin step-up. Clearing the transient
result leaves explicitly saved files alone. Removing the size profile does not delete the album.

Provision the API-only data directory `/var/lib/stylist-fitting` (uid 1000, mode 0700) and the
separate read-only key directory `/etc/stylist-fitting` (root:1000, mode 0750). Provision a unique
32-byte binary key in `key` there with mode 0440, root:1000. Never replace an existing key during
deployment. Protect the backup of the key separately from encrypted data. An owner-approved portrait
is provisioned once under the reserved portrait ID. Each item is authenticated with AES-256-GCM
and bound to the account digest and the item ID. The album is limited to one portrait and six
saved styles. Original files stay outside the catalog, public storage and buyer offline cache.
Delete the old owner's album before removing the account or changing the owner digest.
