# Catalog operations

How the catalog is filled, kept current, measured and recovered. The design is
in [Catalog and community](../architecture/catalog-and-community.md).

## Commands

| Command                                                    | What it does                                                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm run catalog:migrate`                                  | applies `db/catalog` migrations (forward only)                                      |
| `npm run catalog:bootstrap`                                | imports every entity, company, game, event and time to beat; resumable              |
| `npm run catalog:sync`                                     | one pass of the worker: whatever is due (inbox, reconcile, community, embeds)       |
| `npm run catalog:reconcile`                                | incremental games and companies by `updated_at`, then drains the webhook inbox      |
| `npm run catalog:backfill`                                 | rewrites stored rows from an older field policy, locally, without IGDB              |
| `npm run catalog:relevance:rebuild`                        | recomputes every relevance tier in batches, then `ANALYZE`                          |
| `npm run catalog:backfill-columns [-- --restart]`          | fills the filter columns (catalog 0008) from stored documents, without IGDB         |
| `npm run catalog:status`                                   | sizes, room under the ceiling, tiers, jobs, inbox, community, embeds, websites      |
| `npm run catalog:benchmark`                                | search relevance corpus (fails on a miss) and p50/p95/p99 of search and page reads  |
| `npm run community:stats:rebuild`                          | rebuilds uloggd's popularity, trending and ratings and projects them to the catalog |
| `npm run community:trending:rebuild`                       | the same job (trending is part of it)                                               |
| `npm run embeds:discover`                                  | reads spawnd's live catalogue into the embed registry (the worker does it daily)    |
| `npm run embeds:sync [-- --file=]`                         | loads a spawnd file into the registry by hand: adds and updates, never removes      |
| `npm run embeds:verify`                                    | checks every embed URL and updates its status                                       |
| `npm run igdb:webhooks:status`                             | what IGDB has registered against what uloggd wants; whether the route answers       |
| `npm run igdb:webhooks:sync`                               | dry run of the registration; `-- --apply` registers the missing ones                |
| `npm run igdb:webhooks:test -- --endpoint=games --id=1942` | asks IGDB to send a test event                                                      |

Staff can read the same status as `catalog:status` at `GET /api/ops/catalog`
(anyone else gets a 404). The route reads through the site's catalogue pool,
which stops any statement after 3 s; `catalog:status` sets no such limit.
Under `websites`, `null` means catalog 0007 is not applied and
`{ "error": "unavailable" }` means its counts failed (the reason is logged as
`[catalog] website status unavailable`); the rest of the status answers
either way. `filter_columns` follows the same rule for catalog 0008, and
`embeds_discovery` is the spawnd discovery's last run: `completed`,
`aborted` with the reason in `detail`, or `running` for one that stopped
halfway (see
[The spawnd catalogue](spawnd-catalogue.md)).

In production the worker (`src/server/runtime/catalog-worker.js`) runs
`catalog-sync.mjs --worker` every five minutes under a Redis lease, so two
instances never run the same job.

## Bootstrap

```bash
npm run catalog:bootstrap                 # everything, resuming where it stopped
npm run catalog:bootstrap -- --only=games # one phase
```

- Paced at one IGDB request per 1.1 s through the shared gate, so the site's
  own budget is untouched. 429s, retries and request counts are in the report.
- Each phase writes a checkpoint after every committed batch. Stopping it
  (Ctrl+C, a crash, a deploy) loses nothing; run the same command again.
- The **storage guard** stops a phase before the database would pass 8 GiB at
  the observed growth rate, with status `storage_guard`. Do not raise or remove
  it; free space or upgrade the database, then run again.
- Snapshots and the final report go to
  `.migration-artifacts/catalog/bootstrap-<run>.jsonl` and `.report.json`:
  speed, fetch and write p50/p95, sizes, tiers, local against IGDB counts.

## Webhooks

1. Generate a secret of at least 24 characters and set `IGDB_WEBHOOK_SECRET` in
   the Square environment (and `.env.local` for the CLI). Never print or log it.
2. Deploy, then `npm run igdb:webhooks:status`: the route must answer 401 to an
   unsigned call (503 means the secret is missing in production).
3. `npm run igdb:webhooks:sync` shows what would be registered;
   `-- --apply` registers it. Webhooks it does not recognise are listed, never
   deleted.
4. `npm run igdb:webhooks:test -- --endpoint=games --id=<id>` and watch
   `catalog:status` (`webhook_inbox.processed_24h`).

IGDB disables a webhook that keeps failing; `status` shows it, and reconciliation
covers the gap until it is re-registered.

## Production order

1. `catalog:migrate` (catalog 0003) and `db:apply` (main 0110). Both are
   additive; the running site keeps working on the old code.
2. Deploy the compatible build; smoke test a game page, a company page, search
   and the home page.
3. `embeds:sync`, `community:stats:rebuild`.
4. `catalog:bootstrap` (resumable; watch `catalog:status`).
5. `catalog:relevance:rebuild` (runs `ANALYZE`), then `catalog:benchmark`.
6. Register webhooks once `IGDB_WEBHOOK_SECRET` is in production.
7. Verify: `catalog:status` shows complete counts, an empty inbox backlog and
   recent job times.

### Field policy 4 and website history (catalog 0007)

The build with field policy 4 writes `catalog.game_websites` in every games
transaction ([Website types and first-seen dates](../architecture/catalog-and-community.md#website-types-and-first-seen-dates)),
so the order is strict:

1. `catalog:migrate` (catalog 0007): re-adds the lookup kinds check with
   `website_types`, creates the table, its index and the runtime grant.
   Additive; the running build ignores the new table. Deployed first, the new
   build would fail every games write on the missing table, and a
   `website_types` bootstrap would fail the kinds check.
2. Deploy the policy 4 build. From then on webhooks and reconciliation move
   the games they rewrite to policy 4. Deployed before step 1, its first
   replica reports `down` with `checks.catalogSchema: false` and the deploy
   waits there, then stops, without touching the others
   (`local-ci-and-deploy.md`, "Migrations come first").
3. `catalog:bootstrap -- --only=website_types,games`: the lookup table first,
   then every game again, so every stored game carries website types and its
   links get dated rows. Expected, not measured: about 760 IGDB requests
   (about 377,000 games at 500 a request, through the shared gate) and about
   40 minutes. Resumable like any bootstrap.
4. The bootstrap's closing `ANALYZE` covers `catalog.game_websites` too
   (since 2026-10-15); after a walk run by an older checkout, run
   `ANALYZE catalog.game_websites` on the catalog database by hand.
5. `catalog:status`: complete counts, room under the ceiling, recent jobs.
   Under `websites`, `games_tracked` comes close to `games_total` once the
   re-walk is done (a game IGDB no longer returns stays behind),
   `games_with_types` is well above zero (IGDB sent the types) and
   `type_table_verified` is `true` (`website_types` id 1 is still "Official
   Website"; while it is `false`, no link counts as official).

What the re-walk costs:

- Every game row is rewritten once, which leaves about one dead tuple per game
  in `catalog.games` (and its TOAST) until autovacuum makes the space
  reusable. On-disk size grows and does not shrink. Before starting, check in
  `catalog:status` that there is room for about another copy of
  `catalog.games` plus the new table (about 300 bytes a link, measured on
  local fixtures); the storage guard stops the phase before the ceiling.
  Never `VACUUM FULL` to win it back: it locks the table and needs the space
  twice.
- Each process's Qirvox change feed sees almost every game change during the
  walk and syncs it incrementally. No index rebuild is needed; tiers and
  scores do not change.
- Rolling back to a build before policy 4 leaves the table in place, unused. A
  lower policy never replaces a higher one, so games already rewritten under
  policy 4 are not updated by that build until policy 4 is deployed again.

### Filter columns (catalog 0008)

The build with the new search filters writes the filter columns in every
games upsert and reads them in every filtered search
([Filter columns](../architecture/catalog-and-community.md#filter-columns)), so
the order is strict:

1. `npm run catalog:migrate` (catalog 0008), in a quiet window. It builds two
   indexes on existing columns (`perspective_ids`, `engine_ids`) under a SHARE
   lock, during which pages and search keep reading and catalogue writes (the
   worker, a webhook) wait; then adds five columns with constant defaults (no
   rewrite) and builds their indexes while they are still empty, under the
   ACCESS EXCLUSIVE lock the column change takes, which also holds reads until
   the commit. Measured on a local copy of the catalogue (379,360 games,
   2026-10-16): 1.8 s in all, about 1.2 s of it with reads held; production's
   disk may be slower. The runner wraps the file in one transaction with an 8 s
   lock timeout, so `CONCURRENTLY` is not available; if the lock cannot be had
   (a long read in the way), the migration stops and changes nothing, and
   running it again is safe.
2. Deploy. The replica health checks `catalog.games_steam_app_id`, so a build
   that goes out before step 1 stops at its first replica
   (`checks.catalogSchema: false`). From the deploy on, every game the worker
   writes carries its filter columns, and the first worker turn runs the
   spawnd discovery (it has no checkpoint yet), then once a day.
3. `npm run catalog:backfill-columns`: fills the rows written before 0008 from
   their stored documents. No IGDB request; `updated_at` is left alone, so
   Qirvox does not re-read the catalogue; only the parts of each payload the
   columns need leave the database. It takes the catalogue jobs' Redis lease,
   so the worker skips its turns until it is done, and resumes from its
   checkpoint (`backfill:filter-columns`) if stopped; `-- --restart` walks
   from the first game again. Measured locally: 107 s for 379,360 games,
   266,085 rows changed, then `VACUUM (ANALYZE) catalog.games`. Each changed
   row leaves a dead tuple until that vacuum, so check `catalog:status` for
   room under the ceiling first (about one more copy of the changed rows).
   Until it has run, the language, age rating and Steam filters see only the
   games written since the deploy.
4. `npm run embeds:discover`, once every replica runs the new build and the
   backfill is done. Not optional, for two reasons. Demos with no IGDB id are
   matched through the Steam ids the backfill just wrote, which the first
   discovery (step 2) could not see. And a replica still on the previous
   build during the rollout may have run its 6-hourly `embeds-sync`, which
   re-pins the packaged `spawnd-games.json` and marks every demo missing from
   that file `removed` at once; the new discovery is not due again for 24
   hours, and a listing that names those demos makes them `active` again.
5. `npm run catalog:status`: `filter_columns.backfill.status` is `completed`
   and `games_with_steam_id` is about half the games (175,464 of 379,360 on
   the local copy); `embeds_discovery` shows the run from step 4.

Rolling back leaves the columns and indexes in place; the previous build
never reads them, but it keeps writing, and the new build repairs neither of
these on its own when it comes back:

- its games upsert rewrites documents without the filter columns, so a game
  IGDB changed meanwhile keeps the language, age rating and Steam values of
  its older document, and the worker never runs the backfill by itself;
- its worker re-pins the packaged `spawnd-games.json` every 6 hours, which
  marks every demo missing from that file `removed` (without counting
  `missed_listings`), and the new discovery may not be due for a day.

So after redeploying this build over a rollback, run
`npm run catalog:backfill-columns -- --restart` (every game again, whatever
the checkpoint says), then `npm run embeds:discover`, then check
`catalog:status` as in step 5.

### Field policy 5 (age rating descriptors)

Policy 5 also asks IGDB for each age rating's content descriptors and synopsis,
which the game page's ratings dialog shows
([Field policy](../architecture/catalog-and-community.md#field-policy)). They
live in the stored payload: no migration, and nothing breaks before step 2.

1. Deploy. A game stored under an older policy keeps showing its ratings,
   without descriptors or synopsis. From then on webhooks, reconciliation and
   repairs write the games they fetch under policy 5, so a game IGDB changes
   gains them on its own. A replica still on the previous build during the
   rollout cannot replace a game already written under 5: that write is
   skipped, and the game keeps its document until IGDB changes it again or
   step 2 runs.
2. Optional, the owner's call: `npm run catalog:bootstrap -- --only=games`
   walks every game again so every stored rating carries them.
   `catalog:backfill` cannot: the text exists only in IGDB's answer. Expected,
   not measured: the cost of the policy 4 re-walk above (about 760 IGDB
   requests through the shared gate, about 40 minutes, a dead tuple per game
   until autovacuum, so room for about another copy of `catalog.games` first).
   No index rebuild; tiers, scores and filter columns do not change.
3. `npm run catalog:status`: complete counts, room under the ceiling, recent
   jobs.

## Rules

- Never `DROP` or `TRUNCATE` `catalog.games`, recreate the schema, or run
  `VACUUM FULL` in production. `ANALYZE` after large writes.
- New indexes come with an `EXPLAIN ANALYZE` that shows the query using them.
- Never `FLUSHDB`; invalidate keys.
- Never log `TWITCH_CLIENT_SECRET`, the IGDB token, `IGDB_WEBHOOK_SECRET`,
  database passwords, TLS keys or Redis credentials.

## Recovery

| Symptom                                  | Do                                                                                                                          |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| a bootstrap phase is `failed`            | read the `detail` in `catalog:status`, fix the cause, run the same command again                                            |
| a phase is `storage_guard`               | stop; check sizes in `catalog:status`; make room or upgrade before resuming                                                 |
| inbox `given_up` above 0                 | read `last_error`; once fixed, `update catalog.webhook_inbox set attempts=0, available_at=now() where processed_at is null` |
| a game page says the game does not exist | a `repair` event was queued; `catalog:reconcile` drains it                                                                  |
| tiers look wrong after a rule change     | `catalog:relevance:rebuild`                                                                                                 |
| games writes fail: no `game_websites`    | catalog 0007 is missing under policy 4: `catalog:migrate`, then rerun a failed bootstrap phase and reset any `given_up`     |
| games writes fail: no `steam_app_id`     | catalog 0008 is missing: `catalog:migrate`, then reset any `given_up` in the inbox                                          |
| demos stopped updating                   | `embeds_discovery` in `catalog:status`: an `aborted` reason (challenge, not_json, untrustworthy_listing...) and its time    |
| community numbers stale                  | `community:stats:rebuild`; check the worker's `community` checkpoint                                                        |
