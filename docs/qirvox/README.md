# Qirvox

uloggd's own search engine, in Rust. Games first; built so users, lists,
reviews and the rest can follow as further document kinds.

```
PostgreSQL (source of truth)
   │  scripts/qirvox/index-catalog.mts  (indexer + game adapter, read-only)
   ▼
documents.ndjson  ── generic documents: id, kind, fields, aliases, rank
   │  qirvox build / Engine.fromDocumentsFile
   ▼
Qirvox index (in memory; snapshot on disk)
   │  qirvox-core: search(query, options) → [{ id, score }]
   ▼
adapter: Node-API (qirvox/node) │ HTTP (qirvox/server)
   ▼
uloggd API → fetches the games by id from PostgreSQL → frontend
```

Qirvox returns ids and scores, nothing else. uloggd reads the games
themselves from PostgreSQL, as it does today. The index is a projection: it
can be deleted at any time and rebuilt from the catalogue, and no search
touches the database.

**Status**: Qirvox answers uloggd's game search (global search,
catalogue pages, counts), through napi-rs, with PostgreSQL search as the
automatic fallback; `SEARCH_ENGINE=postgres` turns it off without a deploy.
See [production.md](production.md).

## Documents

| Document                                   | What it answers                                                                                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [research.md](research.md)                 | What Lucene, Tantivy, Meilisearch, Typesense, Sonic, Quickwit and Elasticsearch do for each mechanism, and what Qirvox keeps or drops                    |
| [pipeline.md](pipeline.md)                 | The stages of a search and what each owns: normalisation, words, retrieval, relevance, ranking, popularity, tie-break, pages                             |
| [evaluation.md](evaluation.md)             | The 4,265-query evaluation set, its metrics, and what each change measured                                                                               |
| [design.md](design.md)                     | The fourteen design questions, answered: index, normalisation, prefix, typos, aliases, ranking, persistence, rebuild, updates, memory, cost, measurement |
| [fuzzy-experiment.md](fuzzy-experiment.md) | The "word as a number" hypothesis tested against SymSpell, a BK-tree, trigrams and MinHash                                                               |
| [integration.md](integration.md)           | Node-API in process, a separate service, or both: measured, and the choice for phase one                                                                 |
| [benchmarks.md](benchmarks.md)             | Every number, how it was taken, and how to take it again                                                                                                 |
| [production.md](production.md)             | How the app uses it: the path of a search, fallback, the index of a worker, deploy, rollback, observability, the whole request measured                  |

## Layout

```
qirvox/                 Cargo workspace
  core/                 qirvox-core: the engine, no Node, no HTTP, no database
    src/text.rs         folding, words, compact and sequence keys, edit distance
    src/document.rs     the generic document
    src/index.rs        term dictionary, postings, titles, keys, updates
    src/fuzzy.rs        typo candidates (length buckets + letter signatures)
    src/search.rs       retrieval and the search loop (with pruning)
    src/rank.rs         relevance: query words, buckets, weak signals, acronyms, prior
    src/storage.rs      snapshots
    src/engine.rs       concurrency and rebuilds
    tests/              behaviour (hard queries) and storage/update tests
  node/                 Node-API adapter (napi-rs) + loader and types
  server/               HTTP adapter (loopback), for option B
  bench/                the qirvox CLI: build, search, explain, eval, verify-bound, latency, updates
  eval/cases.json       the evaluation set (npm run qirvox:eval:cases)
scripts/qirvox/         export, indexer + game adapter, benchmarks (TypeScript)
scripts/catalog/search-corpus.ts   the relevance corpus both engines are judged by
```

Three crates and a tooling binary, no more: the core must stay free of Node
and HTTP (so it can be served either way), and each adapter is a few hundred
lines over it.

## Running it

```sh
npm run qirvox:test                       # Rust unit + integration tests
npm run qirvox:build                      # release build, native module in place

npm run qirvox:export                     # catalogue snapshot (read-only) to .qirvox/
npm run qirvox:index -- --from-snapshot   # documents.ndjson (or without the flag: from the database)
qirvox/target/release/qirvox build .qirvox/documents.ndjson .qirvox/games.qvx

qirvox/target/release/qirvox explain .qirvox/games.qvx "megaman x5"   # the whole pipeline
qirvox/target/release/qirvox eval .qirvox/games.qvx qirvox/eval/cases.json --out run.json
npm run qirvox:benchmark                  # the relevance corpus
npm run qirvox:benchmark:integration      # Node-API vs HTTP
```

From Node:

```js
const { Engine } = require("./qirvox/node");
const engine = Engine.open(".qirvox/games.qvx");
engine.search("megaman x5", { limit: 12 });
// { hits: [{ id: "1745", score: 0.998 }, ...], total, candidates }
```

## Rebuilding from nothing

```sh
rm -rf .qirvox
npm run qirvox:index        # reads the catalogue, read-only
qirvox/target/release/qirvox build .qirvox/documents.ndjson .qirvox/games.qvx
```

Nothing in the index exists only in the index.
