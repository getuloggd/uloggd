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

## Storage

The catalog lives in its own PostgreSQL database (`CATALOG_DATABASE_URL`,
schema `catalog`, mTLS, role `uloggd_catalog`), separate from the main
database that holds people and their data.

| Table                             | What it holds                                                                                             |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `catalog.games`                   | every IGDB game: hot columns for filters and ranking, plus the policy document (`payload`) a page renders |
| `catalog.companies`               | every IGDB company, with `developed` and `published` id arrays                                            |
| `catalog.entities`                | genres, themes, modes, perspectives, engines, platforms, game types, franchises, collections              |
| `catalog.objects`                 | other IGDB objects a page actually uses (events)                                                          |
| `catalog.external_game_durations` | time to beat, by source (`igdb`)                                                                          |
| `catalog.community_signals`       | a read copy of uloggd's own numbers, projected from the main database for ranking                         |
| `catalog.webhook_inbox`           | IGDB webhook events, durable, processed out of any request                                                |
| `catalog.game_embeds`             | the playable demo registry (spawnd)                                                                       |
| `catalog.sync_checkpoints`        | where each job stands: cursor, high water mark, status, counts                                            |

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
- unchanged payloads are skipped, so a re-run writes nothing.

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
  its ties. Browsing without a query shows tier 2 and up.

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

The `community` job projects the result into `catalog.community_signals` so the
catalog database can rank without crossing databases. `GET /api/v1/games/stats`
and `/api/v1/games/ratings` serve the numbers.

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

`catalog.game_embeds` is the registry of playable demos. `embeds:sync` loads the
provider catalogue; a provider id is never replaced by null, a known game id is
kept, and rows the provider stops listing become `removed`. `embeds:verify`
checks each embed URL: success is `active`; three failures in a row are
`temporarily_unavailable`; two "not found" answers are `removed`; a failure
never becomes `coming_soon`, which only the provider can say. The page reads the
registry, shows the matching copy, and creates the iframe (`loading="lazy"`)
only when somebody asks to play; the provider origin is preconnected when the
player scrolls near.

## Operations

Commands, deploy order and recovery are in
[Catalog operations](../operations/catalog-operations.md).
