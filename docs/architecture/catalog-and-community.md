# Catalog and community

IGDB tells uloggd **what a game is**. uloggd decides **what people think of it
and what is worth showing**. This document is the boundary between the two and
how each side is stored, ranked and kept current.

| Owned by IGDB (identity, catalog, metadata)                                | Owned by uloggd (every community signal)                     |
| -------------------------------------------------------------------------- | ------------------------------------------------------------ |
| ids, names, slugs, aliases, summaries                                      | the public rating (0 to 100) and how many rated              |
| type, status, release dates, platforms, genres, themes, modes, engines     | popularity and trending                                      |
| companies, franchises, collections, relations between games                | wishlists, completions, players, reviews, lists, awards      |
| covers, artworks, screenshots, videos, websites, age ratings, time to beat | discovery shelves, recommendations, the order of search ties |

No IGDB rating, rating count, follow count or hype number is shown to anyone,
sorted by, or stored as a score. Two IGDB numbers are kept, under names that say
what they are for: `igdb_rating_count_hint` and `igdb_hype_hint`. They feed
**only** the relevance tier below, which tells a real game from catalog noise.
IGDB's time to beat is shown as IGDB's (it says so on the page); nothing is
scraped from anywhere else.

Search may filter by IGDB's facts about a game (platforms, genres, languages,
age ratings, status, IGDB's time to beat), saying "IGDB's estimate" beside
the time to beat. A filter only part of the catalogue can answer carries no
note: the "where known" pills were noise to the owner (2026-10-19). It never filters or sorts by an IGDB number about people: the
community filters and sorts (rated, reviewed, in N libraries, trending, most
rated) read uloggd's own signals.

## Storage

The catalog lives in its own PostgreSQL database (`CATALOG_DATABASE_URL`,
schema `catalog`, mTLS, role `uloggd_catalog`), separate from the main
database that holds people and their data.

| Table                             | What it holds                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `catalog.games`                   | every IGDB game: hot columns for filters and ranking, plus the policy document (`payload`) a page renders   |
| `catalog.companies`               | every IGDB company, with `developed` and `published` id arrays                                              |
| `catalog.entities`                | genres, themes, modes, perspectives, engines, platforms, game types, website types, franchises, collections |
| `catalog.game_websites`           | each game's websites, one row per address, with when uloggd first saw it and since when it has had its type |
| `catalog.objects`                 | other IGDB objects a page actually uses (events)                                                            |
| `catalog.external_game_durations` | time to beat, by source (`igdb`)                                                                            |
| `catalog.community_signals`       | a read copy of uloggd's own numbers, projected from the main database for ranking                           |
| `catalog.webhook_inbox`           | IGDB webhook events, durable, processed out of any request                                                  |
| `catalog.game_embeds`             | the playable demo registry (spawnd)                                                                         |
| `catalog.sync_checkpoints`        | where each job stands: cursor, high water mark, status, counts                                              |

Relations between games are id arrays on the game (`dlcs`, `remakes`, `ports`,
`bundles`, `similar_games`, `parent_game_id`, `version_parent_id`,
`collection_ids`, `franchise_ids`). There is no generic relation table: every
read that needs one starts from a game and already has the ids.

Two of these facts are shown, so an add-on never passes for the game itself.
What an entry is (`game_type`) is `Game.type` and `type` in the public game
shape; the game page shows it as the "Category" row, and search cards tag
anything that is not a main game. The game it belongs to is `parent_game`,
else `version_parent` (`baseGameOf` in `src/integrations/igdb/igdb.ts`), read
with the page's related cards and shown as the "Base game" row; with neither
in the catalogue there is no row.

A document keeps IGDB's order for its videos, which is the order they were
added. The game page takes the last six and shows the newest first.

Images are IGDB `image_id`s only; the bytes stay on IGDB's CDN.

Deletion is a **tombstone** (`deleted_at`), never a `DELETE`. A deleted game
leaves search and discovery but still resolves by id and slug, so a library,
review or list that points at it keeps working.

## Field policy

`src/integrations/igdb/catalog-field-policy.ts` is the one place that says which
IGDB fields are imported (`IGDB_GAME_CATALOG_FIELDS`,
`IGDB_COMPANY_CATALOG_FIELDS`, `IGDB_ENTITY_FIELDS`), grouped by purpose, and
which are deliberately left out (`IGDB_EXCLUDED_COMMUNITY_FIELDS`). Never
`fields *`. Relations are requested as ids, which keeps a 500-game page small.
The repository strips anything outside the policy before writing, so a field
cannot leak into storage by accident.

`CATALOG_FIELD_POLICY_VERSION` is stored on each row. Changing the policy means
bumping the version; a row from a newer policy replaces an older one even with
the same `updated_at`, and `catalog:backfill` reprocesses stored rows.

Policy 4 asks for each website's `type` (a `website_types` id; 1 is "Official
Website") and IGDB's `trusted` flag, and copies the `website_types` lookup
table, so a game's own site can be told from a store page or a fan wiki. It never asks for `websites.category`, the deprecated enum `type`
replaced. `src/integrations/igdb/catalog-websites.ts` turns the websites of a
document of any policy into the rows of `catalog.game_websites` (below).

The types exist only in IGDB's answer, so policy 4 reaches stored games
through IGDB: the games re-walk in
[Catalog operations](../operations/catalog-operations.md), webhooks and
reconciliation. `catalog:backfill` rewrites stored payloads, and only those
below policy 3, so a row it stamps 4 still has untyped links. That is why a
type counts as learned when it goes from none to a value, not when the policy
number changes.

Policy 5 asks for each age rating's content descriptors
(`age_ratings.rating_content_descriptions.description`) and synopsis
(`age_ratings.synopsis`, a free text some boards write to explain the
rating): what the board says about the game, shown in the game page's
ratings dialog as IGDB has it, in the board's language and never translated.
It does not ask for `rating_cover_url`: the badges are uloggd's own files under
`public/age-ratings`, and an image is never stored as an address. The text
exists only in IGDB's answer, so it reaches a stored game only when the
worker fetches that game again (a webhook, reconciliation, a repair, or the
games re-walk in [Catalog operations](../operations/catalog-operations.md)).
`src/integrations/igdb/catalog-age-ratings.ts` reads the ratings of a document
of any policy; one stored before 5 shows its ratings without descriptors or
synopsis.

## Write rules

`PostgresCatalogRepository.upsert` is the only writer of games, and it is
idempotent:

- a row is replaced only by a document with a newer or equal IGDB
  `updated_at` under the same policy, or by any document from a newer policy;
  an out-of-order event cannot write older data;
- a partial document (a card) never replaces a complete one;
- a tombstone is lifted only by a document IGDB updated after the deletion;
- a slug that moved to another id is released first (renamed `slug~id`), in the
  same transaction;
- unchanged payloads are skipped, so a re-run writes nothing, unless the
  row's filter columns differ from what the document gives (a row the 0008
  backfill has not reached yet);
- the filter columns are derived from each document it writes (below);
- the websites of every complete document it writes are brought up to date in
  `catalog.game_websites`, in the same transaction (next section).

## Filter columns

Catalog 0008 keeps the facts the search filters ask about as columns with
indexes, so a filter reads an index instead of every candidate's payload:

| Column                                                   | From the document                                                                                           | Index         |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------- |
| `steam_app_id`                                           | the first `external_games` entry with `external_game_source` 1 and a whole number uid, as the page reads it | partial btree |
| `interface_locales`, `audio_locales`, `subtitle_locales` | `language_supports` by support type: each locale ("pt-BR") and its language alone ("pt")                    | GIN           |
| `age_ratings`                                            | `age_ratings` as `BOARD:RATING` ("CLASS_IND:12"), on the boards' scales in `features/age/age-ratings.ts`    | GIN           |

0008 also indexes `perspective_ids` and `engine_ids` (GIN); the engine filter
keeps engine names in links and reads `engine_ids` through
`catalog.entities`.

`filterColumnsOf` (`src/integrations/catalog-postgres/filter-columns.ts`) is
the one derivation: the upsert writes its result beside each document, and
`catalog:backfill-columns` gives rows written before 0008 the same result from
their stored payload, without IGDB and without touching `updated_at` (Qirvox
indexes names, not these columns). A pending or refused classification (ESRB
RP, ACB RC, GRAC testing) is not a rating and is not stored. Each board's
scale is ordered mildest first, so "up to ClassInd 12" is L, 10 and 12, and
ACB's advisory M stays below its restricted MA15+.

Time to beat needed no column: IGDB's estimates are already a table,
`catalog.external_game_durations`, and the filter asks it for the main story
("hastily", the page's "Campanha").

## Search filters

Every filter is described once, in
`src/features/catalog/catalog-filter-definitions.ts`: its address parameter,
kind, bounds, default, labels in three languages, the drawer group it belongs
to and its API reference note. The URL reader and writer
(`catalog-filters.ts`), the active count and the API reference rows walk that
list; the SQL (`catalog-postgres/filter-clauses.ts`) and the end-to-end test
catalogue (`igdb-e2e.ts`) are tables keyed by the same names, so the compiler
refuses a filter either of them forgot.

`filterClauses` is shared by the PostgreSQL search and by pages built from
Qirvox's candidates, so a filter means the same thing on either engine. Every
value reaches SQL as a parameter.

- **Browse floor.** Without a query, browsing shows normal and established
  games; "include lesser-known games" (`obscure=1`) adds obscure ones without
  ever showing a tier. A set somebody chose game by game, spawnd's playable
  demos (`demo=1`) or the viewer's played, library or wishlist games, is shown
  whatever its tier.
- **Chosen sets with a query.** Qirvox ranks the whole catalogue and hands the
  filters its first 2,400 candidates; a small set and a common word miss each
  other there (for "the", none of the playable demos is among Qirvox's first
  2,400, where the catalogue's own search finds ten). A query inside a chosen
  set is therefore searched by PostgreSQL, which filters before it ranks. Any
  other filter with a query still sees Qirvox's 2,400 candidates
  ([Qirvox in production](../qirvox/production.md#limitations)).
- **The viewer's games.** `played`, `library`, `unplayed`, `wishlist` and
  `hideIgnored` take id sets the server reads as the viewer, never from the
  address (`CatalogSearchFilters.viewer`). Without them the filter matches
  nothing. A search that uses them never enters the shared catalogue cache.
  `/api/v1/games` answers them only to a session or a key holding
  `library.read` (401 with no identity, 403 `insufficient_scope` without the
  scope), as `private, no-store`
  ([the public API](public-api.md#resources-and-scopes)).
- **Sorts.** popular (uloggd popularity, then catalogue relevance), trending
  (uloggd trending), rating and most rated (uloggd ratings), newest, oldest,
  anticipated and name. None reads an IGDB number.
- **The search page.** The toolbar over the results has "Filtros" (counting
  what the drawer set), the toggles of the definitions marked `quick` (Demos
  with spawnd's mark first, then released and coming soon, then played, in my
  library and not played for somebody signed in) and the order. On a phone
  the toggles have a row under the other two; wider it is one row, from
  621px for the three anybody has and from 55rem of results for the six of
  somebody signed in, where they fit in every language
  (`catalog-toolbar-classes.ts`, read by the route's skeleton too). The Demos
  count is the total of the same search with `demo=1`. Played and not played
  turn each other off, as released and coming soon do. The drawer holds
  every filter, by group, with "estimativa do IGDB" beside the time to beat
  (no note beside the partial ones since 2026-10-19). An empty number box
  steps from the number it shows ("Até" 2026 goes to 2027 on the way up, not
  to the minimum, 1950, as the browser's spinner would); "Tem português" is the
  interface, audio and subtitle filters with `pt`, and the age filter opens on
  the reader's board. Somebody signed out is never offered the viewer's
  filters, and a link carrying them searches without them. An answer that
  used them is never remembered by the page (`useApi`'s memory is the
  page's, not the account's).

Browse timings for broad filters and each sort are in
[Qirvox benchmarks](../qirvox/benchmarks.md#catalogue-browse-without-a-query-2026-10-16).

## Website types and first-seen dates

A game's payload only knows what IGDB says today, so it cannot say whether a
host has been this game's official site for long.
`catalog.game_websites` (catalog migration 0007) keeps the answer, one row
per game and address (`url` as `catalog-websites.ts` serialises it, `host`
without the root dot). `PostgresCatalogRepository.upsert` is its only writer,
inside the transaction that writes the game. Rows are never deleted, and the
runtime role has no `DELETE` on the table: a link IGDB drops gets
`removed_at`.

- `first_seen_at` and `first_seen_basis`: when the link first appeared.
  `stored_document` when a document stored before tracking already listed it,
  else `observed` at the write. Kept for ever.
- `present_since`: when the current unbroken listing began. Equal to
  `first_seen_at` until the link is removed and comes back.
- `type_since` and `type_since_basis`: when the current type began.
  `first_typed` (assumed equal to `present_since`) for the first type of a
  link known only from documents before policy 4, else `observed`.
- `type_observed_at`: when uloggd first wrote the current type value. Reset
  when the type changes or the link comes back; never backdated.
- `removed_at`: a complete document no longer lists the link. Cleared when it
  comes back.
- `igdb_website_id`, `type`, `trusted`: as the latest complete document says;
  a document that gives no type clears it. A type past the `integer` column
  counts as none, so one odd link cannot fail the batch of games it came in.

How the dates are kept:

- **Stored documents.** For a game stored before tracking (field policy below
  4, or only ever a card), the write reads the stored payload and locks the
  row (`FOR UPDATE`) before replacing it. A link that payload listed is dated
  by its `refreshed_at`, when that document was written: a lower bound on the
  link's age, never a guess past it. A link it listed and the new document
  dropped is kept as removed. The lock matters: an older build rewriting the
  game in between would otherwise leave a date that belongs to a document no
  longer stored.
- **Types.** Documents before policy 4 carry no type, so the first type a
  stored link receives is assumed to date from `present_since`
  (`first_typed`). That assumption is for display only. Someone who controlled
  a fan site listed for years could switch its IGDB type to Official Website
  just before the re-walk, and `type_since` would claim years. Every rule
  about how long a link has been official reads `type_observed_at` when the
  basis is `first_typed`. A type gained later, a changed type and the type of
  a link that came back are `observed`.
- **Order.** Each of `first_seen_at`, `present_since`, `type_since` and
  `type_observed_at` is at least the one before it, also when two writes race:
  a transaction that started earlier has an older `now()`, so a new date is
  taken as `greatest(now(), ...)` against the dates already on the row.
- **What changes nothing.** A stale, unchanged, card or tombstone-blocked
  document is not written, so its links are not touched, and a rewrite of a
  game whose links did not change updates no row. A batch goes in id order,
  so two writers sharing games queue instead of deadlocking.
- **Tombstones.** Deleting a game leaves its rows as they were. Readers join
  `catalog.games` and skip `deleted_at is not null`.
- **Edits IGDB does not announce.** A website object has no `updated_at` of
  its own, and whether editing one moves its game's `updated_at` is not
  documented (not verified). If it does not, webhooks and reconciliation see
  the change only when the game changes for another reason, or at the next
  games re-walk.

`game_websites_official_host` (partial: `host` where `type = 1` and
`removed_at is null`) answers which games list a host as their official site
today. On 1.2 million local fixture rows it found one host in 0.02 ms and four
in 0.07 ms by index scan; the table took 223 MB, its primary key 105 MB and
that index 25 MB, about 300 bytes a row.

Type 1 is IGDB's numbering. Before trusting it, a reader checks that the
`website_types` entity with id 1 still names the official site with
`isOfficialWebsiteTypeName` (TypeScript, not `catalog.fold`, which treats
spacing differently), so a renumbering upstream fails closed.

### Reading the history

`src/features/catalog/server/game-websites.ts` is how the rest of uloggd reads
the table: server only, from the catalog database, never IGDB and never
Redis.

- `readGameWebsites(igdbId)`: the game (name, type, cover, IGDB developers and
  publishers, whether IGDB deleted it) and the links it lists now, oldest IGDB
  entry first. A link is `official` only when its type is 1 and `website_types`
  id 1 still names the official site (`typeTableVerified`). `officialSince` is
  the observed `type_since`, never before `present_since`, or `present_since`
  when the type is `first_typed` (`officialSinceAssumed`); `typeObservedAt` is
  `type_observed_at`, which an age rule reads for an assumed type. A deleted
  game lists no links. `typesKnown` is false while any listed link has no
  type: a game not yet written under policy 4 (its links are not in the table
  yet) or one `catalog:backfill` restamped.
- `readOfficialGamesByHost(hosts)`: for up to 50 hosts, how many games that
  IGDB has not deleted list each one as their official site today, and the 50
  that have done so longest by trustworthy age: the observed `type_since`, or
  `type_observed_at` for a `first_typed` link, never its assumed
  `officialSince`. A game with several official links on one host counts
  once, by its link official longest by that age, and reports that link's
  dates. A host is normalised as a link on it would be, and nothing is
  official while the type table is unverified.
- `queueGameRefresh(igdbId)` (`persistent-catalog.ts`): asks the worker to
  fetch the game from IGDB again, on the repair queue a page miss uses and
  with its hourly fingerprint, so a game whose types are not known yet reaches
  policy 4 without waiting for a re-walk.

Without a catalog database the readers answer `available: false`. Under the
end-to-end harness the fixtures `E2E_OFFICIAL_GAME_OLD` (official site observed
400 days ago, plus a Steam link) and `E2E_OFFICIAL_GAME_YOUNG` (5 days) in
`igdb-e2e.ts` answer.

### Websites do not move the ranking

The catalog stores what IGDB says about a game's websites and nothing more.
Policy 4 does not move a tier or a score: they count
whether a game has a website, and the number of links stays the same.

## Relevance tier

`catalog.relevance_tier(...)` (SQL, deterministic, one definition) gives every
game a tier, stored in `catalog_relevance_tier`:

| Tier | Name        | Meaning                                                                     |
| ---- | ----------- | --------------------------------------------------------------------------- |
| 0    | noise       | placeholder name, or nothing that makes it a real entry                     |
| 1    | obscure     | a real but thin entry; also any bundle, mod, episode or pack nobody noticed |
| 2    | normal      | a well-described game                                                       |
| 3    | established | well described and noticed                                                  |

Points: cover 2; release date, platform, company, website or store link,
summary 1 each; any IGDB attention 1; noticeable attention (5 or more ratings or
3 or more hypes) 1. Minus 2 for bundles, mods, episodes, seasons, forks, packs
and updates; minus 1 for cancelled or rumoured. Noise is a placeholder name
(`test`, `tba`, `untitled`...), no cover, date, platform or company at all, or 1
point or less. Established needs 7 points and noticeable attention.

Obscure is not garbage: it is searchable and browsable. Noise is hidden from
shelves and partial queries but **always findable by its exact name or alias**.
`catalog:relevance:rebuild` recomputes every tier in batches after a rule change.

## Relevance score

The tier says what is visible; `catalog_relevance_score` (0 to 100, migration
0004, `catalog.relevance_score(...)`) orders what is visible. It is
deterministic, rebuilt by `catalog:relevance:rebuild`, never shown and never a
popularity:

- completeness, up to 30: cover 8, release date 4, platforms 2 plus one per
  extra up to 3, companies 3, website or store link 3, summary 3, part of a
  franchise or collection 4;
- attention, up to 70: `8 ln(1 + IGDB rating count) + 4 ln(1 + hypes)`, the
  two private hints on a log scale, so five ratings and five thousand stay
  far apart;
- type: bundles, mods, episodes, seasons, forks, packs and updates -18, DLC
  and expansions -10, standalone expansions, expanded games and ports -4;
- status: cancelled or rumoured -10, offline or delisted -2.

## Search order

`src/integrations/catalog-postgres/search-provider.ts`, one SQL statement, one
continuous score:

```
final = text + 0.9 x catalog_relevance_score + uloggd boost (0..10)
```

### Search keys

Besides the folded name (lower case, no accents), migration `0005` adds keys
for the other ways a title gets typed, as expression indexes (no stored
columns, so no table rewrite):

| key                                  | "Mega Man X5"                            | "Dark Souls III" | index                     |
| ------------------------------------ | ---------------------------------------- | ---------------- | ------------------------- |
| `catalog.compact(name)`              | `megamanx5`                              | `darksoulsiii`   | btree, `text_pattern_ops` |
| `catalog.sequence_key(name)`         | `megamanx5`                              | `darksouls3`     | btree                     |
| `catalog.numbers(name)`              | `{5}`                                    | `{3}`            | (scoring only)            |
| `catalog.alias_keys(aliases_folded)` | compact and sequence form of every alias |                  | GIN                       |

Separators are an explicit set of spaces and punctuation (ASCII, Latin-1,
Unicode, CJK, full width), never `[^[:alnum:]]`: under the C locale that
class is ASCII only and turned "Zelda无双" into "zelda". Roman numerals count
as whole words II to XX plus a lone V or X; a lone I does not.

### Text score

Exact forms come first, each above anything partial, in this order:

| class                | text |
| -------------------- | ---- |
| exact canonical      | 130  |
| exact compact        | 124  |
| exact alias          | 118  |
| exact compact alias  | 114  |
| exact sequence       | 110  |
| exact sequence alias | 106  |

A partial match takes the best of: name prefix `62 + 30 x coverage`, compact
prefix `60 + 30 x coverage` (only when the typed text covers the title's
first two whole words, so "megaman" reaches Mega Man X5 but "witchr" is not
Witch Rise), all name words `50 + 30 x word similarity`, every typed word in
the title `55 + 25 x closeness` (some of them `35 x share`), alias prefix and
words, and a typo `120 x (similarity - 0.5)` on the name, `110 x` on the
longest typed word ("witchr" in "witchr 3"), `100 x` on an alias.

It is then scaled by how many typed words the title holds
(`0.6 + 0.4 x share`; a typed word counts when it starts a title word, or
spans whole words and ends at a word end, or is a long word misspelt), gets
`12 x closeness` (shorter titles closer to the query), and is moved by the
sequence numbers the query names:

- the title has them, and a typed identifier (`x5`, `ff7`, `re4`) is in its
  title or an alias: `+15`;
- the title has no number: `-30`;
- the title has another number (X4 for X5, Mega Man 5 for X5): `-45`.

A candidate with no text match at all is not a result, whatever its
catalogue score; a real but outranked match keeps a floor of 2, so the wrong
sequel sinks below the right one without disappearing.

### Candidates and visibility

- every candidate comes from an index, bounded by the relevance score: exact
  name and alias, the keys above, name prefix (an index range), compact
  prefix, words (the last one as a prefix), games uloggd people played, typos
  on the whole query and on its longest word, only while whole words have not
  filled the page. `games_search_surface` serves the default surface in score
  order.
- visibility widens progressively: normal and established games with a cover
  first; obscure ones only when those do not fill the page; noise only on an
  exact name, alias or compact form. A game without a cover appears only by
  its exact name.
- an explicit sort (rating, newest, name) orders first and the score breaks
  its ties. Browsing without a query shows tier 2 and up (see
  [Search filters](#search-filters) for the exceptions).

Each candidate's forms come from one fold of its name; the expensive alias
sequence form is computed only for what its index already matched.

### Tools and budgets

`npm run catalog:search:diagnose -- [queries]` prints the private ranking
table: match class, exact and partial scores, prefix and compact prefix,
word, typo and alias signals, word coverage, the sequence verdict, catalogue
relevance and its contribution, uloggd popularity and the final score.

`npm run catalog:benchmark -- --label=x` runs the corpus in
`scripts/catalog/search-corpus.ts` (expectedTop, expectedTopN, mustNotBeat
and the older position checks) and fails on a miss, then times every query.
Point it at a local copy (`CATALOG_DATABASE_URL`), never production.

Measured on the 377,415-game rehearsal copy, same machine, 20 runs per query
(840 searches): before this pass 35/42, client p50 36.8 ms, p95 106.5 ms,
p99 680.7 ms; after 42/42, p50 54.3 ms, p95 140.5 ms, p99 539 ms. The three
indexes add 43.7 MB (265 MB to 308 MB) and build in about 42 s. Budget on that
machine: p50 at most 60 ms, p95 at most 160 ms; past that, profile the scored
CTE before adding signals.

## Community signals

`private.rebuild_game_community_stats()` (main database, migration 0110)
rewrites `public.game_community_stats` from the site's own activity. Every count
is **distinct people**, banned accounts excluded; lists and tier lists must be
public and published, reviews public, awards published and public.

- **rating**: the plain average people gave, and a Bayesian `weighted_rating`
  (ten phantom ratings at the mean of game means) that ranking uses, so one
  enthusiast does not outrank a crowd.
- **popularity** = `round(1000 * ln(1 + library + 2*favorites + 3*reviewers +
journeys + session people + 0.5*lists))`.
- **trending** = `round(1000 * ln(1 + 3*u1 + u7) * least(3, (u7 + 1) / (prior/3 + 1)))`,
  where `u1` and `u7` are distinct people active with the game in the last day
  and week, and `prior` those active 8 to 28 days ago. A steady giant trends
  normally; a sudden indie trends high; nothing older than 28 days counts.
- **cold start**: a game nobody here has touched has no rating, popularity 0
  and trending 0. It is still found by search and ordered by its relevance tier.
- **time to finish** (0151, 2026-12-06): `private.rebuild_game_completion_times()`,
  run by the same job, writes `public.game_completion_times`: the median
  `playtime_minutes` of the libraries that mark the game COMPLETED, counting
  only libraries shown to everyone on accounts that are not private, and only
  from five people on, so nobody's own time can be read back. The game page
  shows it as "No uloggd" in the time-to-beat chart, beside IGDB's times and
  on their scale, with its own note under IGDB's.

The `community` job projects the result into `catalog.community_signals` so the
catalog database can rank without crossing databases. `GET /api/v1/games/stats`
and `/api/v1/games/ratings` serve the numbers.

A list's statistics (a tierlist's "Você vs. a comunidade", 2026-10-20) place
each game by the plain average from `/api/v1/games/ratings`, the number a game
page shows, with how many people it is of; a game with no rating here is left
out of the plot and counted, never placed at zero. IGDB's ratings would have
covered more games, and are not stored or shown, by the rule above. What the
games are made of (genres, themes, platforms, studios, series, release) is
IGDB's catalogue, read through `getGameFactsByIds`.

## Keeping it current

Three paths, all outside any request:

- **Bootstrap** (`catalog:bootstrap`): every entity kind, every company, every
  game, events and time to beat, by keyset pagination (`where id > cursor sort
id asc`). The checkpoint advances only after the batch is committed, so a
  crash resumes exactly there. Batches halve on a fetch error and grow back.
  Before every batch the **storage guard** projects the final size from the
  growth so far and stops below 8 GiB (the database is 10 GiB); that guard is
  not optional. Snapshots at 25k, 50k, 100k... record speed and size, and the
  run ends by comparing local counts with IGDB's.
- **Webhooks**: IGDB calls `POST /api/integrations/igdb/webhook` for game and
  company create, update and delete. The route checks the secret (constant
  time), the endpoint and operation against an allowlist (never used to build
  SQL), the user agent and the size, then records the event in
  `catalog.webhook_inbox`, deduplicated by fingerprint, and answers. The worker
  claims events with `FOR UPDATE SKIP LOCKED`, fetches the **current** document
  from IGDB (the event body is only a trigger), writes it under the rules above,
  tombstones deletes, and invalidates exactly the cache keys of what changed
  (old and new slug). Failures back off up to an hour; after eight attempts an
  event waits for a person.
- **Reconciliation** (`catalog:reconcile`, every 15 minutes in the worker):
  games and companies whose IGDB `updated_at` moved since the last high water
  mark, with an hour of overlap, by keyset. It catches anything a webhook
  missed. A page that asks for a game the catalog does not have queues a
  `repair` event the same way.

## No IGDB on the request path

Pages, API routes and server readers read PostgreSQL and Redis only. The IGDB
transport is imported by `src/features/catalog/sync` alone (the worker and the
CLI); a unit test fails if anything else imports it.

Redis holds public catalog answers with short TTLs and is invalidated by key.
Nothing ever runs `FLUSHDB`.

## Embeds

`catalog.game_embeds` is the registry of playable demos. The worker's
`embeds-discover` job reads spawnd's own listings once a day and loads them
([The spawnd catalogue](../operations/spawnd-catalogue.md)); it fails safe: a
refused answer, or a listing with fewer than half the rows the registry
serves, writes nothing, and a row leaves only after two successful listings
in a row missed it (`missed_listings`, catalog 0008). `embeds:sync` loads a
file by hand and never removes. A provider id is never replaced by null, a
known game id is kept, and a demo with no IGDB id is matched by its Steam id
(`catalog.games.steam_app_id`). After a change the job drops the registry's
cache key. `embeds:verify` checks each embed URL: success is `active`; three
failures in a row are `temporarily_unavailable`; two "not found" answers are
`removed`; a failure never becomes `coming_soon`, which only the provider can
say. Whether the full game is out is read from the catalogue's release date
for the matched game, never from Steam. The page reads the registry, shows
the matching copy, and creates the iframe (`loading="lazy"`) only when
somebody asks to play; the provider origin is preconnected when the player
scrolls near.

## Operations

Commands, deploy order and recovery are in
[Catalog operations](../operations/catalog-operations.md).
