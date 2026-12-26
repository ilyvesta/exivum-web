# Exivum Web v2.0 — deployment and operation

**Current operators:** read [VESTA_HANDOVER.md](VESTA_HANDOVER.md) first. The deployment instructions below are historical; the current Worker is already deployed, season links are enabled, and current schedules, write guards and recovery restrictions are recorded in the handover.

This is an upgrade to the existing `exivum-web` Worker, not a new hosting project. It stores metadata and catalogue references only; Telegram remains responsible for delivery and access checks. Use only media you have the rights to distribute. No live infrastructure was modified during development.

## 1. Prepare Cloudflare (phone-friendly)

1. Keep the existing Worker, `exivum-catalogue` database, GitHub repository and both bots. Do not run the old v1 importer again during the upgrade. Save the current GitHub commit ID for rollback.
2. In Cloudflare **Storage & databases > D1**, create one new database named `exivum-movie-files`. Copy its database UUID (not an API token).
3. In the new database's Console, execute the SQL in `movie-migrations/0001_movie_files.sql`.
4. In the existing `exivum-catalogue` database's Console, execute `migrations/0002_web_v2.sql`. This is additive; do not drop tables or recreate the original database. The original `0001_catalogue.sql` is only for a fresh install. Confirm each SQL execution succeeds before proceeding.
5. In the extracted website files, edit `wrangler.jsonc`: replace `REPLACE_WITH_MOVIE_D1_DATABASE_ID` with the new UUID. The existing catalogue UUID and Worker name are already configured. Leave `SERIES_WEB_LINKS` as `no` for now.

## 2. Update the existing repository

Extract the ZIP and commit its contents (not the ZIP itself) to the existing private `ilyvesta/exivum-web` repository. Prefer a branch and merge only when the complete set of runtime files is present. The hidden `.github/workflows/catalogue-sync.yml` is important: replace the old workflow at that same path. On mobile, GitHub's Add file > Create new file accepts paths containing folders. The package also contains tests, SQL and documentation; they are useful for maintenance but not served to visitors.

Keep the existing Cloudflare Worker secrets `SYNC_TOKEN`, `ADMIN_TOKEN` and these nine GitHub Actions secrets:

- `EXIVUM_URL` = `https://exivum-web.exivum.workers.dev`
- `SYNC_TOKEN` (must match Cloudflare)
- `FILM_MONGO_URI`, `FILM_DB`
- `SERIES_MONGO_URI`, `SERIES_DB`
- `SERIES_MONGO_URI_2`, `SERIES_DB_2`
- `TMDB_READ_TOKEN`

Never commit secrets or paste them into chats. The existing MongoDB accounts should remain read-only and scoped to their source databases. No new credentials are required. The existing broadly open Atlas network rules are a separate security risk; do not change them without verifying bot connectivity and GitHub runner access.

The existing Cloudflare Git integration should deploy using `npx wrangler deploy`. Check the build log and both D1 bindings (`DB`, `MOVIES`). Preview URLs are disabled. No additional Worker is required.

## 3. Smoke-test before bulk import

Visit `https://exivum-web.exivum.workers.dev/api/health`. Expect `{"ok":true,"version":"2.0.0","movieFiles":true,"seasonLinks":false}`.

In GitHub Actions, select **Exivum Catalogue Sync > Run workflow > test**. It processes up to ten titles per source, starting at the durable cursor; the old 20 test titles may overlap. Check logs for success. In the original D1 console:

```sql
SELECT kind, COUNT(*) AS total FROM titles GROUP BY kind;
SELECT source,cursor,cycles FROM sync_cursor;
```

In the new D1 console:

```sql
SELECT COUNT(*) AS movies_with_files FROM movie_files;
SELECT COUNT(*) AS extended_metadata FROM title_extra;
```

Check homepage, search, movie detail, file filters/sorting, exact movie link using an authorized test file, series coverage, old show links, mobile layout and bot access checks. A movie not yet synchronized has a fallback link to the normal FilmBot title screen. Before the SeriesBot patch, season actions deliberately fall back to the original show screen. Metadata-dependent features may be sparse while enrichment is off. New v2 metadata is separate from existing v1 records; the importer updates them as it reaches them.

## 4. Controlled import and maintenance

Keep scheduled synchronization disabled until the smoke tests pass. In GitHub repository Settings > Secrets and variables > Actions > Variables, set `EXIVUM_SYNC_ENABLED` to `yes` to enable the four-hour schedule. Manual `import` mode is also available. The production workflow requests 2,000 movies, 800 series and a recent-title batch of 20 per source per run, bounded by the budget and timeouts. Each batch saves its checkpoint in D1; a repeated run is safe. The importer scans indexed title IDs in bounded pages and compares digests. It does not scan all titles every run or write to MongoDB. Both series clusters are merged by show ID. Newly indexed titles and recent episodes get a fast lane ranked by actual recency. To prioritize historical films recently indexed in the recovery channel, set the optional private GitHub Actions secret `FILM_RECOVERY_CHANNEL` to that channel's numeric ID. The importer reads a bounded sample using the existing source-message index; it does not export channel/message IDs or expand the existing recent-title cap. This is not a complete incremental change feed: older changes may still wait for the regular sweep. The schedule is not real-time.

Daily movie sweep throughput depends on the scheduled write windows, actual D1 write accounting, source latency and GitHub minutes; per-run request ceilings are not guarantees. Tune only after measuring. Do not assume multiple D1 databases multiply daily quotas. Cloudflare free allowances are shared across the account; the internal 75,000 estimated write-unit daily budget is a conservative application-side safeguard, not a guaranteed provider quota. D1-reported writes are used when present. When D1 reports `size_after`, the importer blocks growing writes at 430 MB per database; this is a soft check, not a reservation or guarantee. Monitor Cloudflare Analytics for actual database sizes, rows read/written, Worker requests and GitHub Actions minutes. Free-tier exhaustion can stop service. A storage stop returns HTTP 507 and the job stops; review sizes before retrying. A daily-budget stop retains checkpoints.

Reconciliation is disabled by default. After verifying both Mongo sources and full import coverage, optionally set `EXIVUM_RECONCILE_ENABLED=yes`. The reconciliation job requires repeated missing sightings at least 24 hours apart and blocks high missing-ratio pages. Do not enable it while a source is incorrectly configured. A source outage must not be mistaken for deletion. The process is conservative and can be slow.

## 5. Metadata enrichment (non-commercial use confirmed)

TMDB's free API is for non-commercial use with attribution. The owner confirmed non-commercial use on 18 December 2026. Exivum includes an About & Credits footer with the TMDB notice and locally hosted, unmodified official logo (`public/tmdb-logo.svg`), verified against its official asset filename SHA-256 (`d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b`). Attribution and source links are in the footer. Reassess licensing before any commercial use.

Enrichment is enabled by default on the confirmed non-commercial basis; set GitHub Actions repository variable `TMDB_ENABLED=no` to pause it. The workflow checks the repository's `TMDB_READ_TOKEN` secret against the configuration endpoint; a missing or rejected token prevents metadata writes without stopping the regular import. The default enrichment batch is 100 titles per run, prioritizing recent additions. Matching requires reliable title/year agreement; uncertain results go to review instead of attaching unrelated metadata. A manual match from a trusted environment with existing `ADMIN_TOKEN` and `TMDB_READ_TOKEN` uses `python sync/sync_v2.py --match movie:TITLE_ID TMDB_ID` (or `series:TITLE_ID`). Do not expose the admin token to ordinary visitors. The admin page keeps the token only in memory. Extended metadata is compressed in the second D1 database and tied to the card's version, avoiding display of mismatched extra data. Posters are external references, not stored images. Full enrichment of the entire catalogue at the default rate could take many months.

## 6. SeriesBot targeted compatibility patch — DO NOT redeploy blindly

FilmBot v5.3 already understands `f_<file_unique_id>` and does not need a change. SeriesBot v17.2 needs a small patch for `ws_<showid>_<season>_<quality>` and `ws_<showid>_<season>_e<episode>` links. The separate patch ZIP contains replacement `handlers.py`, `series_handlers.py`, and a targeted regression test. The existing `show_` links and membership, bans, quality substitution and delivery logic remain intact.

**Known deployment blocker:** the production SeriesBot's primary `DATABASE_URI` has not been located in its Koyeb configuration. The archived v17.2 code requires it. Confirm the real running deployment configuration and both writable database connections before redeploying. Do not substitute the website's read-only MongoDB accounts. Do not replace the bot if its running version differs from the archived v17.2 source without merging the patch first.

When it is safe, apply the patch to the v17.2 bot, test old show links, season/quality links, latest episode links, membership/ban checks and bot health. Only then set `SERIES_WEB_LINKS` to `yes` in the web `wrangler.jsonc` and redeploy the website. Until then, the web compatibility mode is safe to use.

## 7. Storage, testing and known limitations

The second database also stores compressed extended title metadata. Full-scale synthetic local SQLite results are in `tests/storage_v2.json`: 339.243 MB catalogue, 226.578 MB movie files/extra metadata when all synthetic titles have metadata. Without TMDB: 162.267 MB and 122.757 MB. Actual D1 sizes are not measured. The 500 MB per-database and 5 GB account limits are documented at https://developers.cloudflare.com/d1/platform/limits/ . The 100,000 daily writes and 5 million daily reads on free are documented at https://developers.cloudflare.com/d1/platform/pricing/ . Index maintenance counts towards writes.

Run local tests with Node 22+ (`node --test tests/*.test.mjs`) and Python (`python -m unittest discover -s tests`), installing dependencies from `sync/requirements.txt` as needed. Tests use local SQLite and simulated services, not production Cloudflare, Mongo or Telegram. 16 JavaScript and 11 Python tests passed. The SeriesBot original suite passed 466 tests with the patch; five additional targeted tests passed separately. The unchanged FilmBot exact-delivery test passed; its full original suite had four failures and thirteen errors out of 193 tests in this environment. The actual browser smoke check was blocked by sandbox network policy; mobile rendering is NOT independently verified. Optional browser fixture and check are included for running in a normal local environment.

Other boundaries: movie release lists follow FilmBot's last-observed source selection policy (unknown sources remain eligible; missing/mismatched sources require a saved media ID, which is never projected into the web importer). These observations do not guarantee delivery. Release lists are capped at 1,000 entries/300 KB per title with an explicit fallback to FilmBot; series summaries have conservative size caps, latest means most recently indexed episode, not an independently verified release date. Episode coverage uses distinct indexed episodes, not the total expected episode count from TMDB. Packs and specials are separate. TV compatibility is a heuristic, not a promise or a file-safety scan. Broad search results are bounded; genres and anime depend on available metadata. Separate D1 databases cannot commit atomically together: replay and version checks reduce the impact of an interrupted update, and the existing bot fallback remains available. Do not run independent importers concurrently.

## 8. Rollback

Disable scheduled import (`EXIVUM_SYNC_ENABLED=no`); stop any active sync safely. Revert the GitHub deployment commit or restore the previous Worker version. Keep the additive tables and second database rather than deleting data. Do not run the original sync workflow against a v2 deployment. The new website defaults to old series links, so if SeriesBot patch needs rollback, set `SERIES_WEB_LINKS=no` first. Actual production deployment and live integrations still need the smoke tests above.

### Film catalogue integrity monitoring

The separate **Film catalogue integrity audit** workflow can be run manually after merging, or scheduled daily at 03:13 UTC (04:13 WAT) by setting the repository Actions variable `FILM_INTEGRITY_AUDIT_ENABLED=yes`. It reuses the existing `FILM_MONGO_URI` and `FILM_DB` secrets; use read-only credentials. It reports aggregate counts only: orphan files, film/file count mismatches, estimated empty identities, revived retired identities (including archived sources without redirects), and suspected promotional labels. Short CC, CK and WMR prefixes are counted as review candidates rather than assumed to be contamination. It never modifies MongoDB, Cloudflare D1, Telegram, or recovery state. Queries have bounded timeouts and observations are non-transactional, so confirm any structural discrepancy before repairs. Promo-pattern warnings are evidence for review, not automatic merge decisions. A clean audit does not guarantee title accuracy or media deliverability.

### Discovery and first-sweep acceleration (v2.1)

Production import requests up to 8,000 movies and 1,600 series per run, but these are ceilings, not daily delivery promises. The persistent shared 75,000-unit daily write cap and storage guards remain in force. The bulk import and enrichment allowance unlocks in six four-hour UTC windows (11,500 at midnight, then another 12,500 each window, up to 74,000), leaving 1,000 units of the full cap for time-sensitive release snapshots. Release snapshots can use the full daily cap even if the current bulk window is exhausted. A budget stop preserves the checkpoint; subsequent scheduled runs resume automatically. The ledger is an estimate, not a guarantee of Cloudflare provider usage. No manual run is needed when the limit is reached. The first-sweep option keeps recent updates for a completed source while the other source catches up; ordinary rotating sweeps resume once both have finished at least one cycle. No billing changes or deletions are required.

When permitted TMDB enrichment is enabled, it runs before the catalogue sweep, using pinned existing bot registry identities only where exact catalogue ID, normalized title and year agree. Duplicate registry TMDB IDs are excluded. Missing seed files fall back to existing exact provider matching. Unmatched/ambiguous titles go to review; already matched or manually locked titles are never overwritten. The separate metadata workflow mode requests up to 250 matches, shares the same daily budget and requires enabled enrichment and a verified API token; set TMDB_ENABLED=no to pause. The website's saved list is local to the current browser, not a synced account. Popular rails are based on catalogue hit counts, not a claimed daily viewing chart.

### Title-first movie migration

The initial movie sweep now projects only the source identity (ID, title, year, count, hits and added date). It uses the existing durable movie cursor and a bounded 40-title batch; it does not load or publish individual release lists. Existing movie release blobs and details remain intact. The public title page directs visitors to the existing title-level Telegram handoff when a film has no published list. Series season summaries and TMDB enrichment continue. Once both initial source sweeps have completed, the ordinary release backfill/maintenance cycle starts at the beginning of the existing movie cursor, preserving the imported catalogue. The normal 75,000-unit conservative daily sync budget and storage safeguards remain in force; skipping release lists reduces source reads and payloads but does not remove title/index write costs. A Worker capability check prevents the new workflow from publishing against an older deployment.
