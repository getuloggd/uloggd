# Qirvox in production: game search

Catalogue search (the global search and its suggestions, the catalogue
page with its filters, and the tab counts) is answered by Qirvox, with
PostgreSQL search as the fallback. Nothing else uses it yet.

## The path of a search

```
/api/igdb/search, /api/v1/games, /api/v1/search/counts
  -> integrations/igdb/igdb.ts (searchGames, searchCatalogGames, countGames)
  -> features/catalog/server/persistent-catalog.ts (localSearch: 60 s cache)
  -> provider(), chosen once per process by SEARCH_ENGINE
       qirvox    FallbackSearch(QirvoxSearchProvider, PostgresSearchProvider)
       postgres  PostgresSearchProvider (measured the same way)
```

With Qirvox:

| operation            | Qirvox                                                                                                                                         | PostgreSQL                                                                                                                                                           |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| search (12)          | finds and ranks: 20 ids (8 spare)                                                                                                              | `hydrate`: the rows of those ids, in that order, without deleted games                                                                                               |
| catalogue page       | up to 2,400 ranked ids (every page the catalogue lets you reach), decided as one page of 24 (`page`), so the first page is the search box list | `browseCandidates`: the page's filters and explicit sort over those ids only, relevance (Qirvox's order) otherwise and as the tie-break, then the page and the total |
| count                | its count of matches, capped                                                                                                                   | not asked                                                                                                                                                            |
| page without a query | not asked                                                                                                                                      | the catalogue's own browse, as before                                                                                                                                |

PostgreSQL never runs the text search again on the Qirvox path. With a query and no type chosen in the filters, every type the search found is shown, as in the search box; the default of main games, remakes and remasters is for browsing without one. The filters
are the same SQL as PostgreSQL search's own (`filterClauses` in
`catalog-postgres/search-provider.ts`, shared, not copied), so a filter
means the same thing whichever engine found the games. Pages come from one
fixed candidate list, so they never repeat or skip. Permissions and
visibility stay with uloggd: the game adapter decides which games may
appear and when (`game-documents.ts`), and PostgreSQL drops anything deleted
since the index saw it.

## Fallback

`FallbackSearch` (`features/catalog/server/search-engine.ts`) answers with
PostgreSQL search whenever Qirvox cannot:

| reason    | when                                                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `warming` | the index is still loading (boot, a recycled worker)                                                                   |
| `failed`  | the module or the index could not be loaded (no binary for the platform, no catalogue access); retried every 5 minutes |
| `timeout` | Qirvox and its hydration took more than 2 s                                                                            |
| `error`   | anything thrown, including a Rust panic (napi-rs `catch_unwind` turns it into an exception)                            |

The user always gets PostgreSQL's answer instead of an error. Each fallback
is counted by reason, the first of each kind is logged at once, and
`/api/health/search` shows the counts.

## The index of a worker

`integrations/qirvox/catalog-index.ts`. Each Node worker (three in the
cluster) holds its own index, about 85 MB outside the V8 heap.

1. **Boot.** `instrumentation.ts` starts loading when the worker starts, in
   the background; until it is ready, PostgreSQL answers. One index per
   process: the state lives on `globalThis`, because Next bundles the
   instrumentation hook and the routes separately.
2. **Snapshot or build.** If `QIRVOX_DIR` (default `<tmp>/uloggd-qirvox`)
   holds a snapshot under 24 hours old, the worker opens it (about 1.5 s, on
   libuv's pool). Otherwise one worker builds from the catalogue under a
   lock file (`build.lock`; a lock older than 15 minutes belonged to a dead
   worker and is taken over), reading by id in pages of 5,000, read-only,
   about 5 s locally; it writes the snapshot (temporary file, rename) and
   the others open it. A corrupt or incompatible snapshot (checksum,
   version) is rebuilt.
3. **Sync.** Every minute: the games whose `updated_at` passed the cursor
   (every catalogue write sets it: the IGDB upsert, tombstones, the
   relevance rebuild), and the games whose popularity was recomputed
   (`community_signals.computed_at`). New, renamed, re-aliased, hidden or
   deleted games are upserted or removed in place. The query re-reads two
   minutes before the cursor and skips what it already applied, because a
   transaction's `updated_at` is its start, earlier than when it becomes
   visible. Migration `db/catalog/0006_games_changes.sql` indexes
   `(updated_at, id)` for this.

Updates leave dead entries; past 25% the engine rebuilds beside the live
index and swaps it in, searches continuing.

## Deploy and rollback

- `.github/workflows/deploy.yml` builds the Linux module with the napi-rs CLI
  (`npm run build` in `qirvox/node`) and runs its tests against the real
  binary before the application's checks; `package-square.sh` puts
  `qirvox/node/{index.js,qirvox.linux-x64-gnu.node}` beside the standalone
  server, and the deploy refuses a tree without it or with a non-ELF binary.
- The snapshot is not shipped: it is built from the catalogue on the server
  and kept in `QIRVOX_DIR`. Nothing large goes into git or the deploy.
- **Rollback without a deploy:** set `SEARCH_ENGINE=postgres` on the host and
  restart. **Rebuild the index:** delete `QIRVOX_DIR` (or wait 24 hours) and
  restart; workers fall back to PostgreSQL while one rebuilds.
- `SEARCH_SHADOW_SAMPLE` (0 to 1, default 0): that share of Qirvox-answered
  global searches also runs on PostgreSQL after the answer has gone, and
  the agreement (same first result, overlap) is counted. It costs a
  PostgreSQL search each, so keep it small and temporary.

## Observability

- `/api/health/search`: the answering worker's engine, index state, origin
  (snapshot or build), document count, last sync and its error, counts per
  path, fallbacks by reason, latency percentiles, shadow agreement. No
  queries, no people.
- Logs: `qirvox.index` (ready, built, synced, failed) and `search.engine`
  (a summary per worker every five minutes; the first fallback of each
  kind at once).

## Measured (local copy of the catalogue, 379,355 games, 52 corpus queries)

Layer by layer (`npm run qirvox:benchmark:path`, 9 rounds):

| path                                              |     p50 |      p95 |      p99 |
| ------------------------------------------------- | ------: | -------: | -------: |
| Qirvox through napi-rs (ids only)                 | 0.40 ms |  1.44 ms |  2.32 ms |
| Qirvox + hydration (global search)                | 1.84 ms |  3.37 ms |  5.19 ms |
| Qirvox catalogue page (2,400 candidates filtered) | 4.60 ms | 18.95 ms | 40.65 ms |
| PostgreSQL search (the fallback)                  | 30.5 ms |  83.8 ms |   210 ms |

Whole request, uncached, one call per query (`scripts/qirvox/endpoint-benchmark.mjs`):

| endpoint           | Qirvox                           | PostgreSQL                                                    |
| ------------------ | -------------------------------- | ------------------------------------------------------------- |
| `/api/igdb/search` | 8.7 / 14 / 21 ms                 | 41 / 154 / 508 ms                                             |
| `/api/v1/games`    | 13.5 / 101 / 195 ms, no failures | 1,196 / 2,709 / 2,907 ms, 7 of 52 over the pool's 3 s timeout |

The PostgreSQL catalogue page is slow here for the reason in
benchmarks.md (its trigram branch plans badly on this local copy); in
production it is faster, so that row is not a fair production comparison.
The global search row matches production's last report (41 ms p50).

## Limitations

- Each worker holds an index (3 x ~85 MB) and builds or opens it on boot.
- A filtered page sees at most 2,400 candidates, the same depth the
  catalogue lets you page to. A filter that keeps few games and a common word
  miss each other there: measured on the local snapshot index (2026-10-16),
  "the" matches 38,152 games and none of spawnd's playable demos is among
  Qirvox's first 2,400, while the catalogue's own search finds ten ("of":
  one of three, "game": none of four). A query inside a set chosen game by
  game (`demo`, `played`, `library`, `wishlist`; `keepsToChosenSet`) is
  therefore searched by PostgreSQL, which filters before it ranks: ten
  demos for "the" in 95 ms on the local copy. Every other filter with a
  query (a language, an age rating, a franchise) still sees the first
  2,400; typing more of the name finds the rest. Qirvox's own allow-list
  (`only` in SearchOptions, applied in the `allowed` closure) would keep
  Qirvox's ranking for those sets; it is not built.
- The tab count (Qirvox's match count) and the catalogue total (candidates
  that pass the page's filters) measure different things, as they did with
  PostgreSQL (245 and 183 for "mega man" there).
- Suggestions are the global search itself; there is no separate
  autocomplete to migrate.
