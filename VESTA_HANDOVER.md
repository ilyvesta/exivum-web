# Vesta operator handover

Updated 2026-12-26 (Lagos/WAT). This is the current operational reference; README.md contains historical deployment and migration instructions, not a current-state checklist. All three repositories are maintained independently. Do not assume that a merged PR is already deployed.

## Owner priorities

- Keep the bots and Exivum functional without relying on a particular AI account. Daily goal is approximately 5,000 imported film titles, not a guarantee; retain the conservative shared D1 budget and storage guardrails.
- Existing Telegram references, aliases, title IDs and file IDs must remain valid. Never delete Telegram media, change episode numbers, redirect user references or merge based on title similarity alone. Media distribution must be authorized.
- No FilmBot restart/redeployment or apply repair during active recovery/large indexing. Read-only previews and tests are acceptable. Do not assume the user has finished recovery.
- The game and further cosmetic redesigns are postponed. Prioritize search, fresh releases, file delivery and catalogue accuracy.
- Never paste access tokens, Mongo connection strings, environment values, chat/user IDs or private media source data into a chat or repository. Keep secrets in existing provider configurations.

## Repositories and operational snapshot

| Repository | Role | Verified snapshot |
| --- | --- | --- |
| ilyvesta/exivum-web | Cloudflare Worker, static frontend, D1 catalogue & separate file/extended metadata DB | PR #19 deployed successfully; 24 reviewed series in normal enrichment queue. This stabilization PR adds budget reporting and replay/availability protections. |
| ilyvesta/seriesbot | Telegram series search/delivery, two Mongo sources, schedules, digest, anime automation | main a5223c5c20ae1e1d00a35e0e5a85dcd717a213ec; external schedule and anime workflows passed. Runtime deployment version must be confirmed by owner; do not guess. |
| ilyvesta/filmbot | Telegram film search/delivery, recovery & repairs, schedule, digest | Render live b5afc3b796ad1b0ebb1ec2222ceda0a1c56d7673, PR #11 draft (head 6a68d81288536024ec302196041b59c8a48f3864; regression passed); leave draft until recovery is complete. |

Read-only check on Dec 26: Exivum contained 58,158 movies (569 matched, 57,470 pending, 119 review) and 25,357 series (211 matched, 25,038 pending, 108 review). Both first sweeps still had zero completed cycles. These are title records, not confirmed playable file counts or unique TMDB matches. Ledger 74,310/75,000 estimated units. No D1 catalogue writes were made during the check. Later numbers will change; do not treat this as live monitoring.

Latest successful SeriesBot external cache preview: 155 shows / 408 episodes, 57 verified episode identities and 4 new bindings; digest preview selected Harry Potter, Purple Dahlia and On Your Ground. Anime cache preview: 60 shows / 76 episodes, 17 verified episodes. Latest FilmBot cache preview: 180 productions, 997 regional events, 88 matched, 87 available. These are snapshots, not a guarantee of runtime delivery or proof that every release is correct.

## Exivum: operating map

- Runtime: src/worker.mjs, src/v2.mjs, src/release-feed.mjs, src/catalogue-quality.mjs, src/verified-series.mjs. Frontend: public/index.html, public/app.js, public/style.css, public/downloads.js, public/suggestions.js, public/watchlist.js. The Worker serves public/ only; this runbook is not a website asset.
- Import: sync/sync_v2.py + sync/sync_catalogue.py, scheduled by .github/workflows/catalogue-sync.yml at 00:23, 04:23, 08:23, 12:23, 16:23, 20:23 UTC (one hour later in Lagos). GitHub may delay starts. EXIVUM_SYNC_ENABLED=yes enables schedule. Current request ceilings 8,000 movie / 1,600 series per run, not guaranteed output. Each saves cursor and detects changed digest. First sweep movies are title-only; individual movie release backfill begins after both first sweeps finish. Existing releases are preserved. Do not reset the cursors.
- DB binding DB = exivum-catalogue, MOVIES = exivum-movie-files. Protected sync and admin tokens have distinct roles. Public /api/health reports enabled capabilities; SERIES_WEB_LINKS=yes in wrangler.jsonc. Season-specific links are supported in source; verify bot runtime before changing.
- Budget: 95,000 conservative daily estimated units; bulk ceiling unlocks 14,833 initially and approximately 15,833 each additional four-hour UTC window (maximum 94,000), keeping 1,000 for time-sensitive release snapshots. UTC midnight = 01:00 WAT. Provider-reported quota may differ. No manual import if exhausted. Do not increase caps/change billing/duplicate accounts as a shortcut. Storage guard 430 MB per DB; review actual provider metrics. HTTP 423 indicates budget stop; HTTP 507 indicates storage safety stop. Repeated stale metadata/digest or resolved records should incur no extra reservation.
- Enrichment: sync/metadata_seed.py uses current releases, reviewed popular series, pinned registries, popular catalogue and general pending queue. 100 scheduled attempts per run; up to 12 reviewed series within that limit. TMDB_ENABLED=no pauses (non-commercial opt-in and attribution required). Provider search uncertain -> review; no forced selection. A temporary provider outage may defer metadata while title importing proceeds. 50 reviewed on Dec 26, 18 evidence-verified + 6 already registered; 26 held because of competing identities, aliases, insufficient episode evidence or ambiguity. No automatic merges.
- Current releases: .github/workflows/current-releases.yml six times/day, reads bot snapshots; only exact consistent local identities and fresh availability contribute to homepage. Schedule dates are not availability guarantees. Homepage hides suspicious/unverified promo labels; raw newly imported catalogue is not editorial priority.
- Operational check: GitHub Actions > Vesta operational health (read only) > Run workflow on main, or run python sync/health_report.py in a trusted environment with EXIVUM_URL and SYNC_TOKEN. Outputs capability flags, bulk budget if available, cycle counts and feed ages. Warnings require inspection, not automatic repair. No writes. Check actual provider dashboards separately.
- Regression: node --test tests/*.test.mjs; python -m unittest discover -v -s tests; use repository CI and browser smoke test before deployment. Confirm Cloudflare build success, public health, mobile menu/search and release details. Public site stores metadata/references, not video.
- Revert a failed web code deployment via Git revert or previous Worker version. Do not drop D1 tables. Ensure compatible bot deep-link version on rollback.

## FilmBot: recovery and parser safety

- Live service: Render filmbot. Source parsers and routing: parse.py, release_filename.py, film_identity.py, identity_routing.py, film_rules.py, index.py, store.py, media_reference.py. Reusable media references and source-message observations are distinct. A stored identity alone is not proof a file can be delivered; test authorized representative records through the actual bot.
- Source catalogue collections: films (title IDs, title/year, count/hits), files (source file identity and metadata). Never expose raw file IDs/captions or secrets publicly. Preserve existing duplicate references; enrich verified evidence rather than overwrite unverified IDs.
- Schedule: film_release_schedule.py + film_digest_control.py; GitHub workflow "Vesta FilmBot v6.5 Digest regression and live schedule". The off-bot worker publishes only the schedule cache; live runtime sends briefings/digest. Check cache preview and actual messages separately.
- Owner reported approximately 750k files lost, 250k remaining at original source plus ongoing reindex into alternate channel. Actual restored count is not yet confirmed. An old search entry may be unusable until the same file identity is recovered and delivery is verified.
- Prefix audit approved: 3,356 proposed, 2,214 applied, 1,142 held at apply. Follow-up audit verified the 2,214 remain at target; 1,075 formerly held have changed evidence, 67 need manual group review. PR #11 adds 21 explicitly corroborated @handle families and keeps earlier guards. Do not broadly strip @Tamil, language tokens or R_A_R_B_G-style labels without release evidence.
- After owner confirms indexing and recovery are finished: inspect draft diff and tests; rebase if necessary, obtain fresh read-only preview, merge/deploy once safe; use /filmrepair prefix-audit, review via /filmrepair review PAGE, approve exact fresh /filmrepair apply TOKEN only if evidence is correct. Never reuse token from an older preview. /filmrepair status, stop, resume, discard are supported; resume pending write safely before another plan. Inspect counts and sample actual file delivery. Do not restart during pending write.
- Final recovery reconciliation: compare restored canonical identities, usable saved media references, and explicit unavailable/unknown status. No claims of permanent Telegram file-reference validity. Check duplicate provenance, stale references, and whether re-index preserves old user-facing links. Keep held evidence for later.

## SeriesBot: schedule, identity, anime

- Source: series_parse.py, series_catalog.py, series_group_evidence.py, alias_integrity.py, parser_rules.py, media_reference.py, index_recovery.py, series_handlers.py. Two Mongo clusters are merged by exact show ID; never sum anomalous duplicate IDs or infer a same-title edition from popularity. Source collections include series_shows and series_files. Preserve original season/episode numbers and aliases.
- Latest schedule: release_schedule.py, schedule_identity.py, digest_v18.py, tools/v18_schedule_worker.py; .github/workflows/v18-external-schedule.yml six UTC refreshes (02:43, 06:43, 11:13, 14:43, 18:43, 22:43). Workflow dispatch default preview (apply_cache=false); scheduled or explicit apply_cache updates shared cache only, no Telegram posts/catalogue rewrite. VESTA_SERIES_SCHEDULE_ENABLED=false pauses scheduled refresh. Runtime must be deployed and read correct cache.
- Existing digest curation uses actual availability + verified identity + recent/scheduled popularity, including popular premieres. Review Harry Potter and other first-season releases against actual indexed episodes. Do not promote uncertain matches simply to grow digest count; one preview has three eligible shows.
- Anime: anime.py/ anime_details.py manage per-series destination config, pending candidate, manual override, late audio/quality edits, range catch-up and publication. .github/workflows/anime-discovery-release.yml refreshes independent anime cache twice/day (06:48, 11:18 UTC). /anime management, /anime add SID, /anime queue SID SEASON EPISODE, /anime queue, /anime history, /anime briefing, /anime catchup SID SEASON FIRST LAST. Use a forwarded destination message where supported and ensure bot is channel admin. Confirm actual per-channel delay and auto-send settings; do not assume a default or enable auto-send on all channels. Verify one intended post (including subsequent quality/audio update and no duplicates) only with owner and channel permission. Existing indexed files can support range catch-up without reupload.
- MST3K number-preserving repair completed: 131 applied / 34 groups. Series group repair Batch 6 complete: 535 applied / 80 groups. Held filename/episode evidence stays held. Do not rerun unchanged solely for completion counts.
- Before deploying current main, verify both writable Mongo connections, original runtime environment, existing aliases, season/episode deep links, membership/access guards and /digest. Run python -m unittest discover -v -p 'test_*.py' after installing requirements. Koyeb configuration was not independently verified during this handover; do not guess or scrape secrets.

## Remaining work, ordered by trigger

1. After UTC budget reset: confirm normal catalogue sync resumes, enrichment prioritizes the 24 verified entries, and no extra daily writes/import target changes. Compare latest ledger + cursor; avoid manual production sync when near cap.
2. Continue only evidence-based review of popular unresolved series/movies and fresh release inconsistencies. Unresolved identities are not automatically errors. Do not sweep or enrich every obscure title at once.
3. Confirm actual production SeriesBot deployment and digest/season links/anime live behavior. Inspect user-reported errors and use isolated tests; no unapproved channel publication.
4. Once recovery stops: FilmBot draft #11 follow-up and bounded reconciliation as above. No bulk file deletes. This is the principal remaining deferred intensive task.
5. After all initial title sweeps: verify film file backfill and representative downloads, performance, storage, and budget; let background work proceed. Do not promise a fixed completion date without live counts and throughput.
6. Optional later: director/cast browsing, games, broader curation, design changes. Do not prioritize until core reliability verified.

## Account handover

Share the ChatGPT Vesta project invite-only with the new account if desired. Reconnect GitHub and authorized provider access independently; never transfer tokens through messages. A free account or any coding agent can use repo source and this runbook for smaller maintenance tasks; local test instructions are above. Keep this document current whenever a deployment, quota, repair or operational assumption changes. The bots and Cloudflare/GitHub schedules do not require an active ChatGPT session.

## December 29 follow-up: prominence, Featured and imports

- Popular movie/series/anime browse and home rails blend verified TMDB historical/current prominence (70%) with bot hits (30%), deduplicating titles and falling back when one pool runs out. TMDB vote counts are keyed by verified numeric ID; no popularity score is identity evidence.
- Enrichment keeps the scheduled 100-attempt limit: protected recent releases, reviewed series, awards and live TMDB popularity/historical candidates, then prominent pinned seed candidates; local demand and newest-added fallbacks have small caps. Provider candidates require unique normalized title/year and independent exact identity confirmation. Uncertain matches remain pending/review; no bulk normalization or deletion.
- Feature slideshow: eight-second dwell, segmented progress, swipe/tap, hold-to-pause (no overlaid arrow or pause controls), reduced-motion and hidden/off-screen handling. No new writes or background requests.
- Initial series sweep completed (27,148 identities). Film titles 63,693 of approximately 170,969 source identities at audit time. Existing six-run schedule continues series incremental maintenance and prioritizes film-title first sweep; 75,000 daily D1 write budget unchanged. Reconciliation remains separate from import.
- Audit: 446 movie titles with 1,235 bot hits, 806 series titles with 25,363 hits; seven-day worker request count 3,438, not unique viewers. No verified browser-level analytics data yet.


### Dec 29: Film-first priority and write accounting
- Scheduled imports have up to 60 award candidates per run, before enrichment and normal import. The award lane is title-only, read-only on Mongo, verifies exact title/year and unique source identity (pinned seed or a unique exact TMDB search), checks existing website identity/provider bindings, and never moves the normal sweep checkpoint. Ambiguities remain held.
- Scheduled enrichment is capped at 50 attempts per run, further limited to one fifth of remaining estimated units at the pessimistic reservation rate. Award winners may take up to half of these attempts. Provider outages do not block ordinary import.
- The Worker returns measured, charged and reserved units for metadata writes as well as imports; workflow logs distinguish awards and metadata. 95,000 is an internal estimate ceiling, not Cloudflare measured usage. Keep monitoring provider usage and the separate 1,000-unit release reserve. No manual production runs near quota.

### Cinema discovery collections
- Discover contains original French New Wave (31), Italian Neorealism (19), New Hollywood (36), and the factual 2022 BFI Sight & Sound critics poll (100, ties retained; common release years). Source: https://www.bfi.org.uk/sight-and-sound/greatest-films-all-time.
- The collection API returns bounded title/year/explicit alias lookups; no speculative release-year changes. Unavailable or ambiguous links remain search links. The existing award import lane round-robins all six collections inside its existing 60-title limit; both curated and award enrichment share half of the existing metadata allowance. No schema migration, additional scheduled runs, or source writes.

### 2026-12-29 — Weekly discovery, cinematic movements and festival winners
- Fresh verified TMDB weekly ranks from the existing release snapshots drive Weekly discovery; legacy or stale data retains explicitly labelled Popular fallback. No extra scheduled refresh or quota increase.
- Japanese New Wave, German Expressionism, Hong Kong New Wave, Venice Golden Lion and Berlin Golden Bear are in the bounded curated import/enrichment queue. The existing shared caps remain unchanged. Award year is distinct from theatrical release year.
- Eight observed duplicate provider-ID pairs collapse in website discovery/search only while exact normalized identity evidence still holds. Both original detail/Telegram references remain reachable; no MongoDB repair or file deletion. Source reconciliation remains necessary. Other possible duplicates remain deliberately unmerged.
- Director filmography remains next: use verified person IDs and a bounded incremental index; do not scan/decompress all metadata or expose a provider key.

### 2026-12-29 — Catalogue-only director filmographies
- Verified TMDB movie crew person IDs (up to eight unique credited directors) are captured on the ordinary enrichment run. Names are display only; same-name directors cannot merge.
- Migration 0004 adds a sparse credit relation and insert/update/delete triggers; no existing-title scan or data rewrite. /api/director/:id joins only matched positive-count catalogue film rows, groups exact TMDB identity before stable year pagination, and never imports a provider filmography.
- Old verified movie identities receive a guarded credits-only card patch in the normal priority lane, capped at 10% of the existing per-run attempt limit (max 10). It preserves compressed metadata, names, locks, TMDB identity, and genres. Successful empty credits are final; stale or already patched rows are free no-ops. No increase to daily write ceiling.
- Legacy director names remain plain until a verified ID is available. Viewer requests use the local sparse relation rather than TMDB or a catalogue-wide metadata scan.
