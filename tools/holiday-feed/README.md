# Holiday feed (ADR 0045)

Holiday has no public product feed, and its WooCommerce Store API returns no products. Nothing is installed on or written to holiday-tricot.com.
Its products reach the platform as a Google Merchant JSON file, imported with
`cli feeds:import-file`. The import runs against a feed that stays PAUSED, so the platform never fetches the site URL on a schedule.

The scripts take one argument, the working folder `<dir>`:

1. `build_from_staging.py <dir>/hfeed`
   - Reads the TSV exports of the local staging copy of the WooCommerce database (read only).
   - Expects `parents.tsv`, `variations.tsv`, `terms.tsv` and `attachments.tsv`. The queries are in `docs/PROGRESS.md`, under «ورود محصولات Holiday».
   - Writes `holiday-feed.json` and `holiday-categories.json`.
2. `fetch_pages.py <dir>`
   - Sends one GET per public product page, 1.5 s apart.
   - Keeps only the variations JSON that WooCommerce embeds in each page, in `<dir>/hpages/pages.jsonl`.
3. `refresh_prices.py <dir>`
   - Puts today's prices and stock on the feed.
   - Keeps the same image URLs, so no photo is downloaded again.
   - Writes `holiday-feed-live.json`.

Then run on the server (see deploy/shared-host/README.md, «Server log»):

    stylist exec -T api node apps/api/dist/cli.js feeds:import-file --slug holiday --name "هالیدی" \
      --site https://www.holiday-tricot.com/ --file /tmp/holiday-feed-live.json \
      --categories /tmp/holiday-categories.json --currency IRT --channel INSTAGRAM:holiday.co \
      --publish --reason "…" --phone <SUPER_ADMIN>

Products whose photos are still being processed become ACTIVE on the next run. On production the feed scheduler is off (`INTEGRATIONS_V2`).
