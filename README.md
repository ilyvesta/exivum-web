# Exivum Web 1.0

A separate Cloudflare Worker with static web assets and D1. No bot patch needed. Built against SeriesBot v17.2 and FilmBot v5.3; tested using fixtures, not live credentials. No video storage or delivery on the website. Publish only titles/content and metadata you have permission to distribute/use.

## 1. Deploy the website (computer with Node.js 22+, npm and Python 3.11+)

Extract this ZIP. Upload its **contents** to your private `exivum-web` GitHub repository if desired; do not upload secrets or local state files. Open a terminal inside the extracted directory. The commands below run locally on your computer, not in Telegram.

```sh
npm install
npx wrangler login
npm run db:remote
npm run deploy
```

Select your Cloudflare account when prompted. The Wrangler file uses your existing Worker `dark-union-af61` (replaces the temporary landing page), database `exivum-catalogue`, and the database ID you supplied. Check those names in the dashboard first. Do not run these commands against someone else's database. If Wrangler asks to enable a paid plan, decline and investigate. This project uses Workers Static Assets, not a separate Pages deployment. The existing landing page will be replaced; export it first if you want to keep it. You can use another Worker name by changing `name` in `wrangler.jsonc`, but update the URL everywhere, including TMDB if required.

The URL is `https://dark-union-af61.exivum.workers.dev/`. Visit `/api/health`; expect `{ "ok": true, "version": "1.0.0" }`. An empty homepage before import is normal. This build does not invent sample catalogue entries. Your deployment can be updated using `npm run deploy` without touching either bot. Database migrations are managed separately and should be applied only once per version.

## 2. Secure secrets

Create two different random 64-character secrets locally. Run this twice, saving the results in a password manager:

```sh
python -c "import secrets; print(secrets.token_hex(32))"
```

Set the two Worker secrets (paste only when prompted):

```sh
npx wrangler secret put SYNC_TOKEN
npx wrangler secret put ADMIN_TOKEN
```

Do not put them in `wrangler.jsonc`, GitHub, screenshots, chat, or JS. The TMDB token is **not needed in Cloudflare**; it is used by the trusted publisher below. The admin review page uses its token in browser memory only. The endpoint returns 401 without the proper token. Rotate either if exposed. The public website has no login and does not include the private announcement invite or scrape private groups.

## 3. Read-only MongoDB access

For each Atlas cluster (FilmBot, SeriesBot primary, SeriesBot secondary), create a dedicated database user with `read` on just that bot database, rather than `readWrite` or using the production bot account. In Atlas Database Access / Database Users, choose the built-in `read` role limited to the relevant database. Under Network Access / IP Access List, add your publishing computer's public IP (not `0.0.0.0/0`). Do not remove existing Koyeb entries or modify existing production users. If the same cluster hosts both bots, use appropriately scoped access. Copy the driver connection strings locally, with the new passwords URL-encoded. A user that can connect to both clusters is not assumed. No MongoDB writes, indexes or reservations are performed by this tool.

Install the publisher dependency:

```sh
python -m venv .venv
# macOS/Linux:
source .venv/bin/activate
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
python -m pip install -r sync/requirements.txt
```

Set the following environment variables on the trusted computer. On Linux/macOS use `export NAME='value'`; on Windows PowerShell use `$env:NAME = 'value'`. Enter private values locally, do not commit a file with credentials. Prefer OS-protected environment/credential storage to shell history for real secrets.

| Variable | Value |
|---|---|
| EXIVUM_URL | https://dark-union-af61.exivum.workers.dev |
| SYNC_TOKEN | secret from step 2 |
| FILM_MONGO_URI | read-only FilmBot Atlas URI |
| FILM_DB | actual FilmBot database name (default `moviebot`) |
| SERIES_MONGO_URI | read-only primary SeriesBot Atlas URI |
| SERIES_DB | actual primary SeriesBot database name (default `seriesbot`) |
| SERIES_MONGO_URI_2 | read-only secondary SeriesBot Atlas URI |
| SERIES_DB_2 | actual secondary database name (defaults to SERIES_DB) |
| TMDB_READ_TOKEN | API Read Access Token from TMDB, only when licensed |
| ADMIN_TOKEN | optional; only needed for manual metadata matching |

Use your actual `DATABASE_NAME` and `DATABASE_NAME_2` from Koyeb / your existing bot configuration, not necessarily the defaults. SeriesBot's two independent clusters must both be configured. Only use `SERIES_SINGLE_CLUSTER=yes` if it really has a single cluster. The script refuses to silently skip the secondary cluster.

## 4. First import

Try a small run first (ten titles from each bot). This reads title summaries from both collections, then reads file summaries only for ten selected titles per source. It does not read video bytes.

```sh
python sync/sync_catalogue.py --limit 10
```

Check the website and try a movie and a show. Telegram buttons use existing `film_<fid>` / `show_<sid>` commands, including existing membership and banned-user checks. The website does not circumvent these checks. Then gradually fill the catalogue:

```sh
python sync/sync_catalogue.py --limit 1000 --enrich 200
```

Use `--enrich` only after confirming your TMDB licence and attribution requirements. TMDB's non-commercial terms may not cover supporter features. Confirm the official required credit/logo and add approved logo if required before publishing. Metadata appears progressively; unknown-year titles, ambiguous matches and titles with multiple search pages are sent to review rather than guessed. For a metadata-only run:

```sh
python sync/sync_catalogue.py --metadata-only --enrich 200
```

Start with small batches and inspect D1 Analytics for storage, rows read/written and Worker requests. Default is at most 1000 titles per source per run, 10 title summaries per upload; do not run large loops blindly. D1 free is 500 MB per database, 5 GB across account, and daily read/write quotas apply; Workers free has a daily request ceiling. FTS indexes and data indexes add write work. These are not guarantees of free capacity. Source database reads are not free of operational cost either. Keep the local `exivum-sync.sqlite` state file backed up (not on GitHub). Do not run publishers concurrently, change state file paths routinely, or run on the 512 MB Koyeb bot. Recreating the state file forces a fresh scan/upsert; website-side digests prevent unchanged writes but do not eliminate query costs.

## 5. Ongoing sync

This release uses a trusted external machine for synchronization. After the initial import, schedule the same command using Windows Task Scheduler, cron, or a private existing machine. Run once or twice daily initially. The machine must be online, have the necessary environment variables and be permitted by Atlas network access. Use an absolute working directory and persist the same SQLite state. No GitHub-hosted runner is configured: dynamic runner IPs would otherwise tempt broadening your Atlas allowlist. If you only have a phone or cannot keep a computer running, this is a deployment limitation; a separately secured in-bot publisher or hosted runner needs a later integration. The website remains usable when the publisher is offline but the catalogue is stale. There is no push realtime sync, no hidden scheduled Cloudflare job.

The publisher reads the small title collections on each run because the source title tables lack a reliable modification timestamp covering every update. It uses digests to select new/changed titles, refreshes details after seven days, uses existing indexed file lookup fields, and paces requests. Both SeriesBot clusters are merged by stable ID; anomalous duplicate IDs keep primary title, maximum count/hits, and combined episode summaries. That does not repair the source catalogue. Zero-file titles are omitted. Explicit `--prune` enables deletion of records missing from two successful source scans with a 10% mass-drop safeguard; default retains stale titles. Be sure correct databases and state are configured before enabling pruning. A partial source read raises an error and does not prune. This is not a transactional snapshot of live MongoDB: files may change during a scan. The bot is authoritative for delivery.

## 6. Metadata review

Visit `/admin`, paste ADMIN_TOKEN, click Load review queue. To choose the correct movie or TV ID from TMDB, run locally (with ADMIN_TOKEN and TMDB_READ_TOKEN):

```sh
python sync/sync_catalogue.py --match movie:0123456789 12345
```

Replace both IDs with real ones. The CLI reads TMDB details and sends them to the protected admin API; overrides persist across ordinary syncs. For a show use `series:` plus its 12-character ID and a TMDB TV ID. The anime tab uses a conservative Japan + Animation genre rule; it is not a complete anime classification. The review page can requeue unresolved automatic matches. Existing matches are not periodically refreshed in v1. Metadata is stored as compact JSON with image paths, not image binaries. Artwork is served from TMDB under its terms.

## 7. Local tests

```sh
npm test
python -m unittest discover -s tests -p 'test_*.py'
npm run db:local
npm run dev
```

Node tests use built-in SQLite with a D1-shaped adapter; actual D1 and Wrangler deployment require your account. Local `.dev.vars` can be used for test-only secrets (ignored by Git). Public API reads use D1 and browser cache headers, not direct Atlas queries. No hard per-user rate limiter is implemented; Cloudflare quotas are the final guard. Public browse pagination is bounded to 101 pages and search candidates to 2000; search by title is the best way to find older entries. Genre filters, user authentication, watchlists, requests, realtime push sync and full Telegram Mini App authentication are not implemented. Browser title pages are dynamic SPA routes; search-engine indexing/SSR not implemented. No per-file links or direct downloads, and availability summaries are not a guarantee of what can be delivered. This release does not expose filenames, channel IDs, source message IDs, user data or private group links. It does not alter the bots or their request system.

References: https://developers.cloudflare.com/workers/static-assets/ ; https://developers.cloudflare.com/d1/platform/limits/ ; https://developer.themoviedb.org/docs/faq ; https://developer.themoviedb.org/docs/image-basics .

Release verification: six Node API/SQLite tests and five Python unit tests passed. JS/Python syntax checked. A Chromium smoke test was attempted but this environment blocks browser navigation (`ERR_BLOCKED_BY_ADMINISTRATOR`), so UI rendering and live deployment still need verification. No live Atlas/TMDB/D1 credentials or production data were used. No bots were modified.
